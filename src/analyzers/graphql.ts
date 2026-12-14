/**
 * GraphQL schema (etc/schema.graphqls) review: resolvers, caching, docs,
 * pagination and mutation input shape. Resolver class existence is checked
 * cross-file by the project analyzer.
 */
import { lineIndex, lineOf, mask } from "./source.js";
import { makeFinding, ruleMap, type FileContext, type ReviewFinding } from "./types.js";
import { GQL_TOPIC_HOOKS } from "../topics/analyzers.js";

const R = ruleMap([
  {
    id: "GQL.SCHEMA.MISSING_RESOLVER",
    category: "api",
    severity: "high",
    confidence: "high",
    title: "Query/Mutation field without @resolver",
    explanation: "Root fields without a resolver return null or fail at runtime.",
    recommendation: "Add @resolver(class: \"Vendor\\\\Module\\\\Model\\\\Resolver\\\\X\").",
    kinds: ["graphqls"]
  },
  {
    id: "GQL.SCHEMA.CACHE",
    category: "cache",
    severity: "low",
    confidence: "medium",
    title: "Query field without @cache directive",
    explanation: "Without cache identities, responses can't be cached/invalidated precisely by Varnish/Fastly (or must be marked cacheable: false for private data).",
    recommendation: "Add @cache(cacheIdentity: \"...\\\\Identity\") for public data or @cache(cacheable: false) for customer-specific data.",
    manual: true,
    kinds: ["graphqls"]
  },
  {
    id: "GQL.SCHEMA.MUTATION_CACHE",
    category: "cache",
    severity: "medium",
    confidence: "high",
    title: "Mutation declares @cache",
    explanation: "Mutations are never cached; a cache directive signals a design error.",
    recommendation: "Remove @cache from mutations.",
    kinds: ["graphqls"]
  },
  {
    id: "GQL.SCHEMA.DOC",
    category: "documentation",
    severity: "low",
    confidence: "high",
    title: "Schema field/type without @doc description",
    explanation: "Undocumented schema fields make the API hard to consume and review.",
    recommendation: "Add @doc(description: \"...\") to every type and root field.",
    kinds: ["graphqls"]
  },
  {
    id: "GQL.SCHEMA.PAGINATION",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "List query without pageSize/currentPage arguments",
    explanation: "Unpaginated list queries can return huge payloads and load whole tables.",
    recommendation: "Add pageSize/currentPage (and page_info in the output type) with sane limits.",
    manual: true,
    kinds: ["graphqls"]
  },
  {
    id: "GQL.SCHEMA.MUTATION_INPUT",
    category: "api",
    severity: "low",
    confidence: "medium",
    title: "Mutation with many scalar arguments instead of an input type",
    explanation: "Input objects are easier to evolve without breaking clients.",
    recommendation: "Wrap arguments in a dedicated `input XInput { ... }` type.",
    kinds: ["graphqls"]
  }
]);

export interface GraphQlResolverRef {
  className: string;
  line: number;
}

export function graphqlResolvers(source: string): GraphQlResolverRef[] {
  const starts = lineIndex(source);
  const out: GraphQlResolverRef[] = [];
  const re = /@resolver\s*\(\s*class\s*:\s*"([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) out.push({ className: m[1].replace(/\\\\/g, "\\").replace(/^\\/, ""), line: lineOf(starts, m.index) });
  return out;
}

export function analyzeGraphql(source: string, ctx: FileContext): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const { code } = mask(source.replace(/#/g, "//"), "js");
  const starts = lineIndex(source);
  const lines = source.split(/\r?\n/);
  const at = (l: number) => lines[l - 1] ?? "";

  const blockRe = /(extend\s+)?type\s+(Query|Mutation)\s*(@[^{]*)?\{/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(code))) {
    const root = bm[2];
    const open = bm.index + bm[0].length - 1;
    let depth = 0;
    let close = open;
    for (let i = open; i < code.length; i++) {
      if (code[i] === "{") depth++;
      else if (code[i] === "}") {
        depth--;
        if (depth === 0) {
          close = i;
          break;
        }
      }
    }
    const body = code.slice(open + 1, close);
    // Split fields at top level: name(args): Type directives
    const fieldRe = /(\w+)\s*(\(([^)]*)\))?\s*:\s*(\[?[\w!]+\]?!?)([^\n]*(?:\n\s*@[^\n]*)*)/g;
    let fm: RegExpExecArray | null;
    while ((fm = fieldRe.exec(body))) {
      const [, name, , args = "", type, rest] = fm;
      const line = lineOf(starts, open + 1 + fm.index);
      const directives = rest ?? "";
      if (!/@resolver\s*\(/.test(directives)) out.push(makeFinding(R["GQL.SCHEMA.MISSING_RESOLVER"], line, at(line), { title: `${root}.${name} has no @resolver` }));
      if (!/@doc\s*\(/.test(directives)) out.push(makeFinding(R["GQL.SCHEMA.DOC"], line, at(line), { title: `${root}.${name} has no @doc description` }));
      if (root === "Query" && !/@cache\s*\(/.test(directives)) out.push(makeFinding(R["GQL.SCHEMA.CACHE"], line, at(line), { title: `Query.${name} has no @cache directive` }));
      if (root === "Mutation" && /@cache\s*\(/.test(directives)) out.push(makeFinding(R["GQL.SCHEMA.MUTATION_CACHE"], line, at(line)));
      if (root === "Query" && (type.startsWith("[") || /s$|List$|Collection$|Items?$/.test(type.replace(/[!\]]/g, ""))) && !/pageSize|currentPage|first|limit/.test(args)) {
        out.push(makeFinding(R["GQL.SCHEMA.PAGINATION"], line, at(line), { title: `Query.${name} returns a list without pagination arguments` }));
      }
      if (root === "Mutation") {
        const scalars = args.split(",").filter(a => /:\s*(String|Int|Float|Boolean|ID)/.test(a));
        if (scalars.length > 3) out.push(makeFinding(R["GQL.SCHEMA.MUTATION_INPUT"], line, at(line)));
      }
    }
  }
  for (const hook of GQL_TOPIC_HOOKS) out.push(...hook({ source, code, starts, at, ctx }));
  return out;
}
