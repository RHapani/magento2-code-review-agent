/**
 * PDF version of the review report: the same content and order as renderReviewReport.
 *
 * Uses the standard PDF fonts, so nothing but this code has to ship with the bundled server.
 * Those fonts only hold Western European characters: emoji become coloured labels or small
 * drawings, and other characters are replaced by the closest text (see pdfText).
 */
import { PDFDocument, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import {
  ASSESSMENT_METRICS,
  PRIORITY_LABEL,
  RATING_LABEL,
  REPORT_FOOTER,
  SEVERITY_LABEL,
  STATUS_LABEL,
  closingLines,
  dedupeFindings,
  findingTitle,
  formatLocation,
  oneLine,
  severityCounts,
  sortFindings,
  sortRoadmap,
  topNextSteps,
  type Priority,
  type Rating,
  type RenderOptions,
  type ReportFinding,
  type ReviewReport,
  type Severity
} from "./format.js";

const PAGE = { width: 595.28, height: 841.89 }; // A4
const MARGIN = 48;
const BOTTOM = 56;
const WIDTH = PAGE.width - 2 * MARGIN;

const hex = (value: string): RGB => {
  const n = Number.parseInt(value, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const INK = hex("1f2933");
const MUTED = hex("5f6b7a");
const LINE = hex("d5dbe3");
const SHADE = hex("f3f5f8");
const LINK = hex("1d5fbf");
const WHITE = rgb(1, 1, 1);

const RED = hex("c62828");
const ORANGE = hex("c2540a");
const AMBER = hex("8f6a00");
const BLUE = hex("1d5fbf");
const GREEN = hex("2e7d32");

const SEVERITY_COLOR: Record<Severity, RGB> = { critical: RED, high: ORANGE, medium: AMBER, low: BLUE, good: GREEN };
const RATING_COLOR: Record<Rating, RGB> = { good: GREEN, fair: AMBER, weak: ORANGE, poor: RED, "not-assessed": MUTED };
const PRIORITY_COLOR: Record<Priority, RGB> = { P0: RED, P1: ORANGE, P2: AMBER, P3: BLUE };

/** Printable characters of the standard fonts (Windows-1252) beyond Latin-1. */
const EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
const REPLACEMENTS: Record<string, string> = {
  "→": "->", "←": "<-", "↔": "<->", "⇒": "=>", "≥": ">=", "≤": "<=", "≠": "!=", "≈": "~", "−": "-", "‐": "-", "‑": "-",
  "✓": "[ok]", "✔": "[ok]", "✅": "[ok]", "✗": "[x]", "✘": "[x]", "❌": "[x]", "₹": "Rs "
};

/** Text the standard fonts can print: emoji dropped, symbols and accents simplified, anything else "?". */
export function pdfText(value: string): string {
  let out = "";
  for (const char of value.normalize("NFC").replace(/\s+/gu, " ")) {
    const code = char.codePointAt(0)!;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || EXTRA.has(char)) out += char;
    else if (REPLACEMENTS[char]) out += REPLACEMENTS[char];
    else if (/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Cc}\p{Cf}\p{M}\u20e3]/u.test(char)) continue;
    else {
      const plain = char.normalize("NFKD").replace(/\p{Mn}/gu, "");
      out += /^[\x20-\x7e]+$/.test(plain) ? plain : "?";
    }
  }
  // A dropped emoji leaves the spaces around it.
  return out.replace(/ {2,}/g, " ");
}

type Style = "normal" | "bold" | "italic" | "code";
interface Run {
  text: string;
  style: Style;
  color?: RGB;
  link?: string;
}

