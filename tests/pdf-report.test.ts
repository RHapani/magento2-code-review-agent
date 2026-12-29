import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { REPORT_FOOTER, renderReviewReport, type ReviewReport } from "../src/report/format.js";
import { parseInline, pdfText, renderPdfReport } from "../src/report/pdf.js";
import { pdfFileName, savePdfReport } from "../src/report/save-pdf.js";

const report: ReviewReport = {
  title: "Vendor_Module Review Report",
  findings: [{ severity: "high", file: "app/code/Vendor/Module/Model/Foo.php", line: 3, issue: "Direct ObjectManager usage", impact: "Hidden dependencies", fix: "Use constructor DI" }],
  nextSteps: ["Inject the dependency"]
};

async function tempDir(t: { after(fn: () => Promise<void>): void }, magento: boolean) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-report-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  if (magento) {
    await fs.mkdir(path.join(dir, "bin"));
    await fs.writeFile(path.join(dir, "bin", "magento"), "");
  }
  return dir;
}

test("text is reduced to what the standard PDF fonts can print", () => {
  assert.equal(pdfText("Hyvä – “ok” → ≥ 5\n🚀 ő"), "Hyvä – “ok” -> >= 5 o");
  assert.equal(pdfText("हि"), "?");
  assert.deepEqual(parseInline("Use `a_b()` and **bold**").map(r => [r.style, r.text]), [["normal", "Use "], ["code", "a_b()"], ["normal", " and "], ["bold", "bold"]]);
  const footer = REPORT_FOOTER.split("\n").flatMap(l => parseInline(l));
  assert.equal(footer.find(r => r.link)?.link, "https://rohanhapani.com/");
});

test("renders empty, normal and very long reports", async () => {
  const pages = async (r: ReviewReport) => (await PDFDocument.load(await renderPdfReport(r))).getPageCount();
  assert.equal(await pages({ findings: [] }), 1);
  assert.equal(await pages(report), 1);
  const long = "Vendor\\Module\\".repeat(30) + " 🚀 हिन्दी text ".repeat(400);
  assert.ok((await pages({ ...report, findings: [{ ...report.findings[0], issue: long }], roadmap: [{ priority: "P0", item: long, benefit: "x" }] })) > 3);
});

test("saves to var/code-review, or to the home folder without a writable Magento root", async t => {
  const magento = await tempDir(t, true);
  const home = await tempDir(t, false);
  const saved = await savePdfReport(report, {}, magento, home);
  assert.ok("path" in saved);
  assert.equal(path.dirname(saved.path), path.join(magento, "var", "code-review"));
  assert.equal((await fs.readFile(saved.path)).subarray(0, 5).toString(), "%PDF-");

  const other = await savePdfReport(report, {}, home, home);
  assert.ok("path" in other && path.dirname(other.path) === path.join(home, "magento-code-reviews"));

  const blocked = await tempDir(t, true);
  await fs.writeFile(path.join(blocked, "var"), "not a folder");
  const fallback = await savePdfReport(report, {}, blocked, home);
  assert.ok("path" in fallback && fallback.path.startsWith(home));
  assert.ok("error" in (await savePdfReport(report, {}, blocked, path.join(blocked, "var"))), "a failure is reported, not thrown");
});

test("file names are safe and dated", () => {
  const at = new Date(2026, 11, 2, 9, 5, 7);
  assert.equal(pdfFileName("Vendor_Module Review Report", at), "Vendor_Module-Review-Report-2026-12-02-090507.pdf");
  assert.equal(pdfFileName("../../etc/passwd", at), "etc-passwd-2026-12-02-090507.pdf");
  assert.equal(pdfFileName("🚀", at), "Code-Review-Report-2026-12-02-090507.pdf");
});

test("the Markdown names the PDF before the footer", () => {
  const md = renderReviewReport(report, { durationMs: 1000, pdf: { path: "/p/var/code-review/a.pdf" } });
  assert.ok(md.indexOf("Review time") < md.indexOf("📄 **PDF report:** `/p/var/code-review/a.pdf`"));
  assert.ok(md.trimEnd().endsWith(REPORT_FOOTER));
  assert.match(renderReviewReport(report, { pdf: { error: "disk full" } }), /PDF report:\*\* not saved \(disk full\)/);
  assert.ok(!renderReviewReport(report).includes("PDF report"));
});

test("the bundled server saves the PDF without node_modules", async t => {
  const project = await tempDir(t, true);
  const server = path.join(project, "server.mjs");
  await fs.copyFile(new URL("../server/magento-review-mcp.mjs", import.meta.url), server);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], cwd: project, stderr: "ignore" }));
  t.after(() => client.close());
  const call = async (args: Record<string, unknown>) => {
    const r = (await client.callTool({ name: "format_review_report", arguments: args })) as { content: Array<{ text: string }> };
    return r.content[0].text;
  };
  const file = /PDF report:\*\* `([^`]+)`/.exec(await call({ ...report }))?.[1];
  assert.ok(file && file.includes(path.join("var", "code-review")), "the report names the PDF");
  assert.equal((await PDFDocument.load(await fs.readFile(file))).getPageCount(), 1);
  assert.ok(!(await call({ ...report, pdf: false })).includes("PDF report"));
  assert.equal((await fs.readdir(path.dirname(file))).length, 1);
});
