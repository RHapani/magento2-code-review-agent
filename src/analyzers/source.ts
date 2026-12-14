/**
 * Small, dependency-free source helpers: comment/string masking that keeps
 * offsets and line numbers intact, brace matching, and function/loop ranges.
 */

export type Lang = "php" | "phtml" | "js" | "css" | "less";

export interface Masked {
  /** Source with comments blanked (strings kept). */
  code: string;
  /** Source with comments and string contents blanked (quotes kept). */
  bare: string;
}

function blank(ch: string): string {
  return ch === "\n" || ch === "\r" ? ch : " ";
}

/** Blank comments (and, in `bare`, string contents) while preserving every offset. */
export function mask(source: string, lang: Lang): Masked {
  const n = source.length;
  const code: string[] = new Array(n);
  const bare: string[] = new Array(n);
  const isPhp = lang === "php" || lang === "phtml";
  let state: "html" | "code" = lang === "phtml" ? "html" : "code";
  if (lang === "php" && !/^\s*<\?/.test(source) && source.includes("<?")) state = "html";
  let i = 0;

  const put = (idx: number, c: string, b: string) => {
    code[idx] = c;
    bare[idx] = b;
  };

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    if (state === "html") {
      if (isPhp && ch === "<" && next === "?") {
        put(i, ch, ch);
        put(i + 1, next, next);
        i += 2;
        state = "code";
        continue;
      }
      put(i, ch, ch);
      i++;
      continue;
    }

    // code state
    if (isPhp && ch === "?" && next === ">") {
      put(i, ch, ch);
      put(i + 1, next, next);
      i += 2;
      state = "html";
      continue;
    }

    // line comments
    const lineComment =
      (ch === "/" && next === "/" && !(lang === "less" && /[:]$/.test(source.slice(Math.max(0, i - 1), i))) && lang !== "css") ||
      (isPhp && ch === "#" && next !== "[");
    if (lineComment) {
      while (i < n && source[i] !== "\n") {
        if (isPhp && source[i] === "?" && source[i + 1] === ">") break;
        put(i, blank(source[i]), blank(source[i]));
        i++;
      }
      continue;
    }

    // block comments
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      for (; i < stop; i++) put(i, blank(source[i]), blank(source[i]));
      continue;
    }

    // PHP heredoc / nowdoc
    if (isPhp && ch === "<" && source.startsWith("<<<", i)) {
      const m = /^<<<[ \t]*(['"]?)([A-Za-z_]\w*)\1\r?\n/.exec(source.slice(i, i + 200));
      if (m) {
        const id = m[2];
        const endRe = new RegExp(`\\n[ \\t]*${id}\\b`, "g");
        endRe.lastIndex = i + m[0].length - 1;
        const em = endRe.exec(source);
        const stop = em ? em.index + em[0].length : n;
        const headerEnd = i + m[0].length;
        for (; i < headerEnd; i++) put(i, source[i], source[i]);
        const bodyEnd = em ? em.index + 1 : n;
        for (; i < bodyEnd; i++) put(i, source[i], blank(source[i]));
        for (; i < stop; i++) put(i, source[i], source[i]);
        continue;
      }
    }

    // strings
    if (ch === "'" || ch === '"' || ch === "`") {
      if (ch === "`" && lang !== "js" && !isPhp) {
        put(i, ch, ch);
        i++;
        continue;
      }
      const quote = ch;
      put(i, ch, ch);
      i++;
      while (i < n) {
        const c = source[i];
        if (c === "\\") {
          put(i, c, " ");
          if (i + 1 < n) put(i + 1, source[i + 1], blank(source[i + 1]));
          i += 2;
          continue;
        }
        if (c === quote) {
          put(i, c, c);
          i++;
          break;
        }
        put(i, c, blank(c));
        i++;
      }
      continue;
    }

    // JS regex literal (heuristic)
    if (lang === "js" && ch === "/" && next !== "/" && next !== "*") {
      let j = i - 1;
      while (j >= 0 && /\s/.test(source[j])) j--;
      const prev = j >= 0 ? source[j] : "";
      const prevWord = /(?:return|typeof|case|in|of|delete|void|throw|new)$/.test(source.slice(Math.max(0, j - 7), j + 1));
      if (prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev) || prevWord) {
        let k = i + 1;
        let inClass = false;
        let ok = false;
        while (k < n && source[k] !== "\n") {
          const c = source[k];
          if (c === "\\") {
            k += 2;
            continue;
          }
          if (c === "[") inClass = true;
          else if (c === "]") inClass = false;
          else if (c === "/" && !inClass) {
            ok = true;
            break;
          }
          k++;
        }
        if (ok) {
          put(i, ch, ch);
          for (let x = i + 1; x < k; x++) put(x, source[x], blank(source[x]));
          put(k, source[k], source[k]);
          i = k + 1;
          continue;
        }
      }
    }

    put(i, ch, ch);
    i++;
  }
  return { code: code.join(""), bare: bare.join("") };
}

/** Offsets of the start of each line (0-based index → offset). */
export function lineIndex(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") starts.push(i + 1);
  return starts;
}

