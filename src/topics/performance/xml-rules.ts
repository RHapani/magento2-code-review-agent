/**
 * Performance topic: di.xml and layout XML rules.
 */
import type { XmlTopicHook } from "../../analyzers/topic-hooks.js";
import { ruleMap } from "../../analyzers/types.js";
import { walk } from "../../analyzers/xml/parser.js";

ruleMap([
  {
    id: "DI.PLUGIN_HOT_METHOD",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Plugin on a very frequently called class",
    explanation: "Methods of these classes run hundreds or thousands of times per page; every plugin on them adds interceptor overhead to each call.",
    recommendation: "Prefer an observer, a preference on a narrower class, or a plugin on the specific caller; if the plugin stays, return early with a cheap check.",
    manual: true,
    kinds: ["xml"]
  },
  {
    id: "LAYOUT.ESI_TTL",
    category: "cache",
    severity: "low",
    confidence: "high",
    title: "Block with ttl (rendered as a separate ESI request under Varnish)",
    explanation: "Each block with a ttl becomes its own backend request per page view when Varnish handles ESI.",
    recommendation: "Use ttl only for blocks that really need a different lifetime than the page; load private data through customer-data sections instead.",
    manual: true,
    kinds: ["xml"]
  },
  {
    id: "LAYOUT.HEAD_SCRIPT",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Script added to the page head without defer/async",
    explanation: "A script in <head> without defer or async blocks rendering; in default.xml it is added to every page.",
    recommendation: "Add defer (or async) to the script, load it with RequireJS / x-magento-init only on the pages that need it, or move it to the page-specific handle.",
    manual: true,
    kinds: ["xml"]
  }
]);

const HOT_TYPES = new Set([
  "Magento\\Catalog\\Model\\Product",
  "Magento\\Framework\\Model\\AbstractModel",
  "Magento\\Framework\\DataObject",
  "Magento\\Framework\\Escaper",
  "Magento\\Framework\\UrlInterface",
  "Magento\\Framework\\Url",
  "Magento\\Framework\\View\\Element\\Template",
  "Magento\\Framework\\View\\Element\\AbstractBlock",
  "Magento\\Framework\\App\\Config\\ScopeConfigInterface",
  "Magento\\Framework\\App\\Config",
  "Magento\\Framework\\Pricing\\Render",
  "Magento\\Framework\\Pricing\\Render\\Amount",
  "Magento\\Catalog\\Pricing\\Render\\FinalPriceBox",
  "Magento\\Framework\\View\\TemplateEngine\\Php"
]);

export const diHotPluginHook: XmlTopicHook = {
  type: "di",
  run: ({ root, add }) => {
    for (const el of walk(root)) {
      if (el.name !== "type") continue;
      const name = (el.attrs.name ?? "").replace(/^\\/, "");
      if (!HOT_TYPES.has(name)) continue;
      for (const p of el.children) if (p.name === "plugin" && p.attrs.disabled !== "true") add("DI.PLUGIN_HOT_METHOD", p.line, { title: `Plugin ${p.attrs.name ?? ""} on ${name}` });
    }
  }
};

export const layoutPerfHook: XmlTopicHook = {
  type: "layout",
  run: ({ root, add, path }) => {
    const global = /(^|\/)default\.xml$/.test(path);
    for (const el of walk(root)) {
      if (el.name === "block" && el.attrs.ttl !== undefined) add("LAYOUT.ESI_TTL", el.line, { title: `Block ${el.attrs.name ?? ""} has ttl="${el.attrs.ttl}"` });
      if (el.name === "script" && el.parent?.name === "head" && el.attrs.src && el.attrs.defer === undefined && el.attrs.async === undefined) {
        add("LAYOUT.HEAD_SCRIPT", el.line, { title: `${el.attrs.src} in <head> without defer/async${global ? " (default.xml: every page)" : ""}` });
      }
    }
  }
};
