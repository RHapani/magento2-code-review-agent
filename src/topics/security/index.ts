/**
 * Security topic: the full security checklist (SEC-XSS, SEC-SQLI, SEC-CSRF,
 * SEC-AUTHZ, SEC-INPUT, SEC-RCE, SEC-XXE, SEC-SSRF, SEC-FILE, SEC-SECRET,
 * SEC-CRYPTO, SEC-SESS, SEC-CSP, SEC-PAY, SEC-RATE, SEC-INFO, SEC-DEP, SEC-MISC).
 *
 * Files in this folder:
 *   - index.ts        the topic definition
 *   - checks.ts       mandatory checks SEC-XSS-001 … SEC-MISC-007 (107)
 *   - php-rules.ts    PHP/PHTML rules no other analyzer covers
 *   - xml-rules.ts    config.xml CSP/security defaults, csp_whitelist, UI listing and webapi rules
 *   - email-rules.ts  transactional email template rules (view/<area>/email/*.html)
 * Skill: skills/magento-security/ (references/security-checklist.md).
 */
import type { ReviewTopic } from "../types.js";
import { SEC_CHECKS } from "./checks.js";

export const securityTopic: ReviewTopic = {
  id: "security",
  title: "Security (full checklist)",
  aliases: ["security", "sec", "secure", "security review", "security audit", "vulnerabilities", "vulnerability", "owasp", "xss", "sqli", "sql injection", "csrf", "acl", "authorization", "access control", "pci", "payment security"],
  description: "Output escaping, SQL injection, CSRF, ACL/authorization and IDOR, input validation, code execution and template injection, XXE, SSRF and redirects, uploads and files, secrets, crypto, sessions and cookies, CSP, payment and pricing abuse, rate limiting, information disclosure, dependencies and backdoors.",
  categories: ["C11"],
  ruleCategories: ["security"],
  extraRules: [],
  checks: SEC_CHECKS,
  label: "Security checks",
  icon: "🔒",
  inFullReview: false,
  kinds: ["php", "phtml", "xml", "graphqls", "js", "requirejs-config", "html", "email", "composer", "nginx", "htaccess", "gitignore"],
  runners: ["composer-audit"],
  skills: ["magento-security"]
};
