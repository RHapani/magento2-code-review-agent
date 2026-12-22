/**
 * JavaScript review: security (eval, DOM XSS, storage, redirects, secrets),
 * performance (sync AJAX, polling, DOM in loops, file size), RequireJS (define/
 * require usage, unused dependencies, requirejs-config deps/map/mixins),
 * Knockout/UI components and Hyvä/Alpine gating.
 */
import { functionBlocks, inRanges, lineOf, loopRanges, mask, matchBracket } from "./source.js";
import { runPatternRules, texts, type PatternRule, type Texts } from "./rule-engine.js";
import { defineRules, makeFinding, ruleMap, type FileContext, type ReviewFinding } from "./types.js";
import { JS_TOPIC_HOOKS, JS_TOPIC_PATTERN_RULES } from "../topics/analyzers.js";

const JS: Array<"js" | "requirejs-config"> = ["js", "requirejs-config"];
const notHyva = (ctx: FileContext) => ctx.frontend !== "hyva";

const patternRules: PatternRule[] = defineRules<PatternRule>([
  {
    id: "JS.EVAL",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "eval()/new Function()/string timer used",
    pattern: /(?<![\w.$])eval\s*\(|new\s+Function\s*\(|set(Timeout|Interval)\s*\(\s*['"`]/,
    explanation: "Dynamic code execution enables XSS and is blocked by a strict CSP.",
    recommendation: "Use functions/closures; parse data with JSON.parse.",
    kinds: JS
  },
  {
    id: "JS.DOM_XSS",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Unsafe DOM insertion (innerHTML/outerHTML/insertAdjacentHTML/document.write)",
    pattern: /\.(innerHTML|outerHTML)\s*\+?=\s*(?!['"`]\s*['"`]?\s*;)|insertAdjacentHTML\s*\(|document\.write(ln)?\s*\(/,
    explanation: "Writing unsanitized strings into the DOM enables DOM-based XSS.",
    recommendation: "Use textContent/DOM creation APIs, or escape/sanitize (e.g. mage/utils escapeHtml) before insertion.",
    manual: true,
    kinds: JS
  },
  {
    id: "JS.JQUERY_HTML",
    category: "security",
    severity: "low",
    confidence: "low",
    title: "jQuery HTML insertion with a non-literal argument",
    pattern: /\.(html|append|prepend|after|before|replaceWith|wrap)\s*\(\s*(?!['"`)\s]|\$\(|this\b|function|\))/,
    explanation: "jQuery parses HTML strings; untrusted data becomes executable markup.",
    recommendation: "Insert text with .text() or build elements; escape untrusted values.",
    manual: true,
    kinds: ["js"]
  },
  {
    id: "JS.SYNC_AJAX",
    category: "performance",
    severity: "high",
    confidence: "high",
    title: "Synchronous AJAX request (async: false)",
    pattern: /async\s*:\s*false|\.open\s*\(\s*['"]\w+['"]\s*,[^,]+,\s*false\s*\)/,
    explanation: "Synchronous XHR blocks the main thread and is deprecated by browsers.",
    recommendation: "Use asynchronous requests with promises/callbacks.",
    kinds: JS
  },
  {
    id: "JS.DEBUG",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "console/debugger statement left in code",
    pattern: /\bconsole\.(log|debug|dir|trace|table|info)\s*\(|\bdebugger\s*;?/,
    explanation: "Debug statements leak internals and add noise in production.",
    recommendation: "Remove them or guard behind a debug flag.",
    kinds: JS
  },
  {
    id: "JS.SENSITIVE_STORAGE",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Sensitive data stored in localStorage/sessionStorage",
    on: "code",
    pattern: /(localStorage|sessionStorage)\.setItem\s*\([^)]*(token|password|secret|card|cvv|email|phone|address|auth)/i,
    explanation: "Web storage is readable by any script on the page (XSS) and persists on shared devices.",
    recommendation: "Keep secrets server-side; use HttpOnly cookies or Magento customer-data sections for private data.",
    manual: true,
    kinds: JS
  },
  {
    id: "JS.HARDCODED_SECRET",
    category: "security",
    severity: "critical",
    confidence: "medium",
    title: "Hard-coded secret/API key in JavaScript",
    on: "code",
    pattern: /((secret|api[_-]?key|access[_-]?token|client[_-]?secret|password)\w*['"]?\s*[:=]\s*['"][^'"\s/]{12,}['"])|AKIA[0-9A-Z]{16}|sk_live_[0-9a-zA-Z]{16,}/i,
    explanation: "Anything shipped to the browser is public.",
    recommendation: "Remove the secret, rotate it, and proxy the call through a server endpoint.",
    manual: true,
    kinds: JS
  },
  {
    id: "JS.OPEN_REDIRECT",
    category: "security",
    severity: "low",
    confidence: "low",
    title: "Navigation to a dynamic URL (open redirect / javascript: URL risk)",
    pattern: /(window\.|document\.)?location(\.href)?\s*=\s*(?!['"`])[^;]+|location\.(assign|replace)\s*\(\s*(?!['"`])/,
    explanation: "URLs from query params or responses can redirect users to attacker sites or run javascript: URLs.",
    recommendation: "Validate the target (same origin / allow-list) before navigating.",
    manual: true,
    kinds: ["js"]
  },
  {
    id: "JS.POLLING",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "Polling with setInterval",
    pattern: /setInterval\s*\(/,
    explanation: "Polling wastes CPU/network and keeps timers alive after components are removed.",
    recommendation: "Use events/customer-data invalidation; always clearInterval on teardown.",
    manual: true,
    kinds: JS
  },
  {
    id: "JS.GLOBAL_VARIABLE",
    category: "code-quality",
    severity: "low",
    confidence: "medium",
    title: "Global variable assigned on window",
    pattern: /^\s*window\.[A-Za-z_$][\w$]*\s*=(?!=)/,
    explanation: "Globals collide between modules/extensions and leak memory.",
    recommendation: "Expose values through AMD modules, Alpine stores or a namespaced object.",
    kinds: ["js"]
  },
  {
    id: "JS.DEPRECATED_JQUERY",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "Deprecated jQuery API",
    pattern: /\.(bind|unbind|delegate|undelegate|live|die|size|andSelf)\s*\(\s*['"]|\$\.(browser|parseJSON|isArray|trim|type|isFunction)\b|jQuery\.(browser|parseJSON)\b/,
    explanation: "These APIs are removed in jQuery 3.x shipped with Magento 2.4.",
    recommendation: "Use .on()/.off(), JSON.parse, Array.isArray, String.prototype.trim.",
    kinds: ["js"]
  },
  {
    id: "JS.DYNAMIC_SCRIPT",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Dynamic third-party script injection",
    pattern: /createElement\s*\(\s*['"]script['"]\s*\)|\$\.getScript\s*\(/,
    explanation: "Injected scripts bypass bundling, need CSP whitelisting and run with full privileges.",
    recommendation: "Load through RequireJS/Hyvä script loading with defer, add the host to csp_whitelist.xml, use SRI.",
    manual: true,
    kinds: JS
  },
  {
    id: "JS.INSECURE_HTTP",
    category: "security",
    severity: "low",
    confidence: "high",
    title: "Plain http:// URL",
    on: "code",
    pattern: /['"`]http:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)/,
    explanation: "Insecure requests are blocked as mixed content on HTTPS storefronts.",
    recommendation: "Use https:// or protocol-relative store URLs from configuration.",
    kinds: JS
  },
  {
    id: "JS.REQUIREJS.SYNC_REQUIRE",
    category: "requirejs",
    severity: "medium",
    confidence: "high",
    title: "Synchronous require('module') call",
    pattern: /(?<![\w.$])require\s*\(\s*['"][^'"]+['"]\s*\)/,
    when: notHyva,
    explanation: "Synchronous require() throws if the module isn't loaded yet and breaks bundling.",
    recommendation: "Declare the module as a define() dependency or use require(['module'], callback).",
    kinds: ["js"]
  },
  {
    id: "JS.HYVA.REQUIREJS",
    category: "frontend",
    severity: "medium",
    confidence: "high",
    title: "RequireJS/jQuery/Knockout code in a Hyvä theme",
    pattern: /(?<![\w.$])(define|require)\s*\(\s*\[|\bjQuery\b|\$\(\s*['"]|\bko\.observable/,
    when: ctx => ctx.frontend === "hyva",
    once: true,
    explanation: "Hyvä does not load RequireJS, jQuery or Knockout; this code will not run.",
    recommendation: "Rewrite as vanilla JS/Alpine.js or use the Hyvä compatibility module approach.",
    kinds: JS
  },
  {
    id: "RJS.GLOBAL_DEPS",
    category: "performance",
    severity: "medium",
    confidence: "high",
    title: "requirejs-config `deps` loads modules on every page",
    pattern: /\bdeps\s*:\s*\[/,
    explanation: "Modules listed in deps are loaded on every storefront page even when unused.",
    recommendation: "Initialize the module only where needed via x-magento-init/data-mage-init in layout/templates.",
    manual: true,
    kinds: ["requirejs-config"]
  },
  {
    id: "RJS.SHIM_GLOBAL",
    category: "requirejs",
    severity: "low",
    confidence: "medium",
    title: "shim configuration for a non-AMD library",
    pattern: /\bshim\s*:\s*\{/,
    explanation: "Shimmed libraries load as globals and can conflict with other extensions or bundling.",
    recommendation: "Prefer AMD-compatible builds; keep shim deps (e.g. jquery) explicit.",
    manual: true,
    kinds: ["requirejs-config"]
  }
]);

const R = ruleMap([
  {
    id: "JS.REQUIREJS.UNUSED_DEPENDENCY",
    category: "requirejs",
    severity: "low",
    confidence: "low",
    title: "define() dependency parameter never used",
    explanation: "Unused dependencies add network/parse cost; but modules may be required for side effects (mixins, widgets).",
    recommendation: "Remove the parameter/dependency after confirming it isn't needed for side effects, mixins or dynamic loading.",
    manual: true,
    kinds: ["js"]
  },
  {
    id: "JS.REQUIREJS.DUPLICATE_DEPENDENCY",
    category: "requirejs",
    severity: "low",
    confidence: "high",
    title: "Duplicate dependency in define()/require()",
    explanation: "Duplicate entries are redundant and usually indicate a merge mistake.",
    recommendation: "Remove the duplicate dependency.",
    kinds: ["js"]
  },
  {
    id: "JS.DOM_QUERY_IN_LOOP",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "DOM query inside a loop",
    explanation: "Repeated DOM lookups/layout reads inside loops cause jank on large pages.",
    recommendation: "Query once outside the loop and cache the element(s).",
    kinds: ["js"]
  },
  {
    id: "JS.AJAX_IN_LOOP",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "AJAX/fetch call inside a loop",
    explanation: "One request per item floods the server (N+1 over HTTP).",
    recommendation: "Batch the request into a single endpoint call.",
    kinds: ["js"]
  },
  {
    id: "JS.LISTENER_LEAK",
    category: "performance",
    severity: "low",
    confidence: "low",
    title: "Event listeners/subscriptions without cleanup",
    explanation: "Listeners and Knockout subscriptions that are never removed leak memory in long sessions/checkout.",
    recommendation: "Remove listeners (removeEventListener/off) and dispose subscriptions in destroy/dispose.",
    manual: true,
    kinds: ["js"]
  },
  {
    id: "JS.LARGE_FILE",
    category: "performance",
    severity: "low",
    confidence: "high",
    title: "Oversized JavaScript file",
    explanation: "Large files increase download/parse time, especially on mobile.",
    recommendation: "Split the module, lazy-load rarely used code, and verify minification/bundling.",
    kinds: ["js"]
  },
  {
    id: "JS.EMPTY_CATCH",
    category: "error-handling",
    severity: "low",
    confidence: "high",
    title: "Empty catch / unhandled promise rejection",
    explanation: "Swallowed errors hide broken checkout/cart behavior.",
    recommendation: "Handle or log the error and give the customer feedback.",
    kinds: ["js"]
  }
]);

function defineDeps(t: Texts): { deps: Array<{ name: string; offset: number }>; params: string[]; body: string; offset: number } | null {
  const m = /(?<![\w.$])(define|require)\s*\(\s*\[/.exec(t.bare);
  if (!m) return null;
  const arrOpen = m.index + m[0].length - 1;
  const arrClose = matchBracket(t.bare, arrOpen);
  if (arrClose < 0) return null;
  const arrText = t.code.slice(arrOpen + 1, arrClose);
  const deps: Array<{ name: string; offset: number }> = [];
  const dre = /['"]([^'"]+)['"]/g;
  let dm: RegExpExecArray | null;
  while ((dm = dre.exec(arrText))) deps.push({ name: dm[1], offset: arrOpen + 1 + dm.index });
  const fn = /^\s*,\s*function\s*\w*\s*\(([^)]*)\)\s*\{/.exec(t.bare.slice(arrClose + 1));
  if (!fn) return { deps, params: [], body: "", offset: m.index };
  const bodyOpen = arrClose + 1 + fn[0].length - 1;
  const bodyClose = matchBracket(t.bare, bodyOpen);
  const params = fn[1].split(",").map(s => s.trim()).filter(Boolean);
  return { deps, params, body: t.bare.slice(bodyOpen, bodyClose > 0 ? bodyClose : undefined), offset: m.index };
}

function structural(t: Texts, ctx: FileContext): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const at = (l: number) => t.lines[l - 1] ?? "";
  if (ctx.kind !== "js") return out;

  const d = defineDeps(t);
  if (d && ctx.frontend !== "hyva") {
    const seen = new Set<string>();
    for (const dep of d.deps) {
      if (seen.has(dep.name)) {
        const line = lineOf(t.starts, dep.offset);
        out.push(makeFinding(R["JS.REQUIREJS.DUPLICATE_DEPENDENCY"], line, at(line), { title: `Duplicate dependency '${dep.name}'` }));
      }
      seen.add(dep.name);
    }
    d.params.forEach((p, i) => {
      if (!/^[A-Za-z_$][\w$]*$/.test(p)) return;
      const usage = new RegExp(`(?<![\\w$.])${p.replace(/\$/g, "\\$")}(?![\\w$])`);
      if (!usage.test(d.body)) {
        const dep = d.deps[i];
        const line = lineOf(t.starts, dep ? dep.offset : d.offset);
        out.push(makeFinding(R["JS.REQUIREJS.UNUSED_DEPENDENCY"], line, at(line), { title: `define() dependency '${dep?.name ?? p}' (${p}) never used` }));
      }
    });
  }

  const loops = loopRanges(t.bare, "js");
  const scan = (re: RegExp, rule: (typeof R)[string]) => {
    const g = new RegExp(re.source, "g");
    let m: RegExpExecArray | null;
    const lines = new Set<number>();
    while ((m = g.exec(t.bare))) {
      if (!inRanges(m.index, loops)) continue;
      const line = lineOf(t.starts, m.index);
      if (lines.has(line)) continue;
      lines.add(line);
      out.push(makeFinding(rule, line, at(line)));
    }
  };
  scan(/document\.(querySelector(All)?|getElementById|getElementsBy\w+)\s*\(|\$\(\s*['"][^'"]+['"]\s*\)|\.(offsetHeight|offsetWidth|getBoundingClientRect)\b/, R["JS.DOM_QUERY_IN_LOOP"]);
  scan(/\$\.(ajax|get|post|getJSON)\s*\(|\bfetch\s*\(|storage\.(get|post|put)\s*\(/, R["JS.AJAX_IN_LOOP"]);

  const listens = /addEventListener\s*\(|\.subscribe\s*\(|\.on\s*\(\s*['"]/.exec(t.bare);
  const isComponent = /Component\.extend|uiComponent|uiElement|\$\.widget\s*\(|x-data|Alpine/.test(t.code);
  if (listens && isComponent && !/removeEventListener|\.dispose\s*\(|\.off\s*\(|destroy\s*[:(]|_destroy\s*[:(]/.test(t.bare)) {
    const line = lineOf(t.starts, listens.index);
    out.push(makeFinding(R["JS.LISTENER_LEAK"], line, at(line)));
  }

  if (t.raw.length > 100_000 && !/\.min\.js$/.test(ctx.path)) {
    out.push(makeFinding(R["JS.LARGE_FILE"], 1, `${Math.round(t.raw.length / 1024)} KB`, { title: `Oversized JavaScript file (${Math.round(t.raw.length / 1024)} KB)` }));
  }

  const ec = /catch\s*\(\s*\w*\s*\)\s*\{\s*\}|\.catch\s*\(\s*(function\s*\(\s*\w*\s*\)|\(\s*\w*\s*\)\s*=>|\w+\s*=>)\s*\{\s*\}\s*\)/g;
  let em: RegExpExecArray | null;
  while ((em = ec.exec(t.bare))) {
    const line = lineOf(t.starts, em.index);
    out.push(makeFinding(R["JS.EMPTY_CATCH"], line, at(line)));
  }
  void functionBlocks;
  return out;
}

export function analyzeJs(source: string, ctx: FileContext): ReviewFinding[] {
  if (/\.min\.js$/.test(ctx.path)) return [];
  const t = texts(source, mask(source, "js"));
  return [...runPatternRules(patternRules, t, ctx), ...structural(t, ctx), ...runPatternRules(JS_TOPIC_PATTERN_RULES, t, ctx), ...JS_TOPIC_HOOKS.flatMap(h => h(t, ctx))].sort((a, b) => a.line - b.line);
}

/** Entries parsed from a requirejs-config.js, used for cross-module conflict checks. */
export interface RequireJsConfigEntries {
  map: Array<{ key: string; value: string; line: number }>;
  paths: Array<{ key: string; value: string; line: number }>;
  mixins: Array<{ target: string; mixin: string; enabled: boolean; line: number }>;
}

function objectBody(bare: string, code: string, keyRe: RegExp): { text: string; offset: number } | null {
  const m = keyRe.exec(bare);
  if (!m) return null;
  const open = bare.indexOf("{", m.index + m[0].length - 1);
  if (open < 0) return null;
  const close = matchBracket(bare, open);
  if (close < 0) return null;
  return { text: code.slice(open + 1, close), offset: open + 1 };
}

export function parseRequireJsConfig(source: string): RequireJsConfigEntries {
  const t = texts(source, mask(source, "js"));
  const res: RequireJsConfigEntries = { map: [], paths: [], mixins: [] };
  const pairs = (body: { text: string; offset: number } | null, into: Array<{ key: string; value: string; line: number }>) => {
    if (!body) return;
    const re = /['"]?([\w$@./-]+)['"]?\s*:\s*['"]([^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(body.text))) into.push({ key: m[1], value: m[2], line: lineOf(t.starts, body.offset + m.index) });
  };
  const mapBody = objectBody(t.bare, t.code, /\bmap\s*:\s*\{/);
  if (mapBody) {
    const star = /['"]\*['"]\s*:\s*\{/.exec(mapBody.text);
    if (star) {
      const open = mapBody.offset + star.index + star[0].length - 1;
      const close = matchBracket(t.bare, open);
      if (close > 0) pairs({ text: t.code.slice(open + 1, close), offset: open + 1 }, res.map);
    }
  }
  pairs(objectBody(t.bare, t.code, /\bpaths\s*:\s*\{/), res.paths);
  const mixinsBody = objectBody(t.bare, t.code, /\bmixins\s*:\s*\{/);
  if (mixinsBody) {
    const re = /['"]([^'"]+)['"]\s*:\s*\{([^}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(mixinsBody.text))) {
      const inner = /['"]([^'"]+)['"]\s*:\s*(true|false)/g;
      let im: RegExpExecArray | null;
      while ((im = inner.exec(m[2]))) {
        res.mixins.push({ target: m[1], mixin: im[1], enabled: im[2] === "true", line: lineOf(t.starts, mixinsBody.offset + m.index) });
      }
    }
  }
  return res;
}
