import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isMagentoRoot } from "../core/config.js";
import type { RenderOptions, ReviewReport } from "./format.js";

/** e.g. Vendor_Checkout-Review-Report-2026-12-22-194820.pdf (local time). */
export function pdfFileName(title: string | undefined, at: Date): string {
  const slug = (title ?? "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 80).replace(/^-+|-+$/g, "") || "Code-Review-Report";
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  return `${slug}-${day}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.pdf`;
}

/**
 * Saves the report as a PDF and returns its absolute path.
 * A Magento project gets it in var/code-review, which Magento's own .gitignore leaves out of Git.
 * Without a Magento root, or when var/ is not writable, it goes to ~/magento-code-reviews.
 * Never throws: a PDF problem must not cost the user the review itself.
 */
export async function savePdfReport(
  report: ReviewReport,
  options: RenderOptions,
  projectRoot: string,
  home: string = os.homedir()
): Promise<{ path: string } | { error: string }> {
  try {
    const at = new Date();
    // Loaded on first use, so the PDF library does not slow the server start.
    const { renderPdfReport } = await import("./pdf.js");
    const bytes = await renderPdfReport(report, options, at);
    const folders = [path.join(home, "magento-code-reviews")];
    if (isMagentoRoot(projectRoot)) folders.unshift(path.join(projectRoot, "var", "code-review"));
    let problem: unknown;
    for (const folder of folders) {
      try {
        await fs.mkdir(folder, { recursive: true });
        const file = path.join(folder, pdfFileName(report.title, at));
        await fs.writeFile(file, bytes);
        return { path: file };
      } catch (error) {
        problem = error;
      }
    }
    throw problem;
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
