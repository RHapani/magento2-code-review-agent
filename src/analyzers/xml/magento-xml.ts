/**
 * Parser-based review of Magento XML configuration. Each file is identified by
 * name/location, checked for well-formedness, root element and schema URN, then
 * type-specific rules run. "Facts" (class references, plugins, routes, ACL ids,
 * tables, ...) are returned for cross-file checks in the project analyzer.
 */
import path from "node:path";
import { RULE_REGISTRY, makeFinding, ruleMap, type FileContext, type ReviewFinding } from "../types.js";
import { XML_TOPIC_HOOKS } from "../../topics/analyzers.js";
import { childrenNamed, parseXml, walk, type XmlElement } from "./parser.js";

export type XmlType =
  | "di"
  | "events"
  | "routes"
  | "webapi"
  | "acl"
  | "module"
  | "config"
  | "system"
  | "crontab"
  | "cron_groups"
  | "communication"
  | "queue"
  | "queue_consumer"
  | "queue_publisher"
  | "queue_topology"
  | "db_schema"
  | "extension_attributes"
  | "fieldset"
  | "indexer"
  | "mview"
  | "catalog_attributes"
  | "widget"
  | "email_templates"
  | "menu"
  | "csp_whitelist"
  | "sections"
  | "view"
  | "theme"
  | "layout"
  | "page_layout"
  | "ui_component"
  | "other";

interface TypeSpec {
  roots: string[];
  urn?: string;
}

export const XML_TYPES: Record<Exclude<XmlType, "other">, TypeSpec> = {
  di: { roots: ["config"], urn: "urn:magento:framework:ObjectManager/etc/config.xsd" },
  events: { roots: ["config"], urn: "urn:magento:framework:Event/etc/events.xsd" },
  routes: { roots: ["config"], urn: "urn:magento:framework:App/etc/routes.xsd" },
  webapi: { roots: ["routes"], urn: "urn:magento:module:Magento_Webapi:etc/webapi.xsd" },
  acl: { roots: ["config"], urn: "urn:magento:framework:Acl/etc/acl.xsd" },
  module: { roots: ["config"], urn: "urn:magento:framework:Module/etc/module.xsd" },
  config: { roots: ["config"], urn: "urn:magento:module:Magento_Store:etc/config.xsd" },
  system: { roots: ["config"], urn: "urn:magento:module:Magento_Config:etc/system_file.xsd" },
  crontab: { roots: ["config"], urn: "urn:magento:module:Magento_Cron:etc/crontab.xsd" },
  cron_groups: { roots: ["config"], urn: "urn:magento:module:Magento_Cron:etc/cron_groups.xsd" },
  communication: { roots: ["config"], urn: "urn:magento:framework:Communication/etc/communication.xsd" },
  queue: { roots: ["config"], urn: "urn:magento:framework-message-queue:etc/queue.xsd" },
  queue_consumer: { roots: ["config"], urn: "urn:magento:framework-message-queue:etc/consumer.xsd" },
  queue_publisher: { roots: ["config"], urn: "urn:magento:framework-message-queue:etc/publisher.xsd" },
  queue_topology: { roots: ["config"], urn: "urn:magento:framework-message-queue:etc/topology.xsd" },
  db_schema: { roots: ["schema"], urn: "urn:magento:framework:Setup/Declaration/Schema/etc/schema.xsd" },
  extension_attributes: { roots: ["config"], urn: "urn:magento:framework:Api/etc/extension_attributes.xsd" },
  fieldset: { roots: ["config"], urn: "urn:magento:framework:DataObject/etc/fieldset.xsd" },
  indexer: { roots: ["config"], urn: "urn:magento:framework:Indexer/etc/indexer.xsd" },
  mview: { roots: ["config"], urn: "urn:magento:framework:Mview/etc/mview.xsd" },
  catalog_attributes: { roots: ["config"], urn: "urn:magento:module:Magento_Catalog:etc/catalog_attributes.xsd" },
  widget: { roots: ["widgets"], urn: "urn:magento:module:Magento_Widget:etc/widget.xsd" },
  email_templates: { roots: ["config"], urn: "urn:magento:module:Magento_Email:etc/email_templates.xsd" },
  menu: { roots: ["config"], urn: "urn:magento:module:Magento_Backend:etc/menu.xsd" },
  csp_whitelist: { roots: ["csp_whitelist"], urn: "urn:magento:module:Magento_Csp:etc/csp_whitelist.xsd" },
  sections: { roots: ["config"], urn: "urn:magento:module:Magento_Customer:etc/sections.xsd" },
  view: { roots: ["view"], urn: "urn:magento:framework:Config/etc/view.xsd" },
  theme: { roots: ["theme"], urn: "urn:magento:framework:Config/etc/theme.xsd" },
  layout: { roots: ["page", "layout"] },
  page_layout: { roots: ["layout", "page_layouts"] },
  ui_component: { roots: ["form", "listing", "columns", "fieldset", "modal", "insertForm", "insertListing", "dataSource", "component"], urn: "urn:magento:module:Magento_Ui:etc/ui_configuration.xsd" }
};

