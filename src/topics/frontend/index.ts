/**
 * Frontend topic: the full frontend checklist (FE-LAYOUT, FE-TPL, FE-JS, FE-CSS,
 * FE-HYVA, FE-A11Y, FE-EMAIL).
 *
 * Files in this folder:
 *   - index.ts           the topic definition
 *   - checks.ts          mandatory checks FE-LAYOUT-001 … FE-EMAIL-004 (57)
 *   - template-rules.ts  PHTML / Knockout template rules (docblocks, helpers, echo style, inline require, Alpine CSP, a11y)
 *   - js-rules.ts        Luma JavaScript and requirejs-config rules (AMD, strict mode, URLs, $t, AJAX, customer-data, map overrides)
 *   - style-rules.ts     Luma LESS rules (theme _module.less copies, colours, media queries, global selectors)
 *   - xml-rules.ts       layout rules (override files, names, default handle, moves, template paths)
 *   - email-rules.ts     email template structure and TransportBuilder usage
 * Skill: skills/magento-frontend-review/ (references/frontend-checklist.md).
 */
import type { ReviewTopic } from "../types.js";
import { FE_CHECKS } from "./checks.js";

export const frontendTopic: ReviewTopic = {
  id: "frontend",
  title: "Frontend (layout, templates, JS, LESS, Hyvä, accessibility, emails)",
  aliases: ["frontend", "fe", "theme", "themes", "hyva", "hyvä", "luma", "layout", "layout xml", "templates", "phtml", "javascript", "js", "requirejs", "knockout", "less", "css", "styles", "tailwind", "alpine", "accessibility", "a11y", "email templates", "frontend review"],
  description: "Layout XML, PHTML templates, Luma JavaScript (RequireJS, mixins, Knockout, customer-data), LESS, Hyvä (Alpine.js, Tailwind, CSP), accessibility and transactional email templates.",
  categories: ["C18", "C19", "C20", "C22", "C23", "C24", "C25", "C26"],
  ruleCategories: ["frontend", "layout", "requirejs", "accessibility"],
  extraRules: [],
  checks: FE_CHECKS,
  label: "Frontend checks",
  icon: "🎨",
  inFullReview: false,
  kinds: ["phtml", "html", "email", "js", "requirejs-config", "less", "css", "xml"],
  runners: ["eslint", "stylelint"],
  skills: ["magento-frontend-review"]
};
