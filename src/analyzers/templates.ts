/**
 * PHTML / HTML template review: output escaping (XSS), template business logic,
 * CSP (inline scripts and handlers), form keys, images, Knockout and Hyvä/Alpine.
 */
import { analyzePhp } from "./php-heuristics.js";
import { EMAIL_TOPIC_HOOKS, EMAIL_TOPIC_PATTERN_RULES, TEMPLATE_TOPIC_HOOKS, TEMPLATE_TOPIC_PATTERN_RULES } from "../topics/analyzers.js";
import { lineIndex, lineOf, mask } from "./source.js";
import { runPatternRules, texts, type PatternRule } from "./rule-engine.js";
import { defineRules, makeFinding, ruleMap, type FileContext, type ReviewFinding } from "./types.js";

const TPL: Array<"phtml" | "html"> = ["phtml", "html"];
const isHyva = (ctx: FileContext) => ctx.frontend === "hyva";

const patternRules: PatternRule[] = defineRules<PatternRule>([
  {
    id: "TPL.BUSINESS_LOGIC",
    category: "architecture",
    severity: "medium",
    confidence: "medium",
    title: "Data loading / business logic inside a template",
    pattern: /->getCollection\s*\(|CollectionFactory|Repository->|->load\s*\(|->getConnection\s*\(|->query\s*\(|->save\s*\(|->fetch(All|Row|One|Col|Pairs|Assoc)\s*\(|->getSelect\s*\(/,
    once: true,
    explanation: "Templates should only render; loading data there bypasses caching and is untestable.",
    recommendation: "Move the logic into a ViewModel (ArgumentInterface) or Block method.",
    kinds: ["phtml"]
  },
  {
    id: "TPL.DEPRECATED_BLOCK_ESCAPE",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "$block->escape*() used instead of $escaper",
    pattern: /\$(block|this)->escape(Html|HtmlAttr|Url|Js|Css|Quote|XssInUrl)\s*\(/,
    once: true,
    explanation: "Block escape methods are deprecated since 2.4; $escaper is always available in templates.",
    recommendation: "Use $escaper->escapeHtml()/escapeHtmlAttr()/escapeUrl()/escapeJs().",
    kinds: ["phtml"]
  },
  {
    id: "TPL.CSP.INLINE_HANDLER",
    category: "security",
    severity: "low",
    confidence: "high",
    title: "Inline event handler attribute (CSP)",
    pattern: /<[a-z][^>]*\son(click|change|submit|load|error|mouseover|mouseout|keyup|keydown|input|focus|blur)\s*=/i,
    on: "raw",
    explanation: "Inline handlers are blocked by a strict Content Security Policy (checkout pages in 2.4.7+).",
    recommendation: "Bind events in JS (x-magento-init / Alpine @click) or use $secureRenderer->renderEventListenerAsTag().",
    kinds: TPL
  },
  {
    id: "TPL.FORM_KEY",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "POST form without form key",
    multiline: true,
    once: true,
    on: "raw",
    pattern: /<form\b(?:<\?[\s\S]*?\?>|[^>])*?method\s*=\s*["']post["']/i,
    when: (_c, t) => !/form_?key|getFormKey|formkey/i.test(t.raw),
    explanation: "Magento validates form_key on POST; without it the request fails or CSRF protection is bypassed by custom validation.",
    recommendation: "Add <?= $block->getBlockHtml('formkey') ?> (Luma) or <?= $hyvaFormKey ?? $block->getBlockHtml('formkey') ?> inside the form.",
    manual: true,
    kinds: ["phtml"]
  },
  {
    id: "TPL.DOM_XSS",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Unsafe DOM insertion in inline script (innerHTML/document.write)",
    on: "raw",
    pattern: /\.(innerHTML|outerHTML)\s*\+?=|insertAdjacentHTML\s*\(|document\.write\s*\(/,
    explanation: "Writing unsanitized strings into the DOM enables DOM-based XSS.",
    recommendation: "Use textContent / DOM APIs, or escape and sanitize the value.",
    manual: true,
    kinds: TPL
  },
  {
    id: "TPL.ALPINE.X_HTML",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Alpine x-html renders raw HTML",
    on: "raw",
    pattern: /\sx-html\s*=/,
    explanation: "x-html inserts unescaped HTML; with user-controlled data this is XSS.",
    recommendation: "Use x-text, or sanitize trusted HTML server-side.",
    manual: true,
    kinds: TPL
  },
  {
    id: "TPL.KO.HTML_BINDING",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Knockout html binding renders raw HTML",
    on: "raw",
    pattern: /data-bind\s*=\s*["'][^"']*\bhtml\s*:|<!--\s*ko\s+html\s*:|\bhtml\s*:\s*\$/,
    when: ctx => !isHyva(ctx),
    explanation: "The html binding inserts unescaped markup; untrusted data leads to XSS.",
    recommendation: "Use the text / i18n binding, or sanitize the value in the view model.",
    manual: true,
    kinds: TPL
  },
  {
    id: "TPL.HYVA.REQUIREJS",
    category: "frontend",
    severity: "medium",
    confidence: "high",
    title: "RequireJS / x-magento-init used in a Hyvä template",
    on: "raw",
    pattern: /text\/x-magento-init|data-mage-init|\brequire\s*\(\s*\[|\bdefine\s*\(\s*\[/,
    when: isHyva,
    explanation: "Hyvä themes do not load RequireJS/jQuery/Knockout, so this code never runs.",
    recommendation: "Rewrite as an Alpine.js component or use a Hyvä compatibility module.",
    kinds: TPL
  },
  {
    id: "TPL.ALPINE.INLINE_DATA",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "Large inline x-data object",
    on: "raw",
    pattern: /x-data\s*=\s*["']\{[^"']{200,}/,
    explanation: "Large inline Alpine objects are hard to reuse/test and conflict with Hyvä CSP-compatible components.",
    recommendation: "Move the component into a named function (x-data=\"initComponent()\") registered once.",
    kinds: TPL
  },
  {
    id: "TPL.ALPINE.FETCH_ERRORS",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "fetch() without error handling in template script",
    on: "raw",
    pattern: /\bfetch\s*\(/,
    once: true,
    when: (_c, t) => !/\.catch\s*\(|catch\s*\(|\.ok\b/.test(t.raw),
    explanation: "Failed AJAX calls silently break the UI and hide errors.",
    recommendation: "Check response.ok and handle rejections (.catch / try-catch) with user feedback.",
    kinds: TPL
  },
  {
    id: "TPL.ALPINE.GLOBAL_LISTENER",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "window/document listener added manually in an Alpine component",
    on: "raw",
    pattern: /(window|document)\.addEventListener\s*\(/,
    when: (_c, t) => /x-data/.test(t.raw) && !/removeEventListener/.test(t.raw),
    explanation: "Manual global listeners are never removed and leak when components re-render.",
    recommendation: "Use Alpine @event.window / @event.document modifiers or remove the listener in destroy().",
    kinds: TPL
  },
  {
    id: "TPL.HARDCODED_URL",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "Hard-coded store URL or static asset path",
    on: "raw",
    pattern: /(href|action|src)\s*=\s*["'](\/(?!\/)[a-z][^"'<]*|[^"'<]*pub\/static\/[^"'<]*)["']/i,
    explanation: "Hard-coded paths break with store codes in URLs, base URL changes and static versioning.",
    recommendation: "Use $block->getUrl() / $escaper->escapeUrl() and $block->getViewFileUrl() for assets.",
    kinds: TPL
  },
  {
    id: "TPL.EXTERNAL_SCRIPT",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Third-party script loaded directly",
    on: "raw",
    pattern: /<script[^>]*\ssrc\s*=\s*["']https?:\/\//i,
    explanation: "Remote scripts run with full page privileges, block rendering and need a CSP whitelist entry.",
    recommendation: "Load via layout/requirejs with defer, add the host to csp_whitelist.xml and use SRI where possible.",
    manual: true,
    kinds: TPL
  }
]);

const R = ruleMap([
  {
    id: "TPL.XSS.UNESCAPED_OUTPUT",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Unescaped output in template",
    explanation: "Echoing values without the Escaper allows reflected/stored XSS.",
    recommendation: "Wrap output in $escaper->escapeHtml()/escapeHtmlAttr()/escapeUrl()/escapeJs(), or mark trusted HTML with /* @noEscape */.",
    manual: true,
    kinds: ["phtml"]
  },
  {
    id: "TPL.XSS.WRONG_CONTEXT",
    category: "security",
    severity: "low",
    confidence: "medium",
    title: "Escaper does not match the output context",
    explanation: "escapeHtml() does not protect attribute/URL contexts (quotes, javascript: URLs).",
    recommendation: "Use escapeHtmlAttr() in attributes, escapeUrl() in href/src/action, escapeJs() in scripts.",
    kinds: ["phtml"]
  },
  {
    id: "TPL.CSP.INLINE_SCRIPT",
    category: "security",
    severity: "low",
    confidence: "medium",
    title: "Inline <script> not registered for CSP",
    explanation: "Magento 2.4.7+ enforces strict CSP on payment pages; unregistered inline scripts are blocked.",
    recommendation: "Luma: render with $secureRenderer->renderTag(); Hyvä: call $hyvaCsp->registerInlineScript() after the script.",
    kinds: ["phtml"]
  },
  {
    id: "TPL.IMG.ALT",
    category: "accessibility",
    severity: "low",
    confidence: "high",
    title: "<img> without alt attribute",
    explanation: "Missing alt text fails WCAG and hurts SEO.",
    recommendation: "Add a descriptive alt (or alt=\"\" for decorative images).",
    kinds: TPL
  },
  {
    id: "TPL.IMG.LAZY",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "<img> without loading=\"lazy\"",
    explanation: "Eager-loading below-the-fold images slows LCP and wastes bandwidth.",
    recommendation: "Add loading=\"lazy\" to below-the-fold images (keep the LCP image eager).",
    kinds: TPL
  },
  {
    id: "TPL.IMG.DIMENSIONS",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "<img> without width/height (layout shift)",
    explanation: "Images without dimensions cause Cumulative Layout Shift.",
    recommendation: "Set width and height attributes (or aspect-ratio CSS).",
    kinds: TPL
  }
]);

const SAFE_OUTPUT =
  /escape(Html|HtmlAttr|Url|Js|Css|Quote|XssInUrl)\s*\(|@noEscape|^\s*\((int|float|bool)\)|^\s*(int|float)val\s*\(|getChildHtml\s*\(|getChildChildHtml\s*\(|getBlockHtml\s*\(|->toHtml\s*\(|renderTag\s*\(|renderEventListenerAsTag\s*\(|renderStyleAsTag\s*\(|getFormKey\s*\(|^\s*\$hyvaFormKey|^\s*\d+\s*$|^\s*['"][^'"$<>]*['"]\s*$|->getLayout\(\)->createBlock\([^)]*\)->toHtml|getIdentities|^\s*\$heroicons|Icons->\w+Html\s*\(|->renderHtml\s*\(|getCspNonce|->getAttributesHtml\s*\(/;

function templateChecks(raw: string, ctx: FileContext): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const starts = lineIndex(raw);
  const lines = raw.split(/\r?\n/);
  const at = (l: number) => lines[l - 1] ?? "";

  if (ctx.kind === "phtml") {
    // Script ranges, for context-aware messages.
    const scripts: Array<[number, number]> = [];
    const sre = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
    let sm: RegExpExecArray | null;
    while ((sm = sre.exec(raw))) scripts.push([sm.index, sm.index + sm[0].length]);

    const ere = /<\?=([\s\S]*?)\?>|<\?php\s+echo\s+([\s\S]*?)(;|\?>)/g;
    let m: RegExpExecArray | null;
    while ((m = ere.exec(raw))) {
      const expr = (m[1] ?? m[2] ?? "").trim();
      if (!expr) continue;
      const line = lineOf(starts, m.index);
      const inScript = scripts.some(([a, b]) => m!.index > a && m!.index < b);
      if (!SAFE_OUTPUT.test(expr)) {
        out.push(
          makeFinding(R["TPL.XSS.UNESCAPED_OUTPUT"], line, at(line), {
            title: inScript ? "Unescaped value inside inline JavaScript" : /^__\(/.test(expr) ? "Unescaped translated string (__()) in template" : "Unescaped output in template"
          })
        );
        continue;
      }
      // Context check: attribute vs URL vs html.
      const before = raw.slice(Math.max(0, m.index - 300), m.index);
      const attr = /\s([\w:@.-]+)\s*=\s*["'][^"'<>]*$/.exec(before);
      if (attr && /escapeHtml\s*\(/.test(expr) && !/@noEscape/.test(expr)) {
        const name = attr[1].toLowerCase();
        const wanted = /^(href|src|action|data-src|srcset|formaction)$/.test(name) ? "escapeUrl()" : "escapeHtmlAttr()";
        out.push(makeFinding(R["TPL.XSS.WRONG_CONTEXT"], line, at(line), { title: `escapeHtml() used in ${name}="" attribute; use ${wanted}` }));
      } else if (inScript && /escape(Html|HtmlAttr)\s*\(/.test(expr)) {
        out.push(makeFinding(R["TPL.XSS.WRONG_CONTEXT"], line, at(line), { title: "escapeHtml() used inside JavaScript; use escapeJs() or a JSON serializer" }));
      }
    }

    // Inline scripts and CSP.
    const inline = /<script\b(?![^>]*\bsrc=)(?![^>]*type\s*=\s*["'](text\/x-magento-(init|template)|application\/(ld\+)?json|text\/x-template|text\/html)["'])[^>]*>/gi;
    const hasSecureRenderer = /\$secureRenderer->render/.test(raw);
    const hasHyvaCsp = /registerInlineScript\s*\(/.test(raw);
    let im: RegExpExecArray | null;
    while ((im = inline.exec(raw))) {
      if (ctx.frontend === "hyva" ? hasHyvaCsp : hasSecureRenderer) break;
      const line = lineOf(starts, im.index);
      out.push(makeFinding(R["TPL.CSP.INLINE_SCRIPT"], line, at(line)));
      break;
    }
  }

  // Images
  const img = /<img\b(?:<\?[\s\S]*?\?>|[^>])*>/gi;
  let gm: RegExpExecArray | null;
  while ((gm = img.exec(raw))) {
    const tag = gm[0];
    const line = lineOf(starts, gm.index);
    if (!/\salt\s*=/.test(tag) && !/:alt\s*=|x-bind:alt|attr:\s*\{[^}]*alt/.test(tag)) out.push(makeFinding(R["TPL.IMG.ALT"], line, at(line)));
    if (!/\sloading\s*=/.test(tag)) out.push(makeFinding(R["TPL.IMG.LAZY"], line, at(line)));
    if (!/\swidth\s*=/.test(tag) || !/\sheight\s*=/.test(tag)) out.push(makeFinding(R["TPL.IMG.DIMENSIONS"], line, at(line)));
  }
  return out;
}

/** Analyze a PHTML template (PHP rules + template rules) or a Knockout/HTML template. */
export function analyzeTemplate(source: string, ctx: FileContext): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  if (ctx.kind === "phtml") out.push(...analyzePhp(source, ctx));
  const t = texts(source, mask(source, ctx.kind === "phtml" ? "phtml" : "js"));
  out.push(...runPatternRules(patternRules, t, ctx));
  out.push(...templateChecks(source, ctx));
  out.push(...runPatternRules(TEMPLATE_TOPIC_PATTERN_RULES, t, ctx));
  for (const hook of TEMPLATE_TOPIC_HOOKS) out.push(...hook(t, ctx));
  return out.sort((a, b) => a.line - b.line);
}

/** Analyze a transactional email template (view/<area>/email/*.html) with the topic email rules. */
export function analyzeEmailTemplate(source: string, ctx: FileContext): ReviewFinding[] {
  const t = texts(source, mask(source, "js"));
  const out = runPatternRules(EMAIL_TOPIC_PATTERN_RULES, t, ctx);
  for (const hook of EMAIL_TOPIC_HOOKS) out.push(...hook(t, ctx));
  return out.sort((a, b) => a.line - b.line);
}
