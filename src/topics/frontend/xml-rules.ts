/**
 * Frontend topic: layout XML rules (FE-LAYOUT).
 */
import type { XmlTopicHook } from "../../analyzers/topic-hooks.js";
import { ruleMap } from "../../analyzers/types.js";
import { walk } from "../../analyzers/xml/parser.js";

ruleMap([
  {
    id: "LAYOUT.OVERRIDE_BASE",
    category: "layout",
    severity: "medium",
    confidence: "high",
    title: "Layout file overrides a whole base or parent theme layout",
    explanation: "Files under layout/override/base or layout/override/theme replace the original handle file completely, so later changes to it (core upgrades, other modules) are lost.",
    recommendation: "Extend the handle with a same-named file in your module/theme and use referenceBlock/referenceContainer, remove=\"true\" or move.",
    manual: true,
    kinds: ["xml"]
  },
  {
    id: "LAYOUT.NAME_NOT_NAMESPACED",
    category: "layout",
    severity: "low",
    confidence: "medium",
    title: "Block or container name not namespaced",
    explanation: "Short names such as \"banner\" collide with other modules' blocks; the later declaration wins or references hit the wrong block.",
    recommendation: "Name blocks and containers vendor.module.something.",
    manual: true,
    kinds: ["xml"]
  },
  {
    id: "LAYOUT.DUPLICATE_NAME",
    category: "layout",
    severity: "medium",
    confidence: "high",
    title: "Same block/container name declared twice in one layout file",
    explanation: "Names must be unique in the page layout; a duplicate makes references and positioning unpredictable.",
    recommendation: "Give each block and container its own name.",
    kinds: ["xml"]
  },
  {
    id: "LAYOUT.DEFAULT_HANDLE_PAGE_BLOCK",
    category: "layout",
    severity: "low",
    confidence: "low",
    title: "Page-specific block added in default.xml",
    explanation: "default.xml applies to every page; product, category, cart or account blocks there render (and load data) everywhere.",
    recommendation: "Move the block to the page's handle (catalog_product_view, catalog_category_view, checkout_cart_index, customer_account …).",
    manual: true,
    kinds: ["xml"]
  },
  {
    id: "LAYOUT.MANY_MOVES",
    category: "layout",
    severity: "low",
    confidence: "medium",
    title: "Many <move> instructions in one layout file",
    explanation: "Moving many blocks makes the page structure hard to follow and fragile against parent changes.",
    recommendation: "Declare blocks in the right container with before/after, and move only what you cannot declare there.",
    manual: true,
    kinds: ["xml"]
  },
  {
    id: "LAYOUT.TEMPLATE_NO_MODULE",
    category: "layout",
    severity: "low",
    confidence: "high",
    title: "Template path without Vendor_Module:: prefix",
    explanation: "Without the module prefix the template is resolved relative to the block class's module, which breaks when the block class comes from another module.",
    recommendation: "Write template=\"Vendor_Module::path/file.phtml\".",
    kinds: ["xml"]
  }
]);

const PAGE_SPECIFIC = /product|category|catalog\.|cart|checkout|customer\.account|wishlist|compare|review\.form/i;

export const layoutFrontendHook: XmlTopicHook = {
  type: "layout",
  run: ({ root, add, path }) => {
    const custom = !/(^|\/)(vendor\/magento|app\/code\/Magento)\//.test(path);
    if (/\/layout\/override\/(base|theme)\//.test(path)) add("LAYOUT.OVERRIDE_BASE", root.line);
    const isDefault = /(^|\/)default\.xml$/.test(path);
    const names = new Map<string, number>();
    let moves = 0;
    let moveLine = 0;
    for (const el of walk(root)) {
      if (el.name === "move") {
        moves++;
        if (!moveLine) moveLine = el.line;
      }
      if (el.name !== "block" && el.name !== "container") continue;
      const name = el.attrs.name;
      if (name) {
        if (names.has(name)) add("LAYOUT.DUPLICATE_NAME", el.line, { title: `${name} also declared on line ${names.get(name)}` });
        else names.set(name, el.line);
        if (custom && !/[._-]/.test(name)) add("LAYOUT.NAME_NOT_NAMESPACED", el.line, { title: `${el.name} name "${name}" is not namespaced` });
      }
      const tpl = el.attrs.template;
      if (el.name === "block" && tpl && !tpl.includes("::") && !/\{\{|\$/.test(tpl)) add("LAYOUT.TEMPLATE_NO_MODULE", el.line, { title: `template="${tpl}" has no Vendor_Module:: prefix` });
      if (isDefault && custom && el.name === "block" && PAGE_SPECIFIC.test(`${name ?? ""} ${tpl ?? ""}`)) add("LAYOUT.DEFAULT_HANDLE_PAGE_BLOCK", el.line, { title: `${name ?? tpl} added to every page (default.xml)` });
    }
    if (moves > 5) add("LAYOUT.MANY_MOVES", moveLine, { title: `${moves} <move> instructions in one file` });
  }
};
