import { test } from "node:test";
import assert from "node:assert/strict";
import { cell, dedupeFindings, renderReviewReport, type ReportFinding } from "../src/report/format.js";
import { analyzePhp } from "../src/analyzers/php-heuristics.js";
import { toReportFinding } from "../src/tools/register.js";

const base: ReportFinding = {
  severity: "medium",
  file: "app/code/Vendor/Module/Model/Foo.php",
  line: 10,
  issue: "Direct ObjectManager usage",
  impact: "Hidden dependencies",
  fix: "Use constructor DI"
};

test("renders all four sections in order", () => {
  const md = renderReviewReport({ findings: [base] });
  const idx = ["## 1. Review Findings", "## 2. Overall Assessment", "## 3. Roadmap Recommendations", "## 4. Next Steps"].map(h =>
    md.indexOf(h)
  );
  idx.forEach(i => assert.ok(i >= 0));
  assert.deepEqual([...idx].sort((a, b) => a - b), idx);
  assert.doesNotMatch(md, /\| # \| Severity \|/, "findings are a list, not a table");
  for (const label of ["Severity", "File", "Issue / Gap", "Impact", "Recommended Fix"]) {
    assert.match(md, new RegExp(`\\*\\*${label.replace("/", "\\/")} :\\*\\* `));
  }
  for (const m of ["Architecture", "Security", "Code Quality", "Test Coverage", "Documentation", "Production Readiness"]) {
    assert.match(md, new RegExp(`\\| ${m} \\|`));
  }
});

test("sorts by severity, uses emoji labels and file:line", () => {
  const md = renderReviewReport({
    findings: [
      { ...base, severity: "low", issue: "Low issue" },
      { ...base, severity: "critical", issue: "Critical issue", line: 3 }
    ]
  });
  assert.match(md, /### 1\. Critical issue\n\n\*\*Severity :\*\* 🔴 Critical  \n\*\*File :\*\* `app\/code\/Vendor\/Module\/Model\/Foo\.php:3`  \n/);
  assert.match(md, /### 2\. Low issue\n\n\*\*Severity :\*\* 🔵 Low/);
});

test("merges duplicates and keeps the highest severity", () => {
  const merged = dedupeFindings([base, { ...base }, { ...base, line: 20, severity: "high" }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].severity, "high");
  assert.deepEqual(merged[0].lines, [10, 20]);
  assert.match(renderReviewReport({ findings: merged }), /Foo\.php:10,20/);
});

test("shows implementation status and caps next steps at 5", () => {
  const md = renderReviewReport({
    findings: [{ ...base, status: "missing" }],
    roadmap: [{ priority: "P1", item: "PHPStan adapter", benefit: "Type safety", status: "partial" }],
    nextSteps: ["a", "b", "c", "d", "e", "f", "a"]
  });
  assert.match(md, /\*\*Missing:\*\* Direct ObjectManager usage/);
  assert.match(md, /PHPStan adapter _\(Partial\)_/);
  assert.match(md, /5\. e/);
  assert.doesNotMatch(md, /6\. /);
});

test("escapes pipes and newlines in table cells", () => {
  assert.equal(cell("a | b\nc"), "a \\| b c");
  assert.equal(cell(""), "—");
});

test("maps heuristic findings into the report layout", () => {
  const src = "<?php\n$x = \\Magento\\Framework\\App\\ObjectManager::getInstance();\nvar_dump($x);\n";
  const rows = analyzePhp(src).map(f => toReportFinding("app/code/V/M/X.php", f));
  const md = renderReviewReport({ findings: rows });
  assert.match(md, /\*\*File :\*\* `app\/code\/V\/M\/X\.php:2`  \n\*\*Issue \/ Gap :\*\* Direct ObjectManager usage detected \(verify manually\)/);
  assert.match(md, /`app\/code\/V\/M\/X\.php:3`/);
});

test("every report ends with the closing footer and prints no notes block", async () => {
  const { REPORT_FOOTER } = await import("../src/report/format.js");
  const { readFileSync } = await import("node:fs");
  const md = renderReviewReport({ findings: [base], nextSteps: ["Fix it"], notes: ["Analyzers: phpcs 9"] } as never);
  assert.ok(md.trimEnd().endsWith(REPORT_FOOTER), "footer must be the last lines");
  assert.ok(md.indexOf("## 4. Next Steps") < md.indexOf(REPORT_FOOTER));
  assert.ok(!md.includes("Analyzers: phpcs 9"), "notes are no longer printed");
  assert.ok(REPORT_FOOTER.includes("Thanks for using [Rohan Hapani](https://rohanhapani.com/)'s Magento 2 Code Review Agent MCP!"));
  assert.doesNotMatch(REPORT_FOOTER, /v\d+\.\d+/, "footer carries no version");
  for (const f of ["skills/magento-review-report/SKILL.md", "skills/magento-review-report/references/example-report.md"]) {
    assert.ok(readFileSync(new URL(`../${f}`, import.meta.url), "utf8").includes(REPORT_FOOTER), `${f} must show the current footer`);
  }
});

test("review time shows after Next Steps, in seconds or minutes and seconds", async () => {
  const { formatDuration, REPORT_FOOTER } = await import("../src/report/format.js");
  assert.equal(formatDuration(42_000), "42s");
  assert.equal(formatDuration(59_400), "59s");
  assert.equal(formatDuration(60_000), "1m 0s");
  assert.equal(formatDuration(85_000), "1m 25s");
  assert.equal(formatDuration(200), "<1s");
  const md = renderReviewReport({ findings: [base], nextSteps: ["Fix it"] }, { durationMs: 85_000 });
  const time = md.indexOf("⏱️ **Review time:** 1m 25s");
  assert.ok(md.indexOf("## 4. Next Steps") < time && time < md.indexOf(REPORT_FOOTER));
  assert.ok(!renderReviewReport({ findings: [base] }).includes("Review time"), "no line when the time is unknown");
});

test("review clock runs from the first tool call to the report and restarts after it", async () => {
  const { ReviewClock } = await import("../src/tools/register.js");
  let t = 0;
  const clock = new ReviewClock(() => t);
  assert.equal(clock.finish(), undefined);
  clock.touch(); t = 30_000; clock.touch(); t = 95_000;
  assert.equal(clock.finish(), 95_000);
  t = 100_000; clock.touch(); t = 100_000 + 20 * 60_000; clock.touch(); t += 5_000;
  assert.equal(clock.finish(), 5_000, "a long idle gap starts a new review");
});

test("finding titles come from the title field, else the first sentence of the issue", async () => {
  const { findingTitle } = await import("../src/report/format.js");
  assert.equal(findingTitle({ title: "SQL injection in token lookup", issue: "x" }), "SQL injection in token lookup");
  assert.equal(findingTitle({ issue: "No ACL resource on the controller. Anyone can open it." }), "No ACL resource on the controller");
  assert.ok(findingTitle({ issue: "word ".repeat(40) }).length <= 90);
  const md = renderReviewReport({ findings: [{ ...base, title: "Hidden dependency via ObjectManager" }] });
  assert.match(md, /### 1\. Hidden dependency via ObjectManager\n/);
});
