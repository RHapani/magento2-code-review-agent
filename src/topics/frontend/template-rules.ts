/**
 * Frontend topic: PHTML and Knockout/HTML template rules (FE-TPL, FE-JS-003,
 * FE-HYVA-002, FE-A11Y). Run by the template analyzer through src/topics/analyzers.ts.
 */
import { lineOf } from "../../analyzers/source.js";
import type { PatternRule } from "../../analyzers/rule-engine.js";
import type { TextTopicHook } from "../../analyzers/topic-hooks.js";
import { defineRules, makeFinding, ruleMap, type FileContext, type RuleMeta } from "../../analyzers/types.js";

const TPL: RuleMeta["kinds"] = ["phtml"];
const TPL_HTML: RuleMeta["kinds"] = ["phtml", "html"];
const notHyva = (ctx: FileContext) => ctx.frontend !== "hyva" && ctx.frontend !== "pwa";

type Rule = Omit<PatternRule, "category"> & { category?: string };
const fe = (rules: Rule[]): PatternRule[] => defineRules<PatternRule>(rules.map(r => ({ category: "frontend", ...r }) as PatternRule));

export const templatePatternRules: PatternRule[] = fe([
  {
    id: "TPL.HELPER_CALL",
    severity: "medium",
    confidence: "high",
    title: "$this->helper() / $block->helper() in a template",
    pattern: /\$(this|block)\s*->\s*helper\s*\(/,
    explanation: "Helpers pulled from templates hide dependencies and are discouraged in new code; logic belongs in a ViewModel.",
    recommendation: "Pass a ViewModel to the block with <argument name=\"view_model\" xsi:type=\"object\"> and call it from the template.",
    kinds: TPL
  },
  {
    id: "TPL.PHP_ECHO",
    severity: "low",
    confidence: "high",
    title: "<?php echo / print used for output in a template",
    on: "raw",
    pattern: /<\?php\s+(echo|print)\b/,
    explanation: "Magento templates use the short echo tag <?= ?> for output; mixing styles makes escaping harder to review.",
    recommendation: "Use <?= $escaper->escapeHtml($value) ?>.",
    kinds: TPL
  },
  {
    id: "TPL.CONTROL_BRACES",
    severity: "low",
    confidence: "medium",
    title: "Curly-brace control structure in a template",
    on: "raw",
    pattern: /<\?php\s+(if|foreach|for|while|elseif)\s*\(.*\)\s*\{\s*\?>|<\?php\s+\}\s*(else\s*\{)?\s*\?>/,
    explanation: "Brace blocks spread across HTML are hard to match up; Magento templates use the alternative syntax.",
    recommendation: "Use if (...): / endif; and foreach (...): / endforeach;.",
    kinds: TPL
  },
  {
    id: "TPL.LITERAL_NOT_TRANSLATED",
    severity: "low",
    confidence: "medium",
    title: "Text printed in a template without __()",
    on: "code",
    pattern: /escapeHtml(Attr)?\s*\(\s*['"][A-Za-z][^'"$]*\s[^'"$]*['"]\s*\)/,
    explanation: "Literal sentences not wrapped in __() cannot be translated by language packs or the inline translator.",
    recommendation: "Wrap text in __(): $escaper->escapeHtml(__('Add to Cart')).",
    manual: true,
    kinds: TPL
  },
  {
    id: "TPL.CSP.INLINE_STYLE",
    severity: "low",
    confidence: "medium",
    title: "Inline style attribute (CSP strict mode)",
    on: "raw",
    pattern: /<[a-zA-Z][^>]*\sstyle\s*=\s*["'][^"']+["']/,
    explanation: "Inline style attributes need 'unsafe-inline' in style-src when a strict CSP is targeted, and they bypass the theme's styles.",
    recommendation: "Move styles to the module's LESS (Luma) or Tailwind classes (Hyvä); render unavoidable inline styles with $secureRenderer->renderStyleAsTag().",
    manual: true,
    kinds: TPL_HTML
  },
  {
    id: "TPL.INLINE_REQUIRE",
    severity: "medium",
    confidence: "high",
    title: "Inline require([...]) in a template",
    on: "raw",
    pattern: /<script(?![^>]*text\/x-magento-init)[^>]*>[^<]*\brequire\s*\(\s*\[/,
    multiline: true,
    when: notHyva,
    explanation: "Adobe recommends declarative initialisation; imperative require() blocks can delay rendering, bypass component reuse and break under a strict CSP.",
    recommendation: "Initialise the component with data-mage-init or <script type=\"text/x-magento-init\">.",
    kinds: TPL
  },
  {
    id: "TPL.A11Y.CLICKABLE_DIV",
    severity: "low",
    confidence: "medium",
    title: "Click handler on a div/span without button semantics",
    on: "raw",
    pattern: /<(div|span|li|img)\b(?![^>]*\brole\s*=)[^>]*(\s@click\b|\sx-on:click\b|\sonclick\s*=|data-bind\s*=\s*["'][^"']*\bclick\s*:)/,
    explanation: "Clickable divs are not focusable or announced as controls, so keyboard and screen-reader users cannot use them.",
    recommendation: "Use <button type=\"button\"> or <a href>; otherwise add role=\"button\", tabindex=\"0\" and a keyboard handler.",
    manual: true,
    kinds: TPL_HTML
  }
]);

const R = ruleMap([
  {
    id: "TPL.MISSING_VAR_DOCBLOCK",
    category: "frontend",
    severity: "low",
    confidence: "high",
    title: "Template uses $block/$escaper/$viewModel without @var docblock",
    explanation: "The @var docblock tells IDEs and static analysis which classes the template variables are.",
    recommendation: "Start the template with /** @var \\Magento\\Framework\\View\\Element\\Template $block */ /** @var \\Magento\\Framework\\Escaper $escaper */ and one @var per ViewModel.",
    kinds: TPL
  },
  {
    id: "TPL.ALPINE.CSP_EXPRESSION",
    category: "frontend",
    severity: "medium",
    confidence: "medium",
    title: "Alpine expression not supported by the Alpine CSP build",
    explanation: "In Hyvä CSP mode attributes may only read properties or reference methods; inline expressions, assignments, x-model and object literals in x-data need unsafe-eval.",
    recommendation: "Register the component with Alpine.data() and reference methods without arguments; use :value with @input instead of x-model.",
    manual: true,
    kinds: TPL
  },
  {
    id: "TPL.A11Y.INPUT_LABEL",
    category: "accessibility",
    severity: "low",
    confidence: "medium",
    title: "Form field without a label",
    explanation: "Inputs without a <label for> (or aria-label/aria-labelledby) are not announced by screen readers.",
    recommendation: "Add <label for=\"id\"> for each field, or aria-label when no visible label is possible; announce errors with role=\"alert\" or aria-live.",
    manual: true,
    kinds: TPL_HTML
  }
]);

export const templateTopicHook: TextTopicHook = (t, ctx) => {
  const out = [];
  const raw = t.raw;
  const at = (i: number) => {
    const line = lineOf(t.starts, i);
    return { line, ev: t.lines[line - 1] ?? "" };
  };
  if (ctx.kind === "phtml") {
    const uses = raw.search(/\$(block|escaper|viewModel)\s*->/);
    const vars = new Set([...raw.matchAll(/\$(block|escaper|viewModel)\s*->/g)].map(m => m[1]));
    const missing = [...vars].filter(v => !new RegExp(`@var\\s+([\\\\\\w|]+\\s+)?\\$${v}\\b`).test(raw));
    if (uses >= 0 && missing.length) {
      const p = at(uses);
      out.push(makeFinding(R["TPL.MISSING_VAR_DOCBLOCK"], p.line, p.ev, { title: `No @var docblock for ${missing.map(v => "$" + v).join(", ")}` }));
    }
    // Alpine CSP mode: the template registers inline scripts with $hyvaCsp.
    if (ctx.frontend === "hyva" || /\$hyvaCsp/.test(raw)) {
      if (/\$hyvaCsp\s*->\s*registerInlineScript/.test(raw)) {
        const m = /\sx-model(\.\w+)*\s*=|\sx-data\s*=\s*["']\s*\{|\s(@|x-on:)[\w.-]+\s*=\s*["'][^"']*(=[^=]|\?|!|\()|\s:[\w-]+\s*=\s*["'][^"']*(\?|!|&&|\|\|)/.exec(raw);
        if (m) {
          const p = at(m.index);
          out.push(makeFinding(R["TPL.ALPINE.CSP_EXPRESSION"], p.line, p.ev));
        }
      }
    }
  }
  // Inputs without a label.
  for (const m of raw.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
    const attrs = m[2];
    if (/type\s*=\s*["'](hidden|submit|button|reset|image)["']/.test(attrs) || /aria-label(ledby)?\s*=|title\s*=/.test(attrs)) continue;
    const id = /\bid\s*=\s*["']([^"'<]+)["']/.exec(attrs)?.[1];
    if (id && (raw.includes(`for="${id}"`) || raw.includes(`for='${id}'`))) continue;
    if (!id && /<label\b/.test(raw.slice(Math.max(0, (m.index ?? 0) - 200), m.index))) continue;
    const p = at(m.index ?? 0);
    out.push(makeFinding(R["TPL.A11Y.INPUT_LABEL"], p.line, p.ev));
    break;
  }
  return out;
};
