/**
 * Security topic: config.xml (CSP and security defaults), csp_whitelist.xml,
 * UI component and webapi.xml rules.
 */
import type { XmlTopicHook } from "../../analyzers/topic-hooks.js";
import { ruleMap } from "../../analyzers/types.js";
import { walk, type XmlElement } from "../../analyzers/xml/parser.js";

ruleMap([
  {
    id: "CSP.UNSAFE_POLICY",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "Module weakens the Content Security Policy",
    explanation: "Turning on inline/eval in a CSP policy, switching a page to report-only, or whitelisting 'unsafe-inline'/'unsafe-eval' or a whole scheme removes CSP's protection against injected scripts (PCI DSS 4.0 script controls on payment pages).",
    recommendation: "Leave Magento's CSP settings alone; whitelist specific hosts and render inline scripts with SecureHtmlRenderer so they get a nonce.",
    kinds: ["xml"]
  },
  {
    id: "CONFIG.SECURITY_WEAKENED",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "config.xml default weakens admin security, 2FA, CAPTCHA or HTTPS",
    explanation: "Defaults in a module's config.xml apply to every store that installs it, without the merchant choosing them.",
    recommendation: "Remove the default; leave security settings to the merchant and document recommended values.",
    manual: true,
    kinds: ["xml"]
  },
  {
    id: "UI.GRID_HTML_CELL",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Listing column renders raw HTML (ui/grid/cells/html)",
    explanation: "The html cell template prints the value without escaping; customer-written data in that column is stored XSS against admins.",
    recommendation: "Use the default text cell, or escape the value in the column's prepareDataSource() before it is rendered as HTML.",
    manual: true,
    kinds: ["xml"]
  },
  {
    id: "WEBAPI.GENERIC_RESOURCE",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "Web API route protected only by Magento_Backend::admin",
    explanation: "Magento_Backend::admin is granted to every admin role and integration with any access, so the route is open to all of them.",
    recommendation: "Define a specific ACL resource in acl.xml for the route.",
    kinds: ["xml"]
  }
]);

const isCore = (path: string) => /(^|\/)(app\/code|vendor)\/magento\//i.test(path) || /(^|\/)Magento\/[A-Z]\w+\/etc\//.test(path);
const text = (el: XmlElement) => el.text.trim();
const pathOf = (el: XmlElement): string[] => {
  const out: string[] = [];
  for (let e: XmlElement | undefined = el; e; e = e.parent) out.unshift(e.name);
  return out;
};

export const cspConfigHook: XmlTopicHook = {
  type: "config",
  run: ({ root, add, path }) => {
    if (isCore(path)) return;
    for (const el of walk(root)) {
      if (el.children.length) continue;
      const p = pathOf(el);
      const v = text(el);
      const i = p.indexOf("default");
      if (i < 0) continue;
      const rel = p.slice(i + 1).join("/");
      if (/^csp\/policies\/.+\/(inline|eval)$/.test(rel) && v === "1") add("CSP.UNSAFE_POLICY", el.line, { title: `CSP policy allows ${el.name} (${rel})` });
      else if (/^csp\/mode\/.+\/report_only$/.test(rel) && v === "1") add("CSP.UNSAFE_POLICY", el.line, { title: `CSP switched to report-only (${rel})` });
      else if (/^twofactorauth\//.test(rel) || /^admin\/security\//.test(rel) || (/^(admin|customer)\/captcha\/enable$/.test(rel) && v === "0") || (/^web\/secure\/use_in_(frontend|adminhtml)$/.test(rel) && v === "0")) {
        add("CONFIG.SECURITY_WEAKENED", el.line, { title: `Module sets security default ${rel} = ${v || "(empty)"}` });
      }
    }
  }
};

export const cspWhitelistHook: XmlTopicHook = {
  type: "csp_whitelist",
  run: ({ root, add }) => {
    for (const el of walk(root)) {
      if (el.name !== "value") continue;
      const v = text(el);
      if (/unsafe-(inline|eval|hashes)|^(https?|data|blob|ws|wss):?$/i.test(v)) add("CSP.UNSAFE_POLICY", el.line, { title: `csp_whitelist.xml allows ${v}` });
    }
  }
};

export const uiHtmlCellHook: XmlTopicHook = {
  type: "ui_component",
  run: ({ root, add }) => {
    for (const el of walk(root)) {
      const isTmpl = el.name === "bodyTmpl" || (el.name === "item" && el.attrs.name === "bodyTmpl");
      if (isTmpl && /ui\/grid\/cells\/html$/.test(text(el))) add("UI.GRID_HTML_CELL", el.line);
    }
  }
};

export const webapiResourceHook: XmlTopicHook = {
  type: "webapi",
  run: ({ root, add }) => {
    for (const el of walk(root)) if (el.name === "resource" && el.attrs.ref === "Magento_Backend::admin") add("WEBAPI.GENERIC_RESOURCE", el.line);
  }
};
