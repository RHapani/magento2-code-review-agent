/**
 * Shared types for every analyzer (PHP, PHTML, XML, JS, LESS/CSS, GraphQL,
 * Composer, infrastructure and cross-file project checks).
 */

export type FindingSeverity = "critical" | "high" | "medium" | "low" | "info";
export type FindingConfidence = "high" | "medium" | "low";

export interface ReviewFinding {
  ruleId: string;
  category: string;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  title: string;
  line: number;
  evidence: string;
  explanation: string;
  recommendation: string;
  requiresManualVerification: boolean;
  /** Project-relative file path. Set by the engine; single-source analyzers leave it empty. */
  file?: string;
  /** Source of the finding: a built-in rule or an external runner (phpcs, phpstan, ...). */
  source?: string;
  /** True when the line was added or changed by the reviewed Git diff. */
  introducedByChange?: boolean;
}

export type FileKind =
  | "php"
  | "phtml"
  | "xml"
  | "js"
  | "requirejs-config"
  | "html"
  | "email"
  | "less"
  | "css"
  | "graphqls"
  | "composer"
  | "json"
  | "dockerfile"
  | "compose"
  | "workflow"
  | "shell"
  | "nginx"
  | "htaccess"
  | "gitignore"
  | "other";

export type FrontendStack = "hyva" | "luma" | "breeze" | "pwa" | "unknown";

/** Per-file context handed to analyzers. */
export interface FileContext {
  /** Project-relative path with forward slashes. */
  path: string;
  kind: FileKind;
  /** Frontend technology the file belongs to (theme or module template), when known. */
  frontend?: FrontendStack;
  /** Whether Magento Inventory (MSI) modules are present in the project. */
  msiInstalled?: boolean;
  /** Whether the project uses Hyvä anywhere. */
  hyvaInstalled?: boolean;
}

export interface RuleMeta {
  id: string;
  category: string;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  title: string;
  explanation: string;
  recommendation: string;
  manual?: boolean;
  /** File kinds the rule applies to (for the rule catalog). */
  kinds: FileKind[];
}

export function makeFinding(rule: RuleMeta, line: number, evidence: string, overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    ruleId: rule.id,
    category: rule.category,
    severity: rule.severity,
    confidence: rule.confidence,
    title: rule.title,
    line: Math.max(1, line),
    evidence: redact(rule.id, evidence.trim().slice(0, 300)),
    explanation: rule.explanation,
    recommendation: rule.recommendation,
    requiresManualVerification: Boolean(rule.manual),
    source: "built-in",
    ...overrides
  };
}

/** Never echo secret values back in reports. */
export function redact(ruleId: string, evidence: string): string {
  if (!/SECRET|PASSWORD|CREDENTIAL/.test(ruleId)) return evidence;
  return evidence
    .replace(/(['"])([^'"]{2})[^'"]{4,}\1/g, "$1$2****$1")
    .replace(/((?:pass(?:word|wd)?|secret|token|api[_-]?key|private[_-]?key)\w*\s*[=:]\s*['"]?)([^\s'"*]{2})[^\s'"]*/gi, "$1$2****")
    .replace(/AKIA[0-9A-Z]{12}/g, "AKIA****")
    .replace(/(sk_live_|ghp_)[0-9A-Za-z]+/g, "$1****");
}

/** Global registry of every built-in rule, used by the checklist catalog and `list_review_rules`. */
export const RULE_REGISTRY = new Map<string, RuleMeta>();

export function defineRules<T extends RuleMeta>(rules: T[]): T[] {
  for (const r of rules) {
    if (RULE_REGISTRY.has(r.id)) throw new Error(`Duplicate rule id ${r.id}`);
    RULE_REGISTRY.set(r.id, r);
  }
  return rules;
}

/** Convenience to define a single rule and get it back by id. */
export function ruleMap<T extends RuleMeta>(rules: T[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const r of defineRules(rules)) out[r.id] = r;
  return out;
}
