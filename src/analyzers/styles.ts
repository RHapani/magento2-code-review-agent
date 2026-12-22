/**
 * LESS / CSS review: !important, nesting, selector specificity, duplicates,
 * remote imports, font loading and Hyvä (Tailwind) mismatch.
 */
import { lineOf, mask, maxDepth } from "./source.js";
import { runPatternRules, texts, type PatternRule } from "./rule-engine.js";
import { defineRules, makeFinding, ruleMap, type FileContext, type ReviewFinding } from "./types.js";
import { STYLE_TOPIC_HOOKS } from "../topics/analyzers.js";

const STYLE: Array<"less" | "css"> = ["less", "css"];

const patternRules: PatternRule[] = defineRules<PatternRule>([
  {
    id: "CSS.IMPORTANT",
    category: "css",
    severity: "low",
    confidence: "high",
    title: "!important used",
    pattern: /!important/,
    explanation: "!important escalates specificity wars and makes themes hard to override.",
    recommendation: "Increase specificity deliberately or fix the cascade/import order instead.",
    kinds: STYLE
  },
  {
    id: "CSS.ID_SELECTOR",
    category: "css",
    severity: "low",
    confidence: "medium",
    title: "ID selector used for styling",
    pattern: /(^|[\s,>+~])#[a-zA-Z][\w-]*[^{;:]*\{/,
    exclude: /^\s*#[\w-]+\s*\(|@media|^\s*\/\//,
    explanation: "ID selectors have very high specificity and are hard to override in child themes.",
    recommendation: "Use class selectors.",
    kinds: STYLE
  },
  {
    id: "CSS.UNIVERSAL_SELECTOR",
    category: "css",
    severity: "low",
    confidence: "medium",
    title: "Universal selector (*) rule",
    pattern: /(^|[\s,>])\*\s*(\{|,)/,
    explanation: "Universal selectors are expensive and affect every element.",
    recommendation: "Target specific elements/classes.",
    kinds: STYLE
  },
  {
    id: "CSS.REMOTE_IMPORT",
    category: "performance",
    severity: "medium",
    confidence: "high",
    title: "Remote @import (render-blocking, CSP)",
    on: "code",
    pattern: /@import\s+(url\(\s*)?['"]?(https?:)?\/\//,
    explanation: "Remote imports block rendering, add a network round trip and require CSP whitelisting.",
    recommendation: "Self-host the asset or load it with <link rel=preload> in layout.",
    kinds: STYLE
  },
  {
    id: "CSS.EMPTY_RULE",
    category: "css",
    severity: "low",
    confidence: "high",
    title: "Empty rule set",
    multiline: true,
    pattern: /[^{}\s][^{}]*\{\s*\}/,
    explanation: "Empty rules add bytes without effect.",
    recommendation: "Remove the empty rule.",
    kinds: STYLE
  },
  {
    id: "CSS.HYVA_LESS",
    category: "frontend",
    severity: "low",
    confidence: "high",
    title: "LESS file inside a Hyvä theme",
    pattern: /[\s\S]/,
    once: true,
    when: ctx => ctx.frontend === "hyva" && ctx.kind === "less",
    explanation: "Hyvä themes compile Tailwind CSS; LESS files are not processed.",
    recommendation: "Move styles to the theme's Tailwind config / CSS in web/tailwind.",
    kinds: ["less"]
  }
]);

const R = ruleMap([
  {
    id: "CSS.DEEP_NESTING",
    category: "css",
    severity: "low",
    confidence: "high",
    title: "LESS nesting deeper than 4 levels",
    explanation: "Deep nesting generates over-specific selectors and bloated CSS.",
    recommendation: "Flatten selectors (BEM-style classes) and keep nesting ≤ 3-4 levels.",
    kinds: ["less"]
  },
  {
    id: "CSS.DUPLICATE_VARIABLE",
    category: "css",
    severity: "low",
    confidence: "high",
    title: "LESS variable declared more than once in the same file",
    explanation: "Later declarations silently override earlier ones (lazy evaluation).",
    recommendation: "Declare each variable once; override in _variables.less of the child theme.",
    kinds: ["less"]
  },
  {
    id: "CSS.DUPLICATE_SELECTOR",
    category: "css",
    severity: "low",
    confidence: "medium",
    title: "Same selector defined multiple times",
    explanation: "Duplicate selectors make styles hard to maintain and cause conflicts.",
    recommendation: "Merge the rule sets.",
    kinds: STYLE
  },
  {
    id: "CSS.FONT_DISPLAY",
    category: "performance",
    severity: "low",
    confidence: "high",
    title: "@font-face without font-display",
    explanation: "Without font-display, text stays invisible while fonts load (FOIT) and shifts layout.",
    recommendation: "Add font-display: swap (or optional) and preload critical fonts.",
    kinds: STYLE
  }
]);

export function analyzeStyles(source: string, ctx: FileContext): ReviewFinding[] {
  const t = texts(source, mask(source, ctx.kind === "less" ? "less" : "css"));
  const out = runPatternRules(patternRules, t, ctx);
  for (const hook of STYLE_TOPIC_HOOKS) out.push(...hook(t, ctx));
  const at = (l: number) => t.lines[l - 1] ?? "";

  if (ctx.kind === "less") {
    const depth = maxDepth(`{${t.bare}}`, 0, t.bare.length + 1);
    if (depth > 4) {
      // locate first line exceeding depth
      let d = 0;
      for (let i = 0; i < t.bare.length; i++) {
        if (t.bare[i] === "{") {
          d++;
          if (d > 4) {
            const line = lineOf(t.starts, i);
            out.push(makeFinding(R["CSS.DEEP_NESTING"], line, at(line), { title: `LESS nesting depth ${depth} (> 4)` }));
            break;
          }
        } else if (t.bare[i] === "}") d--;
      }
    }
    const vars = new Map<string, number>();
    const vre = /^\s*@([\w-]+)\s*:/gm;
    let m: RegExpExecArray | null;
    while ((m = vre.exec(t.bare))) {
      if (/^(media|import|charset|font-face|keyframes|supports)$/.test(m[1])) continue;
      const line = lineOf(t.starts, m.index);
      if (vars.has(m[1])) out.push(makeFinding(R["CSS.DUPLICATE_VARIABLE"], line, at(line), { title: `LESS variable @${m[1]} declared again (first at line ${vars.get(m[1])})` }));
      else vars.set(m[1], line);
    }
  }

  // Duplicate top-level selectors (only depth-0 rules).
  const seen = new Map<string, number>();
  let depth = 0;
  let segStart = 0;
  for (let i = 0; i < t.bare.length; i++) {
    const c = t.bare[i];
    if (c === "{") {
      if (depth === 0) {
        const sel = t.bare.slice(segStart, i).trim().replace(/\s+/g, " ");
        if (sel && !sel.startsWith("@") && !/^\.[\w-]+\s*\(/.test(sel) && !/[;]/.test(sel)) {
          const line = lineOf(t.starts, i);
          if (seen.has(sel)) out.push(makeFinding(R["CSS.DUPLICATE_SELECTOR"], line, at(line), { title: `Selector "${sel.slice(0, 60)}" also defined at line ${seen.get(sel)}` }));
          else seen.set(sel, line);
        }
      }
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) segStart = i + 1;
    } else if (c === ";" && depth === 0) segStart = i + 1;
  }

  const ff = /@font-face\s*\{([^}]*)\}/g;
  let fm: RegExpExecArray | null;
  while ((fm = ff.exec(t.bare))) {
    if (!/font-display/.test(fm[1])) {
      const line = lineOf(t.starts, fm.index);
      out.push(makeFinding(R["CSS.FONT_DISPLAY"], line, at(line)));
    }
  }
  return out.sort((a, b) => a.line - b.line);
}
