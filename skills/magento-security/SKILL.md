---
name: magento-security
description: >-
  Magento 2 security review (full 107-item SEC checklist with topic security): output escaping and XSS, email template |raw, template injection, CSP and inline scripts, SQL built from input, CSRF and form keys, admin ACL and ADMIN_RESOURCE, web API anonymous/self access, file and path handling, SSRF, unserialize, secrets and PII in logs. Use when the user asks for a security audit, pentest-style code review, or about XSS, SQL injection, CSRF, ACL or leaked credentials in Magento code. Checklist categories C11, C21, C25. Not for dependency CVE scanning alone (magento-devops-review runs composer audit). Separates exploitable paths from pattern-only warnings, never reads or prints secret values, does not attack a live site.
---

# Magento Security Review Skill

Check input validation, output escaping, SQL construction, ACL, authorization, CSRF, SSRF, file operations, deserialization, secrets, PII logging, upload handling and API token handling. Distinguish exploitable paths from pattern-only warnings.

Checklist categories: C11,C21,C25 (`get_review_checklist`). Use `review_path` / `review_git_diff` for rule evidence and verify each finding in the code before reporting it.

## Full security checklist

For a security-only review call the review tool with `topic: "security"`. The evidence lists the 107 mandatory checks SEC-XSS-001 … SEC-MISC-007 (XSS, SQLI, CSRF, AUTHZ, INPUT, RCE, XXE, SSRF, FILE, SECRET, CRYPTO, SESS, CSP, PAY, RATE, INFO, DEP, MISC) with their rule hits. Treat request, header, cookie, API, GraphQL, import, third-party, queue and user- or admin-written database values as untrusted; trace each hit from source to sink; decide the AI-guided checks by reading the code; give every id a verdict in `mandatoryChecks`.

## References

Read a file only when the review needs it:

- [references/output-escaping-and-csp.md](references/output-escaping-and-csp.md): when templates, HTML built in PHP, inline scripts or csp_whitelist.xml.
- [references/request-and-access-safety.md](references/request-and-access-safety.md): when controllers, admin ACL, web API access, SQL, files, outbound calls or secrets.
- [references/security-checklist.md](references/security-checklist.md): for a full security review (`topic: "security"`): all 107 checks SEC-XSS-001 … SEC-MISC-007 with their rules.

Finish with one `format_review_report` call so the answer uses the 4-section report (see the magento-review-report skill).