export function xmlTypeOf(relPath: string): XmlType {
  const p = relPath.replace(/\\/g, "/");
  const base = path.posix.basename(p, ".xml");
  if (/\/ui_component\//.test(p)) return "ui_component";
  if (/\/page_layout\//.test(p)) return "page_layout";
  if (/\/layout\/(override\/)?/.test(p) && !/\/etc\//.test(p)) return "layout";
  if (base === "theme" && !/\/etc\//.test(p)) return "theme";
  if (base === "view" && /\/etc\/view\.xml$/.test(p)) return "view";
  if (base === "system" && /\/etc\/adminhtml\//.test(p)) return "system";
  if (base === "menu" && /\/etc\/adminhtml\//.test(p)) return "menu";
  if (base in XML_TYPES && /(^|\/)etc\//.test(p)) return base as XmlType;
  return "other";
}

/** Area from etc/<area>/x.xml (global when directly in etc/). */
export function xmlArea(relPath: string): string {
  const m = /(?:^|\/)etc\/([a-z_]+)\/[^/]+\.xml$/.exec(relPath);
  return m ? m[1] : "global";
}

export interface ClassRef {
  className: string;
  method?: string;
  line: number;
  context: string;
  /** Interface/abstract allowed (e.g. preference "for"). */
  allowInterface?: boolean;
}

export interface XmlFacts {
  type: XmlType;
  area: string;
  classRefs: ClassRef[];
  preferences: Array<{ for: string; type: string; line: number }>;
  plugins: Array<{ target: string; name: string; type?: string; disabled: boolean; sortOrder?: number; line: number }>;
  virtualTypes: string[];
  observers: Array<{ event: string; name: string; instance?: string; disabled: boolean; line: number }>;
  routes: Array<{ router: string; id: string; frontName: string; modules: string[]; line: number }>;
  webapiRoutes: Array<{ url: string; method: string; service?: string; serviceMethod?: string; resources: string[]; line: number }>;
  aclIds: Array<{ id: string; line: number }>;
  aclRefs: Array<{ id: string; line: number }>;
  moduleName?: string;
  sequence: string[];
  tables: Array<{ name: string; line: number; columns: string[]; indexes: string[]; constraints: string[] }>;
  templates: Array<{ template: string; line: number }>;
  jsComponents: Array<{ component: string; line: number }>;
  topics: { declared: Array<{ name: string; line: number }>; used: Array<{ name: string; line: number }> };
  themeParent?: string;
}

const XML_KIND: Array<"xml"> = ["xml"];

const R = ruleMap([
  { id: "XML.MALFORMED", category: "xml", severity: "high", confidence: "high", title: "Malformed XML", explanation: "Magento fails to merge configuration (or the whole store fails) when an XML file is not well-formed.", recommendation: "Fix the XML syntax; validate with xmllint against the Magento XSD.", kinds: XML_KIND },
  { id: "XML.ROOT", category: "xml", severity: "high", confidence: "high", title: "Unexpected root element for this Magento XML type", explanation: "The file will fail XSD validation and be ignored or break config merging.", recommendation: "Use the root element required by the file's XSD.", kinds: XML_KIND },
  { id: "XML.SCHEMA_LOCATION", category: "xml", severity: "medium", confidence: "high", title: "Missing or incorrect xsi:noNamespaceSchemaLocation", explanation: "Without the right URN, IDE/CI validation is skipped and wrong structures slip through.", recommendation: "Declare xmlns:xsi and the Magento URN for this file type.", kinds: XML_KIND },
  { id: "XML.DECLARATION", category: "xml", severity: "low", confidence: "high", title: "Missing XML declaration", explanation: "Magento coding standard expects <?xml version=\"1.0\"?> at the top.", recommendation: "Add <?xml version=\"1.0\"?> as the first line.", kinds: XML_KIND },
  { id: "XML.DUPLICATE_DEFINITION", category: "xml", severity: "high", confidence: "high", title: "Duplicate definition in the same XML file", explanation: "Later nodes silently override earlier ones during merge, hiding mistakes.", recommendation: "Keep a single definition per name/id.", kinds: XML_KIND },
  { id: "DI.PREFERENCE_CORE", category: "di", severity: "medium", confidence: "medium", title: "Preference overrides a core Magento class/interface", explanation: "Preferences replace the class globally and conflict with other extensions; upgrades may break the override.", recommendation: "Prefer a plugin or a virtual type/argument replacement unless a full rewrite is unavoidable.", manual: true, kinds: XML_KIND },
  { id: "DI.PLUGIN_INVALID", category: "plugins", severity: "high", confidence: "high", title: "Plugin declaration without name or type", explanation: "Magento ignores or fails on plugins without a name/type.", recommendation: "Give every plugin a unique name and a type (class).", kinds: XML_KIND },
  { id: "DI.PLUGIN_ON_GENERATED", category: "plugins", severity: "high", confidence: "high", title: "Plugin declared on a generated Factory/Proxy/Interceptor", explanation: "Plugins on generated classes are never applied.", recommendation: "Declare the plugin on the real class or its interface.", kinds: XML_KIND },
  { id: "DI.PLUGIN_SORT_ORDER", category: "plugins", severity: "low", confidence: "medium", title: "Several plugins on the same type without sortOrder", explanation: "Execution order becomes undefined and differs between environments.", recommendation: "Set explicit sortOrder values on each plugin.", kinds: XML_KIND },
  { id: "DI.PLUGIN_DISABLED", category: "plugins", severity: "low", confidence: "high", title: "Plugin disabled via disabled=\"true\"", explanation: "Disabling another module's plugin changes its behaviour; make sure the replacement covers it.", recommendation: "Document why the plugin is disabled and cover the behaviour with tests.", manual: true, kinds: XML_KIND },
  { id: "DI.ARGUMENT_TYPE", category: "di", severity: "high", confidence: "high", title: "DI argument without a valid xsi:type or value", explanation: "Invalid arguments throw during compilation or inject wrong values.", recommendation: "Use a valid xsi:type (string, boolean, number, null, object, array, const, init_parameter, options) with a value.", kinds: XML_KIND },
  { id: "DI.VIRTUALTYPE_INVALID", category: "di", severity: "high", confidence: "high", title: "virtualType without name or type", explanation: "Virtual types need a base type to be instantiated.", recommendation: "Add name and type attributes.", kinds: XML_KIND },
  { id: "DI.NON_SHARED", category: "di", severity: "low", confidence: "high", title: "shared=\"false\" (new instance on every injection)", explanation: "Non-shared objects add memory/CPU cost and break stateful expectations if overused.", recommendation: "Confirm the class must not be a singleton.", manual: true, kinds: XML_KIND },
  { id: "DI.GLOBAL_SCOPE", category: "di", severity: "low", confidence: "medium", title: "Area-specific class configured in global etc/di.xml", explanation: "Global DI loads in every area (cron, API, admin, storefront).", recommendation: "Move frontend/adminhtml-only configuration to etc/frontend or etc/adminhtml.", manual: true, kinds: XML_KIND },
  { id: "EVT.OBSERVER_INVALID", category: "events", severity: "high", confidence: "high", title: "Observer without name or instance", explanation: "Observers need a unique name and an instance class to run.", recommendation: "Add name and instance attributes.", kinds: XML_KIND },
  { id: "EVT.EVENT_NAME", category: "events", severity: "medium", confidence: "high", title: "Invalid event name", explanation: "Event names must be lower-case with underscores; anything else never matches a dispatch.", recommendation: "Use the exact dispatched event name (lowercase, a-z0-9_).", kinds: XML_KIND },
  { id: "EVT.FREQUENT_EVENT", category: "performance", severity: "low", confidence: "medium", title: "Observer on a high-frequency event", explanation: "These events fire many times per request; any work there multiplies.", recommendation: "Keep the observer trivial, or use a more specific event/plugin.", manual: true, kinds: XML_KIND },
  { id: "EVT.GLOBAL_SCOPE", category: "events", severity: "low", confidence: "medium", title: "Area-specific event observed in global etc/events.xml", explanation: "Global observers load in every area and may run where not intended.", recommendation: "Move to etc/frontend/events.xml or etc/adminhtml/events.xml.", manual: true, kinds: XML_KIND },
  { id: "ROUTE.INVALID", category: "routing", severity: "high", confidence: "high", title: "Invalid route configuration", explanation: "Routes need a valid router id, route id, frontName and module.", recommendation: "Use router id standard/admin, set id and frontName (a-z0-9_) and <module name=\"Vendor_Module\"/>.", kinds: XML_KIND },
  { id: "WEBAPI.ANONYMOUS", category: "security", severity: "high", confidence: "medium", title: "Web API route open to anonymous users", explanation: "Anyone can call the endpoint without authentication.", recommendation: "Use self (customer) or an ACL resource unless public access is intended and the service validates input/ownership.", manual: true, kinds: XML_KIND },
  { id: "WEBAPI.MINE_WITHOUT_FORCE", category: "security", severity: "high", confidence: "medium", title: "/mine route without forced %customer_id% parameter", explanation: "Without forcing customerId from the token, customers can pass another customer's ID (IDOR).", recommendation: "Add <data><parameter name=\"customerId\" force=\"true\">%customer_id%</parameter></data>.", kinds: XML_KIND },
  { id: "WEBAPI.INVALID", category: "api", severity: "high", confidence: "high", title: "Invalid Web API route definition", explanation: "Routes need url, a valid HTTP method, a service class/method and resources.", recommendation: "Fix the route definition.", kinds: XML_KIND },
  { id: "ACL.ID_FORMAT", category: "security", severity: "medium", confidence: "high", title: "ACL resource id not in Vendor_Module::resource format", explanation: "Non-standard ids are hard to trace and may collide.", recommendation: "Use Vendor_Module::resource_name.", kinds: XML_KIND },
  { id: "ACL.MISSING_TITLE", category: "security", severity: "low", confidence: "high", title: "ACL resource without title", explanation: "Admins cannot identify the permission in the role editor.", recommendation: "Add a translatable title attribute.", kinds: XML_KIND },
  { id: "MODULE.NAME_FORMAT", category: "module", severity: "high", confidence: "high", title: "Invalid module name in module.xml", explanation: "Module names must be Vendor_Module.", recommendation: "Use <module name=\"Vendor_Module\"/>.", kinds: XML_KIND },
  { id: "CONFIG.DEFAULT_SECRET", category: "security", severity: "high", confidence: "medium", title: "Secret-looking default value in config.xml", explanation: "Default credentials in config.xml are shipped to every installation and stored unencrypted.", recommendation: "Leave secrets empty in config.xml; use an obscure field with the Encrypted backend model.", manual: true, kinds: XML_KIND },
  { id: "SYSTEM.SECTION_ACL", category: "security", severity: "medium", confidence: "high", title: "system.xml section without <resource>", explanation: "Without an ACL resource, any admin role can see/change the configuration section.", recommendation: "Add <resource>Vendor_Module::config</resource> defined in acl.xml.", kinds: XML_KIND },
  { id: "SYSTEM.OBSCURE_NOT_ENCRYPTED", category: "security", severity: "high", confidence: "high", title: "Password/obscure field without Encrypted backend model", explanation: "The secret is stored in plain text in core_config_data.", recommendation: "Add <backend_model>Magento\\Config\\Model\\Config\\Backend\\Encrypted</backend_model>.", kinds: XML_KIND },
  { id: "CRON.INVALID", category: "cron", severity: "high", confidence: "high", title: "Invalid cron job definition", explanation: "Jobs need name, instance, method and a valid schedule or config_path.", recommendation: "Fix the job definition (5-field cron expression).", kinds: XML_KIND },
  { id: "CRON.EVERY_MINUTE", category: "cron", severity: "low", confidence: "high", title: "Cron job scheduled every minute", explanation: "Every-minute jobs can overlap and load the database continuously.", recommendation: "Use a lower frequency or a queue consumer; make the job idempotent and locked.", manual: true, kinds: XML_KIND },
  { id: "QUEUE.CONSUMER_INVALID", category: "queue", severity: "high", confidence: "high", title: "Queue consumer without name/queue/handler", explanation: "The consumer cannot start or process messages.", recommendation: "Declare name, queue and handler (Class::method) or consumerInstance.", kinds: XML_KIND },
  { id: "QUEUE.MAX_MESSAGES", category: "queue", severity: "low", confidence: "medium", title: "Consumer without maxMessages", explanation: "Long-running consumers leak memory and keep stale code after deploys.", recommendation: "Set maxMessages (and configure consumers_wait_for_messages / cron runner).", kinds: XML_KIND },
  { id: "LAYOUT.CACHEABLE_FALSE", category: "cache", severity: "high", confidence: "high", title: "cacheable=\"false\" disables full-page cache for the whole page", explanation: "One non-cacheable block makes every page using this handle uncacheable (Varnish/Fastly/FPC).", recommendation: "Remove cacheable=\"false\"; load private data via customer-data sections/AJAX.", kinds: XML_KIND },
  { id: "LAYOUT.ACTION_METHOD", category: "layout", severity: "low", confidence: "high", title: "Deprecated <action method> in layout", explanation: "Layout actions call block methods directly and are deprecated.", recommendation: "Use <arguments> on the block instead.", kinds: XML_KIND },
  { id: "LAYOUT.REMOTE_ASSET", category: "performance", severity: "medium", confidence: "high", title: "Remote CSS/JS added in layout head", explanation: "Third-party assets in head are render-blocking and need CSP whitelisting.", recommendation: "Self-host or load asynchronously; add CSP whitelist entries.", manual: true, kinds: XML_KIND },
  { id: "LAYOUT.BLOCK_NO_NAME", category: "layout", severity: "low", confidence: "high", title: "Block without name", explanation: "Anonymous blocks cannot be referenced, moved or removed by other modules/themes.", recommendation: "Give the block a unique, namespaced name.", kinds: XML_KIND },
  { id: "UI.ACL_MISSING", category: "security", severity: "low", confidence: "medium", title: "Admin UI component without aclResource", explanation: "Data providers/buttons may be reachable by roles that should not see them.", recommendation: "Declare <aclResource> in the component settings (and enforce ACL in controllers).", manual: true, kinds: XML_KIND },
  { id: "MENU.NO_RESOURCE", category: "security", severity: "high", confidence: "high", title: "Admin menu item without ACL resource", explanation: "The menu item is shown to every admin role.", recommendation: "Add resource=\"Vendor_Module::menu\" defined in acl.xml.", kinds: XML_KIND },
  { id: "CSP.WILDCARD", category: "security", severity: "medium", confidence: "high", title: "Wildcard host in csp_whitelist.xml", explanation: "Wildcards allow scripts from any subdomain/host, defeating CSP.", recommendation: "Whitelist specific hosts.", kinds: XML_KIND },
  { id: "SECTIONS.INVALIDATE_ALL", category: "performance", severity: "medium", confidence: "medium", title: "sections.xml invalidates all customer-data sections", explanation: "Reloading every section on an action triggers heavy customer/section/load requests.", recommendation: "List only the sections the action changes.", manual: true, kinds: XML_KIND },
  { id: "VIEW.IMAGE_DIMENSIONS", category: "performance", severity: "low", confidence: "high", title: "view.xml image without width/height", explanation: "Undefined dimensions cause layout shift and oversized images.", recommendation: "Define width and height for each image id.", kinds: XML_KIND },
  { id: "INDEXER.MVIEW", category: "indexing", severity: "medium", confidence: "medium", title: "Custom indexer without a matching mview subscription", explanation: "Update-by-schedule mode won't track changes, leaving the index stale.", recommendation: "Declare the view_id in mview.xml with table subscriptions.", manual: true, kinds: XML_KIND }
]);

const FREQUENT_EVENTS = /^(model_load_after|model_load_before|model_save_after|model_save_before|core_collection_abstract_load_after|core_layout_render_element|core_layout_block_create_after|view_block_abstract_to_html_(before|after)|layout_load_before|layout_generate_blocks_(before|after)|controller_action_predispatch|controller_action_postdispatch|controller_front_send_response_before|catalog_product_load_after|catalog_product_collection_load_after|catalog_product_get_final_price|sales_quote_item_collection_products_after_load|customer_data_object_login|http_response_send_before)$/;
const AREA_EVENTS = /^(controller_action_(pre|post)dispatch_\w+|layout_\w+|customer_login|customer_logout|checkout_cart_\w+|checkout_onepage_\w+|adminhtml_\w+|backend_\w+|admin_\w+)$/;
const DI_ARG_TYPES = new Set(["string", "boolean", "number", "null", "object", "array", "const", "init_parameter", "options", "configurableObject"]);
const NON_CACHE_HANDLES = /^(checkout_|customer_account|sales_order_|sales_guest_|wishlist_|multishipping_|paypal_|vault_|newsletter_manage|review_customer|downloadable_customer|customer_address|persistent_|braintree_|catalog_product_compare)/;

function attr(el: XmlElement, name: string): string | undefined {
  return el.attrs[name] ?? el.attrs[`xsi:${name}`];
}

function cls(s: string | undefined): string | undefined {
  if (!s) return undefined;
  const c = s.trim().replace(/^\\/, "");
  return /^[A-Za-z_][\w\\]*$/.test(c) && c.includes("\\") ? c : undefined;
}

function emptyFacts(type: XmlType, area: string): XmlFacts {
  return {
    type,
    area,
    classRefs: [],
    preferences: [],
    plugins: [],
    virtualTypes: [],
    observers: [],
    routes: [],
    webapiRoutes: [],
    aclIds: [],
    aclRefs: [],
    sequence: [],
    tables: [],
    templates: [],
    jsComponents: [],
    topics: { declared: [], used: [] }
  };
}

export interface XmlAnalysis {
  findings: ReviewFinding[];
  facts: XmlFacts;
  parseOk: boolean;
}

export function analyzeXml(source: string, ctx: FileContext): XmlAnalysis {
  const type = xmlTypeOf(ctx.path);
  const area = xmlArea(ctx.path);
  const facts = emptyFacts(type, area);
  const out: ReviewFinding[] = [];
  const lines = source.split(/\r?\n/);
  const at = (l: number) => lines[l - 1] ?? "";
  const add = (id: string, line: number, overrides: Partial<ReviewFinding> = {}) => out.push(makeFinding(R[id] ?? RULE_REGISTRY.get(id)!, line, at(line), overrides));

  const doc = parseXml(source);
  for (const e of doc.errors.slice(0, 10)) add("XML.MALFORMED", e.line, { title: `Malformed XML: ${e.message}` });
  const root = doc.root;
  if (!root) return { findings: out, facts, parseOk: false };

  if (!doc.hasDeclaration && type !== "other") add("XML.DECLARATION", 1);
  const spec = type !== "other" ? XML_TYPES[type] : undefined;
  if (spec) {
    if (!spec.roots.includes(root.name)) add("XML.ROOT", root.line, { title: `Root <${root.name}> is not valid for ${type}.xml (expected <${spec.roots.join("> or <")}>)` });
    const loc = root.attrs["xsi:noNamespaceSchemaLocation"];
    if (!loc) add("XML.SCHEMA_LOCATION", root.line, { title: "Missing xsi:noNamespaceSchemaLocation" });
    else if (spec.urn && loc.trim() !== spec.urn && !(type === "system" && /system(_file)?\.xsd$/.test(loc)) && !(type === "ui_component" && /ui_configuration\.xsd$/.test(loc))) {
      add("XML.SCHEMA_LOCATION", root.line, { title: `Schema location "${loc}" differs from expected ${spec.urn}` });
    } else if (type === "layout" && !/urn:magento:framework:View\/Layout\/etc\/(page_configuration|layout_generic)\.xsd/.test(loc)) {
      add("XML.SCHEMA_LOCATION", root.line, { title: `Unexpected layout schema location "${loc}"` });
    }
    if (loc && !root.attrs["xmlns:xsi"]) add("XML.SCHEMA_LOCATION", root.line, { title: "xsi:noNamespaceSchemaLocation used without xmlns:xsi declaration" });
  }

  const dup = (seen: Map<string, number>, key: string, line: number, what: string) => {
    if (seen.has(key)) add("XML.DUPLICATE_DEFINITION", line, { title: `Duplicate ${what} (first defined at line ${seen.get(key)})` });
    else seen.set(key, line);
  };

  switch (type) {
    case "di": {
      const prefs = new Map<string, number>();
      const vts = new Map<string, number>();
      const pluginNames = new Map<string, number>();
      for (const el of root.children) {
        if (el.name === "preference") {
          const f = cls(el.attrs.for);
          const t = cls(el.attrs.type);
          if (!f || !t) add("DI.ARGUMENT_TYPE", el.line, { title: "preference without valid for/type class names" });
          if (f) dup(prefs, f, el.line, `preference for ${f}`);
          if (f && t) {
            facts.preferences.push({ for: f, type: t, line: el.line });
            facts.classRefs.push({ className: f, line: el.line, context: "preference for", allowInterface: true });
            facts.classRefs.push({ className: t, line: el.line, context: "preference type" });
            if (/^Magento\\/.test(f) && !/^Magento\\/.test(t)) add("DI.PREFERENCE_CORE", el.line, { title: `Preference overrides core ${f}` });
          }
        }
        if (el.name === "virtualType") {
          const name = el.attrs.name;
          if (!name || !el.attrs.type) add("DI.VIRTUALTYPE_INVALID", el.line);
          if (name) {
            dup(vts, name, el.line, `virtualType ${name}`);
            facts.virtualTypes.push(name);
          }
          const t = cls(el.attrs.type);
          if (t) facts.classRefs.push({ className: t, line: el.line, context: "virtualType type", allowInterface: false });
        }
        if (el.name === "type" || el.name === "virtualType") {
          const target = (el.attrs.name ?? "").replace(/^\\/, "");
          if (el.attrs.shared === "false") add("DI.NON_SHARED", el.line);
          if (el.name === "type" && cls(target)) facts.classRefs.push({ className: target, line: el.line, context: "type", allowInterface: true });
          const plugins = childrenNamed(el, "plugin");
          for (const p of plugins) {
            const disabled = p.attrs.disabled === "true";
            if (!p.attrs.name || (!p.attrs.type && !disabled)) add("DI.PLUGIN_INVALID", p.line);
            if (p.attrs.name) dup(pluginNames, `${target}|${p.attrs.name}`, p.line, `plugin ${p.attrs.name} on ${target}`);
            if (disabled) add("DI.PLUGIN_DISABLED", p.line, { title: `Plugin ${p.attrs.name ?? ""} on ${target} disabled` });
            if (/(Factory|\\Proxy|\\Interceptor)$/.test(target)) add("DI.PLUGIN_ON_GENERATED", p.line, { title: `Plugin on generated class ${target}` });
            const type = cls(p.attrs.type);
            facts.plugins.push({ target, name: p.attrs.name ?? "", type, disabled, sortOrder: p.attrs.sortOrder ? Number(p.attrs.sortOrder) : undefined, line: p.line });
            if (type) facts.classRefs.push({ className: type, line: p.line, context: "plugin type" });
            if (area === "global" && /\\(Controller\\Adminhtml|Block\\Adminhtml|Controller\\(?!Adminhtml)|Block\\(?!Adminhtml))/.test(target) && type) {
              add("DI.GLOBAL_SCOPE", p.line, { title: `Plugin on area-specific ${target} declared in global di.xml` });
            }
          }
          const active = plugins.filter(p => p.attrs.disabled !== "true" && p.attrs.type);
          if (active.length > 1 && active.some(p => p.attrs.sortOrder === undefined)) add("DI.PLUGIN_SORT_ORDER", active[0].line, { title: `${active.length} plugins on ${target} without explicit sortOrder` });
        }
      }
      for (const el of walk(root)) {
        if (el.name !== "argument" && el.name !== "item") continue;
        const t = el.attrs["xsi:type"];
        if (!t) {
          if (el.name === "argument" || el.children.length === 0) add("DI.ARGUMENT_TYPE", el.line, { title: `<${el.name} name="${el.attrs.name ?? ""}"> without xsi:type` });
          continue;
        }
        if (!DI_ARG_TYPES.has(t)) add("DI.ARGUMENT_TYPE", el.line, { title: `Unknown xsi:type "${t}" on <${el.name} name="${el.attrs.name ?? ""}">` });
        if (t === "object") {
          const c = cls(el.text);
          if (!el.text.trim()) add("DI.ARGUMENT_TYPE", el.line, { title: `Object argument "${el.attrs.name ?? ""}" has no class` });
          else if (c && !facts.virtualTypes.includes(c)) facts.classRefs.push({ className: c.replace(/\\Proxy$|Factory$/, m => m), line: el.line, context: "object argument", allowInterface: true });
        }
        if (t === "const" && !el.text.includes("::")) add("DI.ARGUMENT_TYPE", el.line, { title: `const argument "${el.attrs.name ?? ""}" must be Class::CONSTANT` });
      }
      break;
    }
    case "events": {
      const seen = new Map<string, number>();
      for (const ev of childrenNamed(root, "event")) {
        const name = ev.attrs.name ?? "";
        if (!/^[a-z0-9_]+$/.test(name)) add("EVT.EVENT_NAME", ev.line, { title: `Invalid event name "${name}"` });
        if (FREQUENT_EVENTS.test(name)) add("EVT.FREQUENT_EVENT", ev.line, { title: `Observer on high-frequency event ${name}` });
        if (area === "global" && AREA_EVENTS.test(name)) add("EVT.GLOBAL_SCOPE", ev.line, { title: `Area-specific event ${name} observed globally` });
        for (const o of childrenNamed(ev, "observer")) {
          const disabled = o.attrs.disabled === "true";
          if (!o.attrs.name || (!o.attrs.instance && !disabled)) add("EVT.OBSERVER_INVALID", o.line);
          if (o.attrs.name) dup(seen, `${name}|${o.attrs.name}`, o.line, `observer ${o.attrs.name} for ${name}`);
          facts.observers.push({ event: name, name: o.attrs.name ?? "", instance: cls(o.attrs.instance), disabled, line: o.line });
          const c = cls(o.attrs.instance);
          if (c) facts.classRefs.push({ className: c, method: "execute", line: o.line, context: "observer instance" });
        }
      }
      break;
    }
    case "routes": {
      const seen = new Map<string, number>();
      for (const router of childrenNamed(root, "router")) {
        const rid = router.attrs.id ?? "";
        if (!["standard", "admin"].includes(rid)) add("ROUTE.INVALID", router.line, { title: `Unknown router id "${rid}"` });
        for (const route of childrenNamed(router, "route")) {
          const id = route.attrs.id ?? "";
          const front = route.attrs.frontName ?? "";
          if (!id || !front || !/^[a-zA-Z0-9_]+$/.test(front)) add("ROUTE.INVALID", route.line, { title: `Route "${id}" has missing/invalid frontName "${front}"` });
          if (id) dup(seen, `${rid}|${id}`, route.line, `route ${id}`);
          const modules = childrenNamed(route, "module").map(m => m.attrs.name ?? "");
          if (modules.length === 0) add("ROUTE.INVALID", route.line, { title: `Route "${id}" has no <module>` });
          facts.routes.push({ router: rid, id, frontName: front, modules, line: route.line });
        }
      }
      break;
    }
    case "webapi": {
      const seen = new Map<string, number>();
      for (const r of childrenNamed(root, "route")) {
        const url = r.attrs.url ?? "";
        const method = (r.attrs.method ?? "").toUpperCase();
        const svc = childrenNamed(r, "service")[0];
        const resources = (childrenNamed(r, "resources")[0]?.children ?? []).filter(c => c.name === "resource").map(c => c.attrs.ref ?? "");
        if (!url || !["GET", "POST", "PUT", "DELETE", "PATCH"].includes(method) || !svc?.attrs.class || !svc?.attrs.method || resources.length === 0) {
          add("WEBAPI.INVALID", r.line, { title: `Invalid Web API route ${method} ${url}` });
        }
        dup(seen, `${method} ${url}`, r.line, `Web API route ${method} ${url}`);
        if (resources.includes("anonymous")) add("WEBAPI.ANONYMOUS", r.line, { title: `${method} ${url} is open to anonymous users` });
        if (/\/mine\b/.test(url) && resources.includes("self")) {
          const forced = (childrenNamed(r, "data")[0]?.children ?? []).some(p => p.attrs.force === "true" && /%customer_id%|%cart_id%/.test(p.text));
          if (!forced) add("WEBAPI.MINE_WITHOUT_FORCE", r.line, { title: `${method} ${url} does not force %customer_id%` });
        }
        const service = cls(svc?.attrs.class);
        facts.webapiRoutes.push({ url, method, service, serviceMethod: svc?.attrs.method, resources, line: r.line });
        if (service) facts.classRefs.push({ className: service, method: svc?.attrs.method, line: svc.line, context: "webapi service", allowInterface: true });
        for (const res of resources) if (!["anonymous", "self"].includes(res)) facts.aclRefs.push({ id: res, line: r.line });
      }
      break;
    }
    case "acl": {
      const seen = new Map<string, number>();
      for (const el of walk(root)) {
        if (el.name !== "resource") continue;
        const id = el.attrs.id ?? "";
        dup(seen, id, el.line, `ACL resource ${id}`);
        facts.aclIds.push({ id, line: el.line });
        if (!/^[A-Z][A-Za-z0-9]*_[A-Za-z0-9]+::[\w.-]+$/.test(id)) add("ACL.ID_FORMAT", el.line, { title: `ACL id "${id}" not in Vendor_Module::resource format` });
        if (!el.attrs.title && !/^Magento_Backend::(admin|stores|stores_settings|config)$/.test(id) && !/^Magento_/.test(id)) add("ACL.MISSING_TITLE", el.line);
      }
      break;
    }
    case "module": {
      const m = childrenNamed(root, "module")[0];
      const name = m?.attrs.name ?? "";
      if (!/^[A-Z][A-Za-z0-9]*_[A-Z][A-Za-z0-9]*$/.test(name)) add("MODULE.NAME_FORMAT", m?.line ?? root.line, { title: `Invalid module name "${name}"` });
      facts.moduleName = name;
      if (m) for (const s of childrenNamed(childrenNamed(m, "sequence")[0] ?? m, "module")) if (s !== m && s.attrs.name) facts.sequence.push(s.attrs.name);
      break;
    }
    case "config": {
      for (const el of walk(root)) {
        if (el.children.length === 0 && /(password|secret|api_?key|token|private_?key)$/i.test(el.name) && el.text.trim() && !/^\{\{|^0$|^1$/.test(el.text.trim())) {
          add("CONFIG.DEFAULT_SECRET", el.line, { title: `config.xml ships a default value for <${el.name}>` });
        }
        if (el.name === "model" || el.name === "source_model" || el.name === "backend_model") {
          const c = cls(el.text);
          if (c) facts.classRefs.push({ className: c, line: el.line, context: `config ${el.name}` });
        }
      }
      break;
    }
    case "system": {
      for (const el of walk(root)) {
        if (el.name === "section") {
          const res = childrenNamed(el, "resource")[0];
          if (!res) add("SYSTEM.SECTION_ACL", el.line, { title: `Section "${el.attrs.id ?? ""}" has no <resource>` });
          else facts.aclRefs.push({ id: res.text.trim(), line: res.line });
        }
        if (el.name === "group" || el.name === "section") {
          const seen = new Map<string, number>();
          for (const c of el.children) if (c.name === "field" || c.name === "group") dup(seen, `${c.name}:${c.attrs.id}`, c.line, `${c.name} id "${c.attrs.id}"`);
        }
        if (el.name === "field") {
          const t = el.attrs.type ?? "";
          const backend = childrenNamed(el, "backend_model")[0]?.text.trim() ?? "";
          if ((t === "obscure" || t === "password") && !/Encrypted/.test(backend)) add("SYSTEM.OBSCURE_NOT_ENCRYPTED", el.line, { title: `Field "${el.attrs.id}" (${t}) not encrypted` });
          for (const k of ["source_model", "backend_model", "frontend_model"]) {
            const node = childrenNamed(el, k)[0];
            const c = cls(node?.text);
            if (c) facts.classRefs.push({ className: c, line: node.line, context: `system.xml ${k}` });
          }
        }
      }
      break;
    }
    case "menu": {
      for (const el of walk(root)) {
        if (el.name !== "add") continue;
        if (!el.attrs.resource) add("MENU.NO_RESOURCE", el.line, { title: `Menu item "${el.attrs.id ?? ""}" has no resource` });
        else facts.aclRefs.push({ id: el.attrs.resource, line: el.line });
      }
      break;
    }
    case "crontab": {
      const seen = new Map<string, number>();
      for (const g of childrenNamed(root, "group")) {
        for (const job of childrenNamed(g, "job")) {
          const name = job.attrs.name ?? "";
          dup(seen, name, job.line, `cron job ${name}`);
          const schedule = childrenNamed(job, "schedule")[0]?.text.trim();
          const cfgPath = childrenNamed(job, "config_path")[0];
          if (!name || !job.attrs.instance || !job.attrs.method) add("CRON.INVALID", job.line, { title: `Cron job "${name}" missing name/instance/method` });
          if (!schedule && !cfgPath) add("CRON.INVALID", job.line, { title: `Cron job "${name}" has no schedule or config_path` });
          if (schedule && schedule.split(/\s+/).length !== 5) add("CRON.INVALID", job.line, { title: `Cron job "${name}" schedule "${schedule}" is not a 5-field expression` });
          if (schedule && /^\*\s+\*\s+\*\s+\*\s+\*$/.test(schedule)) add("CRON.EVERY_MINUTE", job.line, { title: `Cron job "${name}" runs every minute` });
          const c = cls(job.attrs.instance);
          if (c) facts.classRefs.push({ className: c, method: job.attrs.method, line: job.line, context: "cron instance" });
        }
      }
      break;
    }
    case "queue_consumer": {
      for (const c of childrenNamed(root, "consumer")) {
        if (!c.attrs.name || !c.attrs.queue || (!c.attrs.handler && !c.attrs.consumerInstance)) add("QUEUE.CONSUMER_INVALID", c.line, { title: `Consumer "${c.attrs.name ?? ""}" missing name/queue/handler` });
        if (!c.attrs.maxMessages) add("QUEUE.MAX_MESSAGES", c.line, { title: `Consumer "${c.attrs.name ?? ""}" without maxMessages` });
        if (c.attrs.handler) {
          const [k, m] = c.attrs.handler.split("::");
          const kc = cls(k);
          if (kc) facts.classRefs.push({ className: kc, method: m, line: c.line, context: "consumer handler" });
        }
        const ci = cls(c.attrs.consumerInstance);
        if (ci) facts.classRefs.push({ className: ci, line: c.line, context: "consumerInstance" });
      }
      break;
    }
    case "queue_publisher":
      for (const p of childrenNamed(root, "publisher")) if (p.attrs.topic) facts.topics.used.push({ name: p.attrs.topic, line: p.line });
      break;
    case "queue_topology":
      for (const el of walk(root)) if (el.name === "binding" && el.attrs.topic) facts.topics.used.push({ name: el.attrs.topic, line: el.line });
      break;
    case "communication":
      for (const t of childrenNamed(root, "topic")) {
        facts.topics.declared.push({ name: t.attrs.name ?? "", line: t.line });
        for (const h of childrenNamed(t, "handler")) {
          const c = cls(h.attrs.type);
          if (c) facts.classRefs.push({ className: c, method: h.attrs.method, line: h.line, context: "communication handler" });
        }
        const req = cls(t.attrs.request);
        if (req) facts.classRefs.push({ className: req, line: t.line, context: "communication request", allowInterface: true });
      }
      break;
    case "db_schema":
      // Database topic: src/topics/database/schema-rules.ts
      break;
    case "extension_attributes":
      for (const ea of childrenNamed(root, "extension_attributes")) {
        const f = cls(ea.attrs.for);
        if (f) facts.classRefs.push({ className: f, line: ea.line, context: "extension_attributes for", allowInterface: true });
        for (const a of childrenNamed(ea, "attribute")) {
          const t = cls((a.attrs.type ?? "").replace(/\[\]$/, ""));
          if (t) facts.classRefs.push({ className: t, line: a.line, context: "extension attribute type", allowInterface: true });
        }
      }
      break;
    case "indexer":
      for (const i of childrenNamed(root, "indexer")) {
        const c = cls(i.attrs.class);
        if (c) facts.classRefs.push({ className: c, line: i.line, context: "indexer class" });
      }
      break;
    case "mview":
      for (const v of childrenNamed(root, "view")) {
        const c = cls(v.attrs.class);
        if (c) facts.classRefs.push({ className: c, line: v.line, context: "mview class" });
      }
      break;
    case "widget":
      for (const w of childrenNamed(root, "widget")) {
        const c = cls(w.attrs.class);
        if (c) facts.classRefs.push({ className: c, line: w.line, context: "widget class" });
      }
      break;
    case "csp_whitelist":
      for (const el of walk(root)) if (el.name === "value" && /(^|\/\/|\.)\*/.test(el.text.trim())) add("CSP.WILDCARD", el.line, { title: `Wildcard CSP host "${el.text.trim()}"` });
      break;
    case "sections":
      for (const a of walk(root)) {
        if (a.name === "action" && (a.attrs.name === "*" || a.children.length === 0)) add("SECTIONS.INVALIDATE_ALL", a.line, { title: `Action "${a.attrs.name}" invalidates all sections` });
      }
      break;
    case "view":
      for (const img of walk(root)) {
        if (img.name !== "image") continue;
        const has = (n: string) => img.children.some(c => c.name === n);
        if (!has("width") || !has("height")) add("VIEW.IMAGE_DIMENSIONS", img.line, { title: `Image "${img.attrs.id ?? ""}" without width/height` });
      }
      break;
    case "theme":
      facts.themeParent = childrenNamed(root, "parent")[0]?.text.trim();
      break;
    case "layout":
    case "page_layout": {
      const names = new Map<string, number>();
      const handle = path.posix.basename(ctx.path, ".xml");
      for (const el of walk(root)) {
        if (el.name === "block" || el.name === "container") {
          if (el.attrs.name) dup(names, el.attrs.name, el.line, `${el.name} name "${el.attrs.name}"`);
          else if (el.name === "block") add("LAYOUT.BLOCK_NO_NAME", el.line);
        }
        if (el.attrs.cacheable === "false") {
          add("LAYOUT.CACHEABLE_FALSE", el.line, NON_CACHE_HANDLES.test(handle) ? { severity: "low", title: `cacheable="false" on ${el.attrs.name ?? el.name} (private handle ${handle})` } : { title: `cacheable="false" on ${el.attrs.name ?? el.name} disables FPC for ${handle}` });
        }
        if (el.name === "action" && el.attrs.method) add("LAYOUT.ACTION_METHOD", el.line, { title: `<action method="${el.attrs.method}"> in layout` });
        if ((el.name === "css" || el.name === "script" || el.name === "link") && /^(https?:)?\/\//.test(el.attrs.src ?? "")) add("LAYOUT.REMOTE_ASSET", el.line, { title: `Remote asset ${el.attrs.src} in head` });
        const blockCls = cls(el.attrs.class);
        if ((el.name === "block" || el.name === "referenceBlock") && blockCls) facts.classRefs.push({ className: blockCls, line: el.line, context: "layout block class" });
        if (el.attrs.template) facts.templates.push({ template: el.attrs.template, line: el.line });
        if (el.name === "argument" && el.attrs["xsi:type"] === "object") {
          const c = cls(el.text);
          if (c) facts.classRefs.push({ className: c, line: el.line, context: "layout object argument (ViewModel)" });
        }
        if (el.name === "argument" && el.attrs.name === "template" && el.text.trim()) facts.templates.push({ template: el.text.trim(), line: el.line });
        if (el.name === "item" && el.attrs.name === "component" && /^[A-Z]\w*_\w+\/js\//.test(el.text.trim())) facts.jsComponents.push({ component: el.text.trim(), line: el.line });
      }
      break;
    }
    case "ui_component": {
      let acl = false;
      for (const el of walk(root)) {
        if (el.name === "aclResource" || el.attrs.aclResource) acl = true;
        if (el.name === "aclResource") facts.aclRefs.push({ id: el.text.trim(), line: el.line });
        if (el.name === "dataProvider") {
          const c = cls(el.attrs.class);
          if (c) facts.classRefs.push({ className: c, line: el.line, context: "ui dataProvider" });
        }
        if (el.name === "argument" && (el.attrs.name === "class" || el.attrs.name === "dataProvider")) {
          const c = cls(el.text);
          if (c) facts.classRefs.push({ className: c, line: el.line, context: "ui component class" });
        }
        const comp = el.attrs.component ?? (el.name === "item" && el.attrs.name === "component" ? el.text.trim() : "");
        if (comp && /^[A-Z]\w*_\w+\/js\//.test(comp)) facts.jsComponents.push({ component: comp, line: el.line });
        const c2 = cls(el.attrs.class);
        if (c2 && el.name !== "dataProvider") facts.classRefs.push({ className: c2, line: el.line, context: `ui ${el.name} class` });
      }
      if (/\/view\/adminhtml\//.test(ctx.path) && (root.name === "form" || root.name === "listing") && !acl) add("UI.ACL_MISSING", root.line);
      break;
    }
    default:
      break;
  }
  for (const hook of XML_TOPIC_HOOKS) if (hook.type === type) hook.run({ root, path: ctx.path, add, dup, facts });

  return { findings: out, facts, parseOk: doc.errors.length === 0 };
}

export const XML_RULES = R;
