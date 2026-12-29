# Manual smoke test plan

1. Run `npm install`, `npm run typecheck`, `npm test` and `npm run build`.
2. Start from a Magento project root using `MAGENTO_PROJECT_ROOT`.
3. Connect with Cursor and verify the 22 tools, the `magento-review://checklist` resources and the `magento_code_review` prompt are listed.
4. Run `get_project_context` and `detect_frontend_stack`; check edition, MSI and Hyvä/Luma per theme.
5. Run `review_path` on one custom module and check findings for PHP, XML, phtml and JS.
6. Change a file and run `review_git_diff`; only changed lines are reported and pre-existing findings are counted.
7. Run `run_static_analysis` with `xmllint` and `php-lint`; tools that are not installed show as skipped.
8. Verify `../` paths outside the configured root are rejected.
9. Verify `review_file` refuses `app/etc/env.php`, `auth.json` and `.env`, and no secret value appears in any output.
10. On a Hyvä theme, verify no RequireJS/Knockout requirement is raised for Alpine.js templates.
11. Run the `magento_code_review` prompt and verify the final answer has the four sections: Review Findings, Overall Assessment, Roadmap Recommendations, Next Steps.
