import { z } from "zod";

const status = z
  .enum(["implemented", "partial", "missing"])
  .optional()
  .describe("Implementation status, when the item is a feature: implemented, partial or missing");

export const findingSchema = z.object({
  severity: z.enum(["critical", "high", "medium", "low", "good"]),
  title: z.string().optional().describe("Short issue title (max ~10 words), e.g. 'SQL injection in customer token lookup'. Derived from issue when omitted"),
  file: z.string().min(1).describe("Path relative to the reviewed project root"),
  line: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  status,
  issue: z.string().min(1).describe("Issue / gap, one short sentence"),
  impact: z.string().min(1).describe("Impact, one short sentence"),
  fix: z.string().min(1).describe("Recommended fix, one short sentence")
});

const assessmentEntry = z.object({
  rating: z.enum(["good", "fair", "weak", "poor", "not-assessed"]),
  summary: z.string().describe("One-line justification")
});

const verdict = z.object({
  id: z.string().regex(/^[A-Z]{2,5}\d{2}$|^[A-Z]{2,6}(-[A-Z][A-Z0-9]{1,5})?-\d{3}$/).describe("Mandatory check id from the evidence, e.g. DB01 or PERF-DB-001"),
  status: z.enum(["pass", "issue", "not-applicable"]).describe("issue = at least one finding above covers it; not-applicable = the scope has no code of that kind"),
  note: z.string().optional()
});

export const reviewReportShape = {
  title: z.string().optional().describe("Report title, e.g. 'Vendor_Module Review Report'"),
  scope: z.string().optional().describe("What was reviewed"),
  findings: z.array(findingSchema).describe("Verified findings only"),
  assessment: z
    .object({
      architecture: assessmentEntry.optional(),
      security: assessmentEntry.optional(),
      codeQuality: assessmentEntry.optional(),
      testCoverage: assessmentEntry.optional(),
      documentation: assessmentEntry.optional(),
      productionReadiness: assessmentEntry.optional()
    })
    .optional(),
  roadmap: z
    .array(
      z.object({
        priority: z.enum(["P0", "P1", "P2", "P3"]),
        item: z.string().min(1),
        benefit: z.string().min(1),
        status
      })
    )
    .optional(),
  nextSteps: z.array(z.string().min(1)).optional().describe("Top actions in implementation order; only the first 5 are shown"),
  mandatoryChecks: z
    .array(verdict)
    .optional()
    .describe("REQUIRED after any review whose evidence lists mandatory checks (DB01–DB21 in every PHP/PHTML/XML review, or the focus topic's checks): one verdict for EVERY listed id. The report is refused while any id is missing."),
  databaseChecks: z.array(verdict).optional().describe("Older name for mandatoryChecks; prefer mandatoryChecks."),
  pdf: z.boolean().default(true).describe("Also save the full report as a PDF and print its path before the footer. Set false only when the user does not want a PDF.")
};
