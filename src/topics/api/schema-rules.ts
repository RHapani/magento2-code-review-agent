/**
 * API topic: GraphQL schema and di.xml rules.
 */
import { lineOf } from "../../analyzers/source.js";
import type { GqlTopicHook, XmlTopicHook } from "../../analyzers/topic-hooks.js";
import { makeFinding, ruleMap } from "../../analyzers/types.js";
import { walk } from "../../analyzers/xml/parser.js";

const R = ruleMap([
  {
    id: "GQL.SCHEMA.SENSITIVE_FIELD",
    category: "security",
    severity: "medium",
    confidence: "low",
    title: "Output type exposes an internal or sensitive field",
    explanation: "Output fields are readable by every client allowed to run the query; secrets, hashes, tokens, card data or internal row IDs should not be part of a public contract.",
    recommendation: "Remove the field, or expose a public identifier instead and check that only the owner can read it.",
    manual: true,
    kinds: ["graphqls"]
  },
  {
    id: "GQL.QUERY_LIMITS_RAISED",
    category: "security",
    severity: "medium",
    confidence: "high",
    title: "GraphQL query depth/complexity limit raised above the default",
    explanation: "Adobe Commerce limits GraphQL queryDepth and queryComplexity (QueryComplexityLimiter arguments in Magento/GraphQl/etc/di.xml). Raising them in a custom module allows deeply nested, expensive queries that load far more data than a client needs.",
    recommendation: "Keep the defaults, or raise only as far as a documented client query needs; fix the query shape instead.",
    kinds: ["xml"]
  }
]);

const SENSITIVE = /^(password|password_hash|passwordHash|secret\w*|api_?key|apiKey|cc_number|card_number|cvv|cvc|row_id)$/i;

export const gqlSchemaHook: GqlTopicHook = ({ code, starts, at }) => {
  const out = [];
  for (const b of code.matchAll(/(?:extend\s+)?(type|interface)\s+(\w+)[^{]*\{([^}]*)\}/g)) {
    const bodyStart = (b.index ?? 0) + b[0].indexOf("{") + 1;
    for (const f of b[3].matchAll(/^\s*(\w+)\s*(\([^)]*\))?\s*:/gm)) {
      if (!SENSITIVE.test(f[1])) continue;
      const line = lineOf(starts, bodyStart + (f.index ?? 0) + f[0].indexOf(f[1]));
      out.push(makeFinding(R["GQL.SCHEMA.SENSITIVE_FIELD"], line, at(line), { title: `${b[2]}.${f[1]} is exposed in an output type` }));
    }
  }
  return out;
};

/** Values Magento ships in app/code/Magento/GraphQl/etc/di.xml (2.4-develop). */
const LIMITS: Record<string, number> = { queryDepth: 20, queryComplexity: 1000 };

export const diQueryLimitsHook: XmlTopicHook = {
  type: "di",
  run: ({ root, add, path }) => {
    if (/(^|\/)(app\/code\/Magento|vendor\/magento)\//.test(path)) return;
    for (const el of walk(root)) {
      if (el.name !== "argument" || !(el.attrs.name in LIMITS)) continue;
      const v = Number(el.text.trim());
      if (Number.isFinite(v) && v > LIMITS[el.attrs.name]) add("GQL.QUERY_LIMITS_RAISED", el.line, { title: `${el.attrs.name} raised to ${v} (Magento ships ${LIMITS[el.attrs.name]})` });
    }
  }
};
