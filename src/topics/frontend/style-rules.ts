/**
 * Frontend topic: LESS/CSS rules for Luma themes and modules (FE-CSS). Never run on
 * Hyvä (Tailwind) files. Run by the styles analyzer through src/topics/analyzers.ts.
 */
import { lineOf } from "../../analyzers/source.js";
import type { TextTopicHook } from "../../analyzers/topic-hooks.js";
import { makeFinding, ruleMap, type ReviewFinding } from "../../analyzers/types.js";

const R = ruleMap([
  {
    id: "CSS.THEME_MODULE_OVERRIDE",
    category: "frontend",
    severity: "medium",
    confidence: "high",
    title: "Theme replaces a module's _module.less instead of extending it",
    explanation: "A theme copy of Magento_X/web/css/source/_module.less replaces all of the module's styles; upgrades and parent theme fixes no longer apply.",
    recommendation: "Put theme changes in Magento_X/web/css/source/_extend.less (or the theme's _extend.less) and keep the parent files untouched.",
    kinds: ["less"]
  },
  {
    id: "CSS.HARDCODED_COLOR",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "Many hard-coded colours instead of UI library variables",
    explanation: "Colours written as literals everywhere cannot be changed from the theme's variables and drift apart.",
    recommendation: "Use the Magento UI library variables (@color-*, @primary__color, @link__color …) or define theme variables once.",
    manual: true,
    kinds: ["less"]
  },
  {
    id: "CSS.RAW_MEDIA_QUERY",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "Hand-written @media query in Luma LESS",
    explanation: "Luma groups responsive styles through the .media-width() mixin so they compile into the right breakpoint files (styles-m/styles-l).",
    recommendation: "Use .media-width(@extremum, @break) when (@extremum = 'max') and (@break = @screen__m) { … }.",
    manual: true,
    kinds: ["less"]
  },
  {
    id: "CSS.GLOBAL_ELEMENT_SELECTOR",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "Module LESS restyles global elements",
    explanation: "Top-level rules for bare elements or shared classes (div, a, .button, .action) in a module change the whole store.",
    recommendation: "Scope selectors under a module-specific class (.vendor-module-…).",
    manual: true,
    kinds: ["less"]
  }
]);

export const styleTopicHook: TextTopicHook = (t, ctx) => {
  const out: ReviewFinding[] = [];
  if (ctx.kind !== "less" || ctx.frontend === "hyva" || ctx.frontend === "pwa") return out;
  const at = (i: number) => {
    const line = lineOf(t.starts, i);
    return [line, t.lines[line - 1] ?? ""] as const;
  };
  if (!/^app\/design\/frontend\/Magento\//.test(ctx.path) && /^app\/design\/frontend\/[^/]+\/[^/]+\/Magento_\w+\/web\/css\/source\/_module\.less$/.test(ctx.path)) {
    out.push(makeFinding(R["CSS.THEME_MODULE_OVERRIDE"], 1, t.lines[0] ?? ""));
  }
  const bare = t.bare;
  const colors = [...bare.matchAll(/:\s*[^;{}]*#[0-9a-fA-F]{3,8}\b/g)].filter(m => !/^\s*@[\w-]+\s*:/.test(t.lines[lineOf(t.starts, m.index ?? 0) - 1] ?? ""));
  if (colors.length >= 5) {
    const [line, ev] = at(colors[0].index ?? 0);
    out.push(makeFinding(R["CSS.HARDCODED_COLOR"], line, ev, { title: `${colors.length} hard-coded colours instead of variables` }));
  }
  const media = bare.search(/@media\b[^{]*\d+px/);
  if (media >= 0) {
    const [line, ev] = at(media);
    out.push(makeFinding(R["CSS.RAW_MEDIA_QUERY"], line, ev));
  }
  if (/\/view\/(frontend|base)\/web\/css\/source\//.test(ctx.path)) {
    // Top-level selectors only (depth 0).
    let depth = 0;
    let start = 0;
    for (let i = 0; i < bare.length; i++) {
      const c = bare[i];
      if (c === "{") {
        if (depth === 0) {
          const sel = bare.slice(start, i).trim().split(/\n/).pop()!.trim();
          if (/^(div|a|p|span|ul|li|button|input|body|html|h[1-6]|img|table|\.button|\.action|\.btn)(\s*[,:{]|\s*$)/.test(sel) && !/^\.(media-width|lib-)|^@/.test(sel)) {
            const [line, ev] = at(i);
            out.push(makeFinding(R["CSS.GLOBAL_ELEMENT_SELECTOR"], line, ev, { title: `Top-level rule for ${sel}` }));
            break;
          }
        }
        depth++;
      } else if (c === "}") {
        depth = Math.max(0, depth - 1);
        if (depth === 0) start = i + 1;
      } else if (c === ";" && depth === 0) start = i + 1;
    }
  }
  return out;
};
