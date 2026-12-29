/**
 * Reads `<?php return [...];` files (app/etc/config.php) without running PHP.
 * Only literals are accepted; anything else returns undefined, never a guess.
 */
export type PhpValue = string | number | boolean | null | PhpArray;
/** Keeps PHP's key order, which decides Magento's module load order. */
export type PhpArray = Map<string, PhpValue>;

const TOKEN = /\s+|\/\*[\s\S]*?\*\/|(?:\/\/|#(?!\[))[^\n]*|'(?:[^'\\]|\\[\s\S])*'|"(?:[^"\\$]|\\[\s\S])*"|=>|array(?=\s*\()|-?\d+(?:\.\d+)?|[A-Za-z_]\w*|[[\](),;]/gy;

export function parsePhpReturnArray(source: string): PhpArray | undefined {
  const start = /\breturn\b/.exec(source);
  if (!start) return undefined;
  const tokens: string[] = [];
  TOKEN.lastIndex = start.index + start[0].length;
  while (TOKEN.lastIndex < source.length) {
    const m = TOKEN.exec(source);
    if (!m) return undefined;
    if (m[0] === ";") break;
    if (!/^(\s|\/\*|\/\/|#)/.test(m[0])) tokens.push(m[0]);
  }
  let i = 0;
  const value = (): PhpValue => {
    const t = tokens[i++];
    if (t === undefined) throw new Error("unexpected end");
    if (t === "[" || t === "array") {
      const close = t === "[" ? "]" : ")";
      if (t === "array") i++;
      const out: PhpArray = new Map();
      let next = 0;
      while (tokens[i] !== close) {
        if (i >= tokens.length) throw new Error("unclosed array");
        let v = value();
        let key: string;
        if (tokens[i] === "=>") {
          i++;
          key = String(v);
          v = value();
          if (/^\d+$/.test(key)) next = Math.max(next, Number(key) + 1);
        } else key = String(next++);
        out.set(key, v);
        if (tokens[i] === ",") i++;
        else if (tokens[i] !== close) throw new Error("expected , or close");
      }
      i++;
      return out;
    }
    if (t[0] === "'") return t.slice(1, -1).replace(/\\(['\\])/g, "$1");
    if (t[0] === '"') return t.slice(1, -1).replace(/\\(["\\$])/g, "$1");
    if (/^-?\d/.test(t)) return Number(t);
    const word = t.toLowerCase();
    if (word === "true") return true;
    if (word === "false") return false;
    if (word === "null") return null;
    throw new Error(`unsupported expression ${t}`);
  };
  try {
    const v = value();
    return v instanceof Map && i === tokens.length ? v : undefined;
  } catch {
    return undefined;
  }
}
