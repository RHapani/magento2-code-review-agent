/**
 * Frontend topic: Luma JavaScript and requirejs-config rules (FE-JS). Never run on
 * Hyvä files. Run by the JS analyzer through src/topics/analyzers.ts.
 */
import { lineOf } from "../../analyzers/source.js";
import type { PatternRule } from "../../analyzers/rule-engine.js";
import type { TextTopicHook } from "../../analyzers/topic-hooks.js";
import { defineRules, makeFinding, ruleMap, type FileContext, type ReviewFinding } from "../../analyzers/types.js";

const notHyva = (ctx: FileContext) => ctx.frontend !== "hyva" && ctx.frontend !== "pwa";
const WEB_JS = /\/web\/js\//;

type Rule = Omit<PatternRule, "category"> & { category?: string };
const fe = (rules: Rule[]): PatternRule[] => defineRules<PatternRule>(rules.map(r => ({ category: "frontend", when: notHyva, ...r }) as PatternRule));

export const jsPatternRules: PatternRule[] = fe([
  {
    id: "JS.HARDCODED_URL",
    severity: "medium",
    confidence: "medium",
    title: "Hard-coded store URL, REST path or store code in JavaScript",
    on: "code",
    pattern: /['"`](https?:)?\/\/[\w.-]+\.(com|net|org|io|in|local|test)\/|['"`]\/(rest\/(default|all|V1|\w{2,10}\/V1)|checkout\/cart\/|customer\/(account|section)\/|catalogsearch\/)/,
    kinds: ["js"],
    explanation: "Hard-coded base URLs, store codes and paths break on other stores, store views and environments.",
    recommendation: "Build URLs with mage/url url.build('path') (and the REST store code from the page config), or pass them from the server through x-magento-init.",
    manual: true
  },
  {
    id: "JS.UNTRANSLATED",
    severity: "low",
    confidence: "medium",
    title: "User-facing text in JavaScript without $t()",
    on: "code",
    pattern: /(alert|confirm)\s*\(\s*['"`][A-Z][^'"`]*['"`]|\b(message|title|text|label|content)\s*:\s*['"`][A-Z][a-z]+\s[^'"`]*['"`]/,
    exclude: /\$t\s*\(|\$\.mage\.__\s*\(/,
    kinds: ["js"],
    explanation: "Text not wrapped in $t() cannot be translated and stays English in every store view.",
    recommendation: "Require mage/translate and wrap texts: $t('Your cart is empty').",
    manual: true
  },
  {
    id: "JS.DOCUMENT_READY",
    severity: "low",
    confidence: "high",
    title: "$(document).ready() inside an AMD module",
    pattern: /\$\s*\(\s*document\s*\)\s*\.\s*ready\s*\(|\$\s*\(\s*function\s*\(/,
    path: WEB_JS,
    kinds: ["js"],
    explanation: "Inside RequireJS modules ready handlers race with module loading; RequireJS already orders dependencies.",
    recommendation: "Depend on 'domReady!' or initialise through data-mage-init / x-magento-init."
  },
  {
    id: "JS.MODERN_SYNTAX",
    severity: "low",
    confidence: "medium",
    title: "Newer JavaScript syntax in an untranspiled Luma module",
    on: "bare",
    pattern: /\?\.\s*[\w[(]|\?\?=?|\bstatic\s+#?\w+\s*=|\s#\w+\s*[=;(]/,
    path: WEB_JS,
    kinds: ["js"],
    explanation: "Luma serves module JavaScript as written (no transpiling), so optional chaining, ?? or class fields fail in browsers the store still supports.",
    recommendation: "Check the store's browser targets; otherwise use the older equivalent or add a build step.",
    manual: true
  },
  {
    id: "JS.CUSTOMER_DATA_RELOAD",
    severity: "medium",
    confidence: "medium",
    title: "customer-data sections reloaded or invalidated broadly",
    pattern: /customerData\s*\.\s*reload\s*\(\s*\[\s*\]|customerData\s*\.\s*reload\s*\([^)]*,\s*true\s*\)|customerData\s*\.\s*invalidate\s*\(\s*\[\s*['"]\*['"]/,
    kinds: ["js"],
    explanation: "Reloading all sections (or forcing a reload on every page) adds an uncached request per page view and defeats the section cache.",
    recommendation: "Reload only the sections the action changed, and declare them in sections.xml so Magento invalidates them after the POST."
  },
  {
    id: "JS.EVENT_NOT_NAMESPACED",
    severity: "low",
    confidence: "medium",
    title: "Event bound on document/window without a namespace",
    on: "code",
    pattern: /\$\s*\(\s*(document|window|['"]body['"])\s*\)\s*\.\s*on\s*\(\s*['"][a-z]+(\s+[a-z]+)*['"]/,
    kinds: ["js"],
    explanation: "Un-namespaced global handlers cannot be removed selectively and pile up when widgets are re-created (memory leaks on long-lived pages such as checkout).",
    recommendation: "Namespace events ('click.vendorWidget') and remove them in _destroy() with .off('.vendorWidget').",
    manual: true
  }
]);

const R = ruleMap([
  {
    id: "JS.NO_AMD",
    category: "frontend",
    severity: "medium",
    confidence: "medium",
    title: "Module JavaScript not wrapped in define()/require()",
    explanation: "Luma loads module JavaScript through RequireJS; code outside define() runs in the global scope, leaks variables and has no dependency order.",
    recommendation: "Wrap the file in define(['jquery', ...], function ($) { 'use strict'; ... return ...; });",
    kinds: ["js"]
  },
  {
    id: "JS.USE_STRICT",
    category: "frontend",
    severity: "low",
    confidence: "high",
    title: "AMD module without 'use strict'",
    explanation: "Magento's JavaScript standard puts 'use strict' at the top of each module function to catch implicit globals and silent errors.",
    recommendation: "Add 'use strict'; as the first statement of the define() callback.",
    kinds: ["js"]
  },
  {
    id: "JS.AJAX_NO_ERROR_HANDLER",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "AJAX call without error handling",
    explanation: "Without error/fail handling a failed request leaves the page silent or stuck in a loading state.",
    recommendation: "Handle .fail()/error (or catch) and show a translated, user-friendly message.",
    manual: true,
    kinds: ["js"]
  },
  {
    id: "JS.AJAX_NO_FORM_KEY",
    category: "frontend",
    severity: "medium",
    confidence: "low",
    title: "AJAX POST without form_key",
    explanation: "Storefront POST controllers validate the form key; a POST without it is rejected unless a global ajax setup adds it.",
    recommendation: "Send form_key (from $.mage.cookies.get('form_key') or the page) with every POST, or use mage/storage / a component that adds it.",
    manual: true,
    kinds: ["js"]
  },
  {
    id: "RJS.MAP_OVERRIDE",
    category: "requirejs",
    severity: "medium",
    confidence: "high",
    title: "requirejs-config map replaces a core Magento JS file",
    explanation: "A map replaces the file for every caller, so core fixes and other modules' mixins on it are lost; checkout components replaced this way break on upgrades.",
    recommendation: "Extend the core file with a mixin (config.mixins) or extend the widget/component instead.",
    manual: true,
    kinds: ["requirejs-config"]
  }
]);

export const jsTopicHook: TextTopicHook = (t, ctx) => {
  const out: ReviewFinding[] = [];
  if (!notHyva(ctx)) return out;
  const { bare, code } = t;
  const at = (i: number) => {
    const line = lineOf(t.starts, i);
    return [line, t.lines[line - 1] ?? ""] as const;
  };
  if (ctx.kind === "requirejs-config") {
    const map = bare.search(/\bmap\s*:/);
    if (map >= 0) {
      for (const m of code.slice(map).matchAll(/['"](Magento_\w+\/js\/[\w/.-]+|mage\/[\w/.-]+)['"]\s*:\s*['"](?!Magento_)[\w]+_\w+\//g)) {
        const [line, ev] = at(map + (m.index ?? 0));
        out.push(makeFinding(R["RJS.MAP_OVERRIDE"], line, ev, { title: `map replaces ${m[1]}` }));
      }
    }
    return out;
  }
  if (!WEB_JS.test(ctx.path) || /\/lib\/|\/vendor\/|\.min\.js$/.test(ctx.path)) return out;
  const def = bare.search(/\b(define|require|requirejs)\s*\(/);
  if (def < 0 && bare.trim().length > 0 && !/^\s*$/.test(bare)) {
    const [line, ev] = at(bare.search(/\S/));
    out.push(makeFinding(R["JS.NO_AMD"], line, ev));
  } else if (def >= 0 && /\bdefine\s*\(/.test(bare) && !/['"]use strict['"]/.test(code)) {
    const [line, ev] = at(def);
    out.push(makeFinding(R["JS.USE_STRICT"], line, ev));
  }
  for (const m of bare.matchAll(/\$\s*\.\s*(ajax|post)\s*\(|\bfetch\s*\(/g)) {
    const i = m.index ?? 0;
    const call = code.slice(i, i + 1500);
    const end = call.search(/\)\s*;/);
    const body = end > 0 ? call.slice(0, end + 400) : call;
    if (!/\b(error|fail|catch|always|complete)\b/.test(body)) {
      const [line, ev] = at(i);
      out.push(makeFinding(R["JS.AJAX_NO_ERROR_HANDLER"], line, ev));
    }
    if ((m[1] === "post" || /(type|method)\s*:\s*['"]POST['"]/i.test(body.slice(0, 800))) && !/form_key|formKey|serialize(Array)?\s*\(|new\s+FormData\s*\(/.test(code)) {
      const [line, ev] = at(i);
      out.push(makeFinding(R["JS.AJAX_NO_FORM_KEY"], line, ev));
    }
  }
  return out;
};
