/**
 * Frontend topic: email template structure (FE-EMAIL) and email sending in PHP.
 */
import { lineOf } from "../../analyzers/source.js";
import type { PhpScan, TextTopicHook } from "../../analyzers/topic-hooks.js";
import { makeFinding, ruleMap, type ReviewFinding } from "../../analyzers/types.js";

const R = ruleMap([
  {
    id: "EMAIL.NO_SUBJECT",
    category: "frontend",
    severity: "medium",
    confidence: "high",
    title: "Email template without <!--@subject ... @--> comment",
    explanation: "File-based email templates declare their subject in an <!--@subject {{trans \"...\"}} @--> comment at the top; without it the email has no translated subject.",
    recommendation: "Add <!--@subject {{trans \"Your %store_name order\" store_name=$store.frontend_name}} @--> as the first line.",
    kinds: ["email"]
  },
  {
    id: "EMAIL.NO_VARS",
    category: "frontend",
    severity: "low",
    confidence: "high",
    title: "Email template without <!--@vars @--> comment",
    explanation: "The @vars comment lists the template's variables for the admin variable picker when merchants customise the template.",
    recommendation: "Add <!--@vars {\"var customer.name\":\"Customer Name\", …} @--> listing every variable the template uses.",
    kinds: ["email"]
  },
  {
    id: "EMAIL.NO_HEADER_FOOTER",
    category: "frontend",
    severity: "low",
    confidence: "medium",
    title: "Email template does not include the configured header/footer",
    explanation: "The header template applies the theme's email CSS ({{css}} / {{inlinecss}}) and branding; templates without it render unstyled in mail clients.",
    recommendation: "Start with {{template config_path=\"design/email/header_template\"}} and end with {{template config_path=\"design/email/footer_template\"}}; keep styles in the theme's email CSS files.",
    manual: true,
    kinds: ["email"]
  }
]);

export const emailStructureHook: TextTopicHook = (t, ctx) => {
  const out: ReviewFinding[] = [];
  if (ctx.kind !== "email") return out;
  const raw = t.raw;
  const isPart = /(^|\/)(header|footer)\.html$/.test(ctx.path);
  if (!isPart && !/<!--\s*@subject\b/.test(raw)) out.push(makeFinding(R["EMAIL.NO_SUBJECT"], 1, t.lines[0] ?? ""));
  if (!isPart && /\{\{\s*(var|trans|depend|if|for)\b/.test(raw) && !/<!--\s*@vars\b/.test(raw)) out.push(makeFinding(R["EMAIL.NO_VARS"], 1, t.lines[0] ?? ""));
  if (!isPart && !/design\/email\/header_template|\{\{\s*(inlinecss|css)\b/.test(raw)) {
    const i = raw.search(/<(table|div|p|h1)\b/);
    const line = i >= 0 ? lineOf(t.starts, i) : 1;
    out.push(makeFinding(R["EMAIL.NO_HEADER_FOOTER"], line, t.lines[line - 1] ?? ""));
  }
  return out;
};

const P = ruleMap([
  {
    id: "MAGENTO.EMAIL.NO_STORE_OPTION",
    category: "frontend",
    severity: "medium",
    confidence: "medium",
    title: "Email sent without the store in template options",
    explanation: "Without 'store' in setTemplateOptions() the email uses the default store's design, locale and URLs instead of the customer's store view.",
    recommendation: "Call setTemplateOptions(['area' => Area::AREA_FRONTEND, 'store' => $storeId]) for the store the email belongs to.",
    manual: true,
    kinds: ["php"]
  },
  {
    id: "MAGENTO.EMAIL.HARDCODED_SENDER",
    category: "frontend",
    severity: "low",
    confidence: "high",
    title: "Email sender address hard-coded",
    explanation: "A literal sender bypasses the store's email identities (Stores > Configuration > Store Email Addresses) and breaks SPF/DMARC per environment.",
    recommendation: "Use setFromByScope('general', $storeId) or a configurable sender identity.",
    kinds: ["php"]
  }
]);

export function emailSendingChecks(s: PhpScan): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  if (s.isTest) return out;
  const code = s.t.code;
  const push = (id: keyof typeof P, i: number) => {
    const line = lineOf(s.starts, i);
    out.push(makeFinding(P[id], line, s.at(line)));
  };
  const opt = code.search(/->\s*setTemplateOptions\s*\(\s*\[/);
  if (opt >= 0 && /->\s*setTemplateIdentifier\s*\(/.test(code)) {
    const args = code.slice(opt, opt + 400);
    if (!/['"]store['"]\s*=>/.test(args)) push("MAGENTO.EMAIL.NO_STORE_OPTION", opt);
  }
  const from = code.search(/->\s*setFrom(ByScope)?\s*\(\s*(\[[^\]]*['"]email['"]\s*=>\s*)?['"][^'"\s]+@[^'"\s]+['"]/);
  if (from >= 0) push("MAGENTO.EMAIL.HARDCODED_SENDER", from);
  return out;
}