/** 1-based line number of an offset. */
export function lineOf(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** Index of the bracket matching the opener at `open` in masked source, or -1. */
export function matchBracket(bare: string, open: number): number {
  const o = bare[open];
  const c = o === "{" ? "}" : o === "(" ? ")" : o === "[" ? "]" : "";
  if (!c) return -1;
  let depth = 0;
  for (let i = open; i < bare.length; i++) {
    if (bare[i] === o) depth++;
    else if (bare[i] === c) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export interface Block {
  name: string;
  /** Offset of the keyword. */
  start: number;
  /** Offset of the opening brace and the matching closing brace. */
  open: number;
  close: number;
  startLine: number;
  endLine: number;
  /** Text before the keyword on the same line (modifiers). */
  prefix: string;
  /** Parameter list text. */
  params: string;
}

/** Function / method bodies (PHP or JS `function name(...) {}`); abstract and interface methods are skipped. */
export function functionBlocks(bare: string, starts = lineIndex(bare)): Block[] {
  const out: Block[] = [];
  const re = /\bfunction\s+&?\s*(\w+)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bare))) {
    const parenOpen = m.index + m[0].length - 1;
    const parenClose = matchBracket(bare, parenOpen);
    if (parenClose < 0) continue;
    let k = parenClose + 1;
    while (k < bare.length && bare[k] !== "{" && bare[k] !== ";") k++;
    if (bare[k] !== "{") continue;
    const close = matchBracket(bare, k);
    if (close < 0) continue;
    const lineStart = starts[lineOf(starts, m.index) - 1];
    out.push({
      name: m[1],
      start: m.index,
      open: k,
      close,
      startLine: lineOf(starts, m.index),
      endLine: lineOf(starts, close),
      prefix: bare.slice(lineStart, m.index),
      params: bare.slice(parenOpen + 1, parenClose)
    });
  }
  return out;
}

/** Ranges (offsets) of loop bodies: foreach / for / while / do, plus PHP array_map/array_walk/... and JS array iteration callbacks. */
export function loopRanges(bare: string, lang: Lang): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const re = /\b(foreach|for|while)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bare))) {
    const parenOpen = m.index + m[0].length - 1;
    const parenClose = matchBracket(bare, parenOpen);
    if (parenClose < 0) continue;
    let k = parenClose + 1;
    while (k < bare.length && /\s/.test(bare[k])) k++;
    if (bare[k] === "{") {
      const close = matchBracket(bare, k);
      if (close > 0) out.push([k, close]);
    } else if (bare[k] === ":" && (lang === "php" || lang === "phtml")) {
      const endRe = /\bend(foreach|for|while)\b/g;
      endRe.lastIndex = k;
      const em = endRe.exec(bare);
      if (em) out.push([k, em.index]);
    }
  }
  const doRe = /\bdo\s*\{/g;
  while ((m = doRe.exec(bare))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(bare, open);
    if (close > 0) out.push([open, close]);
  }
  if (lang === "php" || lang === "phtml") {
    // Callbacks run once per element: array_map(fn ($id) => $repo->getById($id), $ids) is a loop too.
    const iter = /\b(array_map|array_walk|array_walk_recursive|array_filter|array_reduce|usort|uasort|uksort)\s*\(|->(walk|each)\s*\(/g;
    while ((m = iter.exec(bare))) {
      const parenOpen = m.index + m[0].length - 1;
      const parenClose = matchBracket(bare, parenOpen);
      if (parenClose > 0 && /\b(function|fn)\s*\(|\[\s*\$this\s*,/.test(bare.slice(parenOpen, parenClose))) out.push([parenOpen, parenClose]);
    }
  }
  if (lang === "js") {
    const iter = /\.(forEach|map|each|filter|reduce|some|every)\s*\(/g;
    while ((m = iter.exec(bare))) {
      const parenOpen = m.index + m[0].length - 1;
      const parenClose = matchBracket(bare, parenOpen);
      if (parenClose > 0) out.push([parenOpen, parenClose]);
    }
  }
  return out;
}

export function inRanges(offset: number, ranges: Array<[number, number]>): boolean {
  return ranges.some(([a, b]) => offset > a && offset < b);
}

/** Maximum brace nesting depth inside [open, close] relative to the opener. */
export function maxDepth(bare: string, open: number, close: number): number {
  let depth = 0;
  let max = 0;
  for (let i = open; i <= close; i++) {
    if (bare[i] === "{") {
      depth++;
      if (depth > max) max = depth;
    } else if (bare[i] === "}") depth--;
  }
  return max - 1;
}

/** Iterate regex matches over a string, yielding (match, 1-based line). */
export function* matches(text: string, re: RegExp, starts: number[]): Generator<[RegExpExecArray, number]> {
  const flags = re.flags.includes("g") ? re.flags : re.flags + "g";
  const g = new RegExp(re.source, flags);
  let m: RegExpExecArray | null;
  while ((m = g.exec(text))) {
    yield [m, lineOf(starts, m.index)];
    if (m[0].length === 0) g.lastIndex++;
  }
}

/** The original source line (trimmed) at a 1-based line number. */
export function lineText(lines: string[], line: number): string {
  return (lines[line - 1] ?? "").trim();
}
