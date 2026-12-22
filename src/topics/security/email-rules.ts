/**
 * Security topic: transactional email templates (view/<area>/email/*.html).
 *
 * The email template filter escapes {{var}} and {{trans}} output by default;
 * |raw switches that off (Magento\Email\Model\Template\Filter::varDirective()).
 */
import type { PatternRule } from "../../analyzers/rule-engine.js";
import { defineRules } from "../../analyzers/types.js";


export const emailPatternRules: PatternRule[] = defineRules<PatternRule>([
  {
    id: "EMAIL.RAW_VAR",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Email template prints a variable with |raw",
    on: "raw",
    pattern: /\{\{\s*var\s+([\w.$]+)[^}]*\|\s*raw\b|\{\{\s*trans\b[^}]*\$\w+\.(\w*name|\w*comment\w*|note|message|\w*address\w*|email|telephone|company|street|city|title|detail|nickname)\b[^}]*\|\s*raw\b/,
    exclude: /\{\{\s*var\s+(formatted\w*|payment_html|template_styles|\w*_html|\w*Html)\s*\|\s*raw\s*\}\}/,
    explanation: "{{var}} and {{trans}} output is HTML-escaped by default; |raw turns that off, so customer-written data (names, comments, addresses) injects HTML into emails sent to customers and admins.",
    recommendation: "Drop |raw for user data; keep it only for HTML that Magento builds itself (formatted addresses, payment_html).",
    manual: true,
    kinds: ["email"]
  }
]);

