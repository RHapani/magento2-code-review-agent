---
name: magento-frontend-review
description: >-
  Magento 2 storefront and admin frontend review (full 57-item FE checklist with topic frontend), per theme stack: Hyva (Alpine.js, Tailwind, Hyva CSP, compatibility modules, Luma fallback routes), Luma (RequireJS, mixins, x-magento-init, Knockout UI components, customer-data, LESS), Breeze or PWA, plus phtml escaping and form keys. Use when the user asks to review Magento templates, JS, mixins, Alpine components, LESS or a theme. Checklist categories C18 to C26. Never applies RequireJS or Knockout rules to Hyva code, and never calls a JS dependency unused because one file does not reference it.
---

# Magento Frontend Review Skill

Checklist categories C18–C26 (JavaScript, RequireJS, UI components/Knockout, JS security and performance, Hyvä/Alpine.js, LESS/CSS, phtml, theme architecture).

1. The `review_path` / `review_git_diff` evidence reports the stack of each theme (Hyvä, Luma, Breeze, PWA); each file is reviewed against its own stack (`detect_frontend_stack` only for a standalone question).
   - Hyvä: Alpine.js and Tailwind rules; flag RequireJS, `x-magento-init`, `data-mage-init`, jQuery or Knockout use. Do not apply RequireJS/Knockout requirements. Exception: routes rendered through the Hyvä Luma fallback (often checkout) run the Luma stack, so review those with the Luma rules.
   - Luma: RequireJS module structure, mixins, UI components, Knockout bindings, LESS variables and `_module.less` / `_extend.less`.
2. Templates: every `<?= ?>` output must use the right escaper (`escapeHtml`, `escapeHtmlAttr`, `escapeUrl`, `escapeJs`, `escapeCss`); POST forms need `getBlockHtml('formkey')`; inline scripts need `$secureRenderer` for CSP.
3. Never recommend removing a JS dependency because it looks unused in one file. Check `requirejs-config.js` map/paths/mixins, layout XML and templates first; the analyzer reports such cases as "verify manually".
4. Full frontend checklist: for a frontend-only review call the review tool with `topic: "frontend"`. The evidence lists the 57 mandatory checks FE-LAYOUT-001 … FE-EMAIL-004 (layout, templates, JS, LESS, Hyvä, accessibility, email templates); give every id a verdict in `mandatoryChecks`, `not-applicable` for stacks or file types not in scope.
5. `eslint` and `stylelint` run by default inside `review_path` / `review_git_diff` when the project has them.

## References

Read a file only when the review needs it:

- [references/hyva-alpine.md](references/hyva-alpine.md): when the file belongs to a Hyvä theme or module.
- [references/luma-requirejs-knockout.md](references/luma-requirejs-knockout.md): when the file belongs to a Luma-based theme or a Hyvä fallback route.
- [references/template-escaping.md](references/template-escaping.md): when reviewing any .phtml output.
- [references/frontend-checklist.md](references/frontend-checklist.md): for a full frontend review (`topic: "frontend"`): all 57 checks FE-LAYOUT-001 … FE-EMAIL-004 with their rules.

Finish with one `format_review_report` call so the answer uses the 4-section report (see the magento-review-report skill).