/** Splits report text into runs: `code`, **bold** and [links](url) as in the Markdown report. */
export function parseInline(text: string, style: Style = "normal"): Run[] {
  const runs: Run[] = [];
  let last = 0;
  for (const m of text.matchAll(/`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index), style });
    if (m[1] !== undefined) runs.push({ text: m[1], style: "code" });
    else if (m[2] !== undefined) runs.push(...parseInline(m[2], "bold"));
    else runs.push({ text: m[3], style, color: LINK, link: m[4] });
    last = m.index + m[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last), style });
  return runs.map(r => ({ ...r, text: pdfText(r.text) })).filter(r => r.text.length > 0);
}

type Line = Array<Run & { width: number }>;

class Writer {
  page!: PDFPage;
  /** Top of the free space on the current page. */
  y = 0;

  constructor(private doc: PDFDocument, private fonts: Record<Style, PDFFont>) {
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.y = PAGE.height - MARGIN;
  }

  /** Starts a new page when fewer than `height` points are left. */
  need(height: number) {
    if (this.y - height < BOTTOM && this.y < PAGE.height - MARGIN) this.newPage();
  }

  measure(text: string, style: Style, size: number): number {
    return this.fonts[style].widthOfTextAtSize(text, style === "code" ? size * 0.92 : size);
  }

  /** Breaks a word that is wider than the line, after a path separator when there is one. */
  private split(word: string, style: Style, size: number, width: number): string[] {
    const parts: string[] = [];
    let rest = word;
    while (rest.length > 1 && this.measure(rest, style, size) > width) {
      let n = 1;
      while (n < rest.length && this.measure(rest.slice(0, n + 1), style, size) <= width) n++;
      const separator = Math.max(...["/", "\\", "_", "-", ".", ",", ":"].map(c => rest.lastIndexOf(c, n - 1))) + 1;
      const cut = separator > n / 2 ? separator : n;
      parts.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    return [...parts, rest];
  }

  wrap(runs: Run[], size: number, width: number): Line[] {
    const lines: Line[] = [[]];
    let used = 0;
    const add = (run: Run, text: string, w: number) => {
      const line = lines[lines.length - 1];
      const prev = line[line.length - 1];
      if (prev && prev.style === run.style && prev.link === run.link && prev.color === run.color) {
        prev.text += text;
        prev.width += w;
      } else line.push({ ...run, text, width: w });
      used += w;
    };
    // Pieces without a space between them (`code`, then a comma) belong to one word and stay together.
    const words: Array<Array<{ run: Run; text: string }>> = [];
    let open = false;
    for (const run of runs) {
      for (const piece of run.text.split(/( )/)) {
        if (piece === "") continue;
        if (piece === " ") {
          words.push([{ run, text: " " }]);
          open = false;
        } else if (open) words[words.length - 1].push({ run, text: piece });
        else {
          words.push([{ run, text: piece }]);
          open = true;
        }
      }
    }
    for (const word of words) {
      const total = word.reduce((sum, p) => sum + this.measure(p.text, p.run.style, size), 0);
      if (word[0].text === " ") {
        if (used > 0 && used + total <= width) add(word[0].run, " ", total);
        continue;
      }
      if (used > 0 && used + total > width) {
        lines.push([]);
        used = 0;
      }
      for (const { run, text } of word) {
        for (const part of total > width ? this.split(text, run.style, size, width) : [text]) {
          const w = this.measure(part, run.style, size);
          if (used > 0 && used + w > width) {
            lines.push([]);
            used = 0;
          }
          add(run, part, w);
        }
      }
    }
    return lines;
  }

  drawLine(line: Line, x: number, baseline: number, size: number, color: RGB = INK) {
    for (const run of line) {
      this.page.drawText(run.text, { x, y: baseline, size: run.style === "code" ? size * 0.92 : size, font: this.fonts[run.style], color: run.color ?? color });
      if (run.link) this.link(run.link, x, baseline - 2, run.width, size + 2);
      x += run.width;
    }
  }

  private link(url: string, x: number, y: number, width: number, height: number) {
    const annotation = this.doc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [x, y, x + width, y + height],
      Border: [0, 0, 0],
      A: { Type: "Action", S: "URI", URI: PDFString.of(url) }
    });
    this.page.node.addAnnot(this.doc.context.register(annotation));
  }

  /** Writes wrapped text, continuing on the next page when needed. */
  paragraph(runs: Run[], o: { size?: number; x?: number; width?: number; color?: RGB; after?: number } = {}) {
    const { size = 10, x = MARGIN, width = WIDTH - (x - MARGIN), color = INK, after = 6 } = o;
    const height = size * 1.42;
    for (const line of this.wrap(runs, size, width)) {
      this.need(height);
      this.drawLine(line, x, this.y - size, size, color);
      this.y -= height;
    }
    this.y -= after;
  }

  /** `keep`: space the first item of the section needs, so the heading never ends a page alone. */
  heading(text: string, keep: number) {
    this.y -= 8;
    this.need(30 + keep);
    this.paragraph([{ text: pdfText(text), style: "bold" }], { size: 14, after: 2 });
    this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: MARGIN + WIDTH, y: this.y }, thickness: 0.8, color: LINE });
    this.y -= 12;
  }

  /** Coloured label with white text; returns its width. */
  badge(text: string, color: RGB, x: number, baseline: number, size = 8.5): number {
    const width = this.measure(text, "bold", size) + 10;
    this.page.drawRectangle({ x, y: baseline - 3.5, width, height: size + 6, color });
    this.page.drawText(text, { x: x + 5, y: baseline, size, font: this.fonts.bold, color: WHITE });
    return width;
  }

  /** Coloured dots with labels on one line, for the legend and the totals. */
  dots(prefix: string, items: Array<{ text: string; color: RGB }>) {
    const size = 9.5;
    this.need(size * 1.5);
    const baseline = this.y - size;
    let x = MARGIN;
    this.page.drawText(prefix, { x, y: baseline, size, font: this.fonts.bold, color: INK });
    x += this.measure(prefix, "bold", size) + 8;
    for (const item of items) {
      this.page.drawCircle({ x: x + 3.5, y: baseline + 3.3, size: 3.5, color: item.color });
      this.page.drawText(item.text, { x: x + 11, y: baseline, size, font: this.fonts.normal, color: INK });
      x += 11 + this.measure(item.text, "normal", size) + 14;
    }
    this.y -= size * 1.42 + 8;
  }

  /** Table whose header repeats on every page. A cell holds text or a coloured label. */
  table(header: string[], widths: number[], rows: Array<Array<{ badge?: { text: string; color: RGB }; runs?: Run[] }>>) {
    const size = 9.5;
    const step = size * 1.42;
    const pad = 6;
    const drawHeader = () => {
      const height = step + 2 * pad - 2;
      this.page.drawRectangle({ x: MARGIN, y: this.y - height, width: WIDTH, height, color: SHADE });
      let x = MARGIN;
      header.forEach((h, i) => {
        this.page.drawText(h, { x: x + pad, y: this.y - pad - size + 1, size, font: this.fonts.bold, color: INK });
        x += widths[i];
      });
      this.y -= height;
    };
    const cells = rows.map(row =>
      row.map((c, i) => ({ badge: c.badge, lines: c.runs?.length ? this.wrap(c.runs, size, widths[i] - 2 * pad) : [] }))
    );
    drawHeader();
    for (const row of cells) {
      const count = Math.max(1, ...row.map(c => c.lines.length));
      const height = count * step + 2 * pad;
      const tall = height > PAGE.height - MARGIN - BOTTOM - 40;
      if (!tall && this.y - height < BOTTOM) {
        this.newPage();
        drawHeader();
      }
      let top = this.y;
      // Only a row taller than a whole page is split, line by line.
      row.forEach((c, i) => {
        if (c.badge) this.badge(c.badge.text, c.badge.color, MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0) + pad, top - pad - size + 0.5);
      });
      let first = 0;
      for (let n = 0; n < count; n++) {
        let lineTop = top - pad - (n - first) * step;
        if (tall && lineTop - step < BOTTOM) {
          this.newPage();
          drawHeader();
          top = this.y;
          first = n;
          lineTop = top - pad;
        }
        let x = MARGIN;
        row.forEach((c, i) => {
          if (c.lines[n]) this.drawLine(c.lines[n], x + pad, lineTop - size, size);
          x += widths[i];
        });
      }
      this.y = tall ? top - (count - first) * step - 2 * pad : top - height;
      this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: MARGIN + WIDTH, y: this.y }, thickness: 0.6, color: LINE });
    }
    this.y -= 10;
  }
}

/** Emoji label ("🔴 Critical") as plain text. */
const plain = (label: string) => pdfText(label).trim();

function findingFields(f: ReportFinding): Array<[string, Run[]]> {
  const issue = f.status ? `**${STATUS_LABEL[f.status]}:** ${oneLine(f.issue)}` : oneLine(f.issue);
  return [
    ["File", parseInline(formatLocation(f))],
    ["Issue / Gap", parseInline(issue)],
    ["Impact", parseInline(oneLine(f.impact))],
    ["Recommended Fix", parseInline(oneLine(f.fix))]
  ];
}

const FIELD_LABEL_WIDTH = 104;

function writeFinding(w: Writer, f: ReportFinding, index: number) {
  const title: Run[] = parseInline(`${index}. ${findingTitle(f)}`, "bold");
  const fields = findingFields(f);
  const lines = (runs: Run[], size: number, width: number) => w.wrap(runs, size, width).length * size * 1.42;
  const height =
    lines(title, 11.5, WIDTH) + 24 + fields.reduce((sum, [, runs]) => sum + lines(runs, 10, WIDTH - FIELD_LABEL_WIDTH) + 3, 0);
  // Keep a finding on one page when it fits; a very long one starts here and flows on.
  w.need(Math.min(height, 260));

  w.paragraph(title, { size: 11.5, after: 4 });
  const baseline = w.y - 10;
  w.drawLine([{ text: "Severity", style: "bold", width: 0 }], MARGIN, baseline, 10, MUTED);
  w.badge(plain(SEVERITY_LABEL[f.severity]), SEVERITY_COLOR[f.severity], MARGIN + FIELD_LABEL_WIDTH, baseline);
  w.y -= 19;
  for (const [label, runs] of fields) {
    w.need(14.2);
    w.drawLine([{ text: label, style: "bold", width: 0 }], MARGIN, w.y - 10, 10, MUTED);
    w.paragraph(runs, { x: MARGIN + FIELD_LABEL_WIDTH, after: 3 });
  }
  w.y -= 11;
}

const SHIELD = "M8 0 L15 2.6 V8 C15 12 12 14.8 8 16 C4 14.8 1 12 1 8 V2.6 Z";
const TICK = "M4.6 8 L7.2 10.6 L11.6 5.4";
const CART = "M0 1 H2.6 L4.6 9 H12 L13.8 3.4 H3.3";
const SPARKLE = "M5 0 C5.6 3.4 6.6 4.4 10 5 C6.6 5.6 5.6 6.6 5 10 C4.4 6.6 3.4 5.6 0 5 C3.4 4.4 4.4 3.4 5 0 Z";

/** REPORT_FOOTER, with its shield, cart and sparkles drawn because the fonts have no emoji. */
function writeFooter(w: Writer) {
  const [thanks, tagline] = REPORT_FOOTER.split("\n").slice(2).map(l => l.trim());
  w.need(58);
  w.y -= 6;
  w.page.drawLine({ start: { x: MARGIN, y: w.y }, end: { x: MARGIN + WIDTH, y: w.y }, thickness: 0.8, color: LINE });
  w.y -= 14;
  w.page.drawSvgPath(SHIELD, { x: MARGIN, y: w.y + 1, scale: 0.85, color: BLUE });
  w.page.drawSvgPath(TICK, { x: MARGIN, y: w.y + 1, scale: 0.85, borderColor: WHITE, borderWidth: 1.6 });
  const trimmed = parseInline(thanks);
  if (trimmed[0]) trimmed[0] = { ...trimmed[0], text: trimmed[0].text.trimStart() };
  w.paragraph(trimmed.filter(r => r.text), { x: MARGIN + 20, after: 2 });

  const text = plain(tagline).replace(/^_|_$/g, "");
  const top = w.y;
  w.paragraph([{ text, style: "italic" }], { x: MARGIN + 20, color: MUTED, after: 0 });
  const x = MARGIN + 20 + w.measure(text, "italic", 10) + 8;
  w.page.drawSvgPath(CART, { x, y: top - 1, scale: 0.75, borderColor: MUTED, borderWidth: 1.2 });
  for (const wheel of [5.6, 10.8]) w.page.drawCircle({ x: x + wheel * 0.75, y: top - 1 - 11.6 * 0.75, size: 1, color: MUTED });
  w.page.drawSvgPath(SPARKLE, { x: x + 15, y: top - 1, scale: 0.9, color: hex("e0a100") });
}

export async function renderPdfReport(report: ReviewReport, options: RenderOptions = {}, at: Date = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [normal, bold, italic, code] = await Promise.all(
    [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.Courier].map(f => doc.embedFont(f))
  );
  const w = new Writer(doc, { normal, bold, italic, code });
  const title = pdfText(report.title?.trim() || "Code Review Report").trim() || "Code Review Report";
  doc.setTitle(title, { showInWindowTitleBar: true });
  doc.setCreator("Magento 2 Code Review Agent MCP");
  doc.setLanguage("en");
  doc.setCreationDate(at);
  doc.setModificationDate(at);

  w.paragraph([{ text: title, style: "bold" }], { size: 20, after: 4 });
  if (report.scope) w.paragraph([{ text: "Scope: ", style: "bold" }, ...parseInline(oneLine(report.scope))]);
  w.dots("Legend:", (Object.keys(SEVERITY_LABEL) as Severity[]).map(s => ({ text: plain(SEVERITY_LABEL[s]), color: SEVERITY_COLOR[s] })));

  const findings = sortFindings(dedupeFindings(report.findings));
  w.heading("1. Review Findings", 110);
  findings.forEach((f, i) => writeFinding(w, f, i + 1));
  if (findings.length) {
    w.dots("Totals:", severityCounts(findings).map(([s, n]) => ({ text: `${plain(SEVERITY_LABEL[s])}: ${n}`, color: SEVERITY_COLOR[s] })));
  } else w.paragraph([{ text: "No verified findings.", style: "italic" }]);

  w.heading("2. Overall Assessment", 60);
  w.table(
    ["Metric", "Rating", "Result"],
    [130, 88, WIDTH - 218],
    ASSESSMENT_METRICS.map(([key, label]) => {
      const entry = report.assessment?.[key];
      const rating = entry?.rating ?? "not-assessed";
      return [
        { runs: [{ text: label, style: "bold" }] },
        { badge: { text: plain(RATING_LABEL[rating]), color: RATING_COLOR[rating] } },
        { runs: entry ? parseInline(oneLine(entry.summary)) : [] }
      ];
    })
  );

  const roadmap = sortRoadmap(report.roadmap);
  w.heading("3. Roadmap Recommendations", 60);
  if (roadmap.length) {
    w.table(
      ["Priority", "Feature / Improvement", "Expected Benefit"],
      [58, (WIDTH - 58) / 2, (WIDTH - 58) / 2],
      roadmap.map(r => [
        { badge: { text: plain(PRIORITY_LABEL[r.priority]), color: PRIORITY_COLOR[r.priority] } },
        { runs: [...parseInline(oneLine(r.item)), ...(r.status ? [{ text: ` (${STATUS_LABEL[r.status]})`, style: "italic" as const }] : [])] },
        { runs: parseInline(oneLine(r.benefit)) }
      ])
    );
  } else w.paragraph([{ text: "No roadmap recommendations.", style: "italic" }]);

  const steps = topNextSteps(report.nextSteps);
  w.heading("4. Next Steps", 20);
  steps.forEach((s, i) => {
    w.need(14.2);
    w.drawLine([{ text: `${i + 1}.`, style: "bold", width: 0 }], MARGIN, w.y - 10, 10);
    w.paragraph(parseInline(s), { x: MARGIN + 18, after: 3 });
  });
  if (!steps.length) w.paragraph([{ text: "No next steps.", style: "italic" }]);

  w.y -= 8;
  for (const line of closingLines(report, options)) {
    const runs = parseInline(line);
    // The line starts with an emoji, which leaves only a space behind.
    if (runs[0] && !runs[0].text.trim()) runs.shift();
    w.paragraph(runs, { size: 9.5, after: 3 });
  }
  writeFooter(w);

  const pages = doc.getPages();
  const date = at.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const name = title.length > 70 ? `${title.slice(0, 69)}…` : title;
  pages.forEach((page, i) => {
    const number = `Page ${i + 1} of ${pages.length}`;
    page.drawText(`${name} · ${date}`, { x: MARGIN, y: 30, size: 8, font: normal, color: MUTED });
    page.drawText(number, { x: PAGE.width - MARGIN - normal.widthOfTextAtSize(number, 8), y: 30, size: 8, font: normal, color: MUTED });
  });
  return doc.save();
}
