/**
 * Configuration lookup tools: what Magento's merged configuration says, with
 * the file and line behind every answer. Read-only; no PHP, database or network.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppConfig } from "../core/config.js";
import { observersFor, routes, similarEvents, storeConfig } from "./config.js";
import { callOrder, DiConfig, traceDependencies, type EffectivePlugin } from "./di.js";
import { AREAS, ProjectIndex, type Area, type ThemeEntry } from "./project-index.js";
import { findLayout, templateFallback } from "./view.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const LOOKUP = "Lookup tool: answer the question from the result and cite its files; no review report is needed.";

const className = z.string().regex(/^\\?[A-Za-z_]\w*(\\\w+)*$/, "Use a full PHP class name, e.g. Magento\\Catalog\\Api\\ProductRepositoryInterface").describe("Full class, interface or virtual type name, e.g. Magento\\Catalog\\Api\\ProductRepositoryInterface");
const area = z.enum(AREAS).default("frontend").describe("Area whose configuration is merged on top of global. Default: frontend");
const viewArea = z.enum(["frontend", "adminhtml"]).default("frontend");
const template = z.string().regex(/^[A-Za-z0-9]+_[A-Za-z0-9]+::(?!.*\.\.)[\w./-]+$/, "Use Vendor_Module::path/file.phtml").describe("Template id, e.g. Magento_Catalog::product/list.phtml");
const themeArg = z.string().regex(/^[\w-]+\/[\w-]+$/).optional().describe("Theme code, e.g. Vendor/theme. Default: every theme of the area that is not a Magento core theme");

function json(index: ProjectIndex, data: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: JSON.stringify({ ...data, notes: [...index.notes, ...((data.notes as string[]) ?? [])] }) }] };
}

function unresolvedNote(di: DiConfig): string[] {
  if (!di.unresolved.size) return [];
  const list = [...di.unresolved];
  return [`Source not readable for ${list.slice(0, 5).join(", ")}${list.length > 5 ? ` and ${list.length - 5} more` : ""}: configuration inherited through these classes may be missing.`];
}

function pickThemes(index: ProjectIndex, a: string, code?: string): ThemeEntry[] {
  if (code) {
    const t = index.theme(a, code);
    if (!t) throw new Error(`Theme ${code} was not found in area ${a}. Known themes: ${index.themes.filter(x => x.area === a).map(x => x.code).join(", ") || "none"}.`);
    return [t];
  }
  const all = index.themes.filter(t => t.area === a);
  const custom = all.filter(t => !t.code.startsWith("Magento/"));
  return custom.length ? custom : all;
}

const pluginView = (p: EffectivePlugin) => ({
  name: p.name,
  class: p.type,
  sortOrder: p.sortOrder,
  ...(p.sortOrderReset && !p.disabled ? { warning: `sortOrder ${p.sortOrderReset.from} was reset to 0: ${p.sortOrderReset.by} repeats this plugin without a sortOrder` } : {}),
  ...(p.disabled ? { disabled: true } : {}),
  declaredOn: p.declaredOn,
  listeners: p.methods.map(m => `${m.listener} ${m.method}()${m.line ? ` line ${m.line}` : ""}`),
  ...(p.type ? (p.classFound ? {} : { problem: "Plugin class source was not found, so its listeners are unknown" }) : { problem: "No declaration gives this plugin a type, so it never runs" }),
  declarations: p.declarations.map(d => `${d.file}:${d.line} (${d.area})`)
});

export function registerIntelligenceTools(server: McpServer, config: AppConfig) {
  const load = () => ProjectIndex.load(config.projectRoot);

  server.registerTool(
    "resolve_di_preference",
    {
      title: "Resolve DI Preference",
      description: `Which class Magento injects for an interface or class: the winning di.xml preference, every competing declaration in load order, and areas where the result differs. ${LOOKUP}`,
      inputSchema: { type: className, area },
      annotations: READ_ONLY
    },
    async ({ type, area }) => {
      const index = await load();
      const di = await DiConfig.load(index, area);
      const r = di.resolvePreference(type);
      const real = di.concrete(r.type);
      const cls = await di.classes.find(real.type);
      const otherAreas: Record<string, string> = {};
      for (const a of AREAS) if (a !== area) {
        const other = (await DiConfig.load(index, a, di.classes)).resolvePreference(type).type;
        if (other !== r.type) otherAreas[a] = other;
      }
      const problems: string[] = [];
      if (r.circular) problems.push(`Circular preferences: ${r.chain.join(" -> ")}`);
      if (cls === "missing") problems.push(`${real.type} does not exist in the project`);
      if (typeof cls === "object" && (cls.kind === "interface" || cls.abstract)) problems.push(`${real.type} is ${cls.kind === "interface" ? "an interface" : "abstract"}: it cannot be created without a preference`);
      return json(index, {
        requested: r.chain[0],
        area,
        resolvesTo: r.type,
        ...(real.chain.length > 1 ? { virtualTypeOf: real.type } : {}),
        file: typeof cls === "object" ? di.where(cls) : undefined,
        chain: r.chain.slice(0, -1).map(t => ({
          for: t,
          declarations: (di.preferences.get(t) ?? []).map((d, i, l) => ({ type: d.value, module: d.module ?? "app/etc", area: d.area, at: `${d.file}:${d.line}`, wins: i === l.length - 1 }))
        })),
        otherAreas,
        problems
      });
    }
  );

  server.registerTool(
    "find_class_plugins",
    {
      title: "Find Plugins of a Class",
      description: `All plugins (interceptors) affecting a class, including those inherited from its parents and interfaces and disabled ones, with sortOrder and declaration. Pass method for the exact before/around/after execution order. An interface is resolved to the class that is injected. ${LOOKUP}`,
      inputSchema: { class: className, method: z.string().regex(/^\w+$/).optional().describe("Only plugins on this method, with their call order"), area },
      annotations: READ_ONLY
    },
    async ({ class: type, method, area }) => {
      const index = await load();
      const di = await DiConfig.load(index, area);
      const target = di.resolvePreference(type).type;
      const real = di.concrete(target).type;
      const cls = await di.classes.find(real);
      const all = await di.pluginsFor(target);
      const hits = method ? all.filter(p => p.methods.some(m => m.method.toLowerCase() === method.toLowerCase())) : all;
      const problems: string[] = [];
      const notes = unresolvedNote(di);
      if (cls === "missing") problems.push(`${real} does not exist in the project`);
      if (cls === "unknown") notes.push(`The source of ${real} was not found; plugins inherited from its parents and interfaces are not listed.`);
      if (typeof cls === "object" && cls.final) problems.push(`${real} is final and cannot be intercepted`);
      if (method) {
        const m = await di.classes.findMethod(real, method);
        if (m === "missing") problems.push(`${real} has no method ${method}()`);
        else if (typeof m === "object" && (m.info.visibility !== "public" || m.info.final || m.info.static)) problems.push(`${method}() is ${m.info.final ? "final" : m.info.static ? "static" : m.info.visibility}: plugins on it never run`);
        const unknown = all.filter(p => p.type && !p.classFound);
        if (unknown.length) notes.push(`Not included because their class source was not found: ${unknown.map(p => p.name).join(", ")}.`);
      }
      return json(index, {
        requested: type.replace(/^\\/, ""),
        area,
        ...(target !== type.replace(/^\\/, "") ? { interceptedClass: target } : {}),
        method,
        plugins: hits.map(pluginView),
        ...(method && !problems.length ? { callOrder: callOrder(hits, method).map(s => (s.plugin ? `${s.step}: ${s.plugin}` : s.step)) } : {}),
        problems,
        notes
      });
    }
  );

  server.registerTool(
    "resolve_virtual_type",
    {
      title: "Resolve Virtual Type / Constructor Arguments",
      description: `The real class behind a virtual type and the merged constructor arguments di.xml gives it, inherited ones included. Also works for ordinary classes. ${LOOKUP}`,
      inputSchema: { type: className, area },
      annotations: READ_ONLY
    },
    async ({ type, area }) => {
      const index = await load();
      const di = await DiConfig.load(index, area);
      const real = di.concrete(type);
      const cls = await di.classes.find(real.type);
      const isVirtual = di.virtualTypes.has(real.chain[0]);
      const args = await di.argumentsFor(real.chain[0]);
      const ctor = await di.constructorOf(real.type);
      const names = typeof ctor === "object" ? new Set(ctor.parameters.map(p => p.name)) : undefined;
      return json(index, {
        requested: real.chain[0],
        area,
        isVirtualType: isVirtual,
        class: real.type,
        file: typeof cls === "object" ? di.where(cls) : undefined,
        chain: real.chain,
        declarations: (di.virtualTypes.get(real.chain[0])?.declarations ?? []).map(d => ({ type: d.value, module: d.module ?? "app/etc", area: d.area, at: `${d.file}:${d.line}` })),
        arguments: Object.fromEntries(args),
        problems: [
          ...(cls === "missing" ? [isVirtual ? `${real.type} does not exist in the project` : `${real.type} is neither a class nor a virtual type in area ${area}`] : []),
          ...(names ? [...args.keys()].filter(k => !names.has(k)).map(k => `Argument "${k}" does not match any constructor parameter and is ignored`) : [])
        ],
        notes: unresolvedNote(di)
      });
    }
  );

  server.registerTool(
    "trace_class_dependencies",
    {
      title: "Trace Constructor Dependencies",
      description: `What the ObjectManager injects into a class's constructor (preference, di.xml argument, proxy, factory), followed through nested dependencies, with circular dependencies. ${LOOKUP}`,
      inputSchema: { class: className, area, depth: z.number().int().min(1).max(5).default(2).describe("Levels of nested dependencies to follow") },
      annotations: READ_ONLY
    },
    async ({ class: type, area, depth }) => {
      const index = await load();
      const di = await DiConfig.load(index, area);
      const target = di.resolvePreference(type).type;
      const trace = await traceDependencies(di, target, depth);
      if (trace === "unresolved") return { ...json(index, { requested: type, area, problems: [`The source of ${di.concrete(target).type} or one of its parents was not found, so its constructor is unknown`] }), isError: true };
      return json(index, {
        requested: type.replace(/^\\/, ""),
        area,
        class: target,
        ...trace,
        notes: [...(trace.truncated ? ["Stopped after 200 parameters; use a smaller depth or start from a nested class."] : []), ...unresolvedNote(di)]
      });
    }
  );

  server.registerTool(
    "find_event_observers",
    {
      title: "Find Event Observers",
      description: `Observers of an event in one area after merging events.xml: class, execution order, disabled ones and where each is declared. ${LOOKUP}`,
      inputSchema: { event: z.string().regex(/^[\w.-]+$/).describe("Event name, e.g. sales_order_place_after"), area },
      annotations: READ_ONLY
    },
    async ({ event, area }) => {
      const index = await load();
      const di = await DiConfig.load(index, area);
      const list = await observersFor(index, area, event);
      const problems: string[] = [];
      for (const o of list) {
        const c = o.instance ? di.concrete(di.resolvePreference(o.instance).type).type : undefined;
        if (!c) problems.push(`Observer ${o.name} has no instance`);
        else if ((await di.classes.find(c)) === "missing") problems.push(`Observer ${o.name}: class ${c} does not exist`);
      }
      const otherAreas: Record<string, string[]> = {};
      const own = new Set(list.map(o => o.name));
      for (const a of AREAS as readonly Area[]) if (a !== area && a !== "global") {
        const extra = (await observersFor(index, a, event)).filter(o => !own.has(o.name)).map(o => o.name);
        if (extra.length) otherAreas[a] = extra;
      }
      return json(index, {
        event,
        area,
        observers: list.map(o => ({ ...o, declarations: o.declarations.map(d => `${d.file}:${d.line} (${d.area})`) })),
        onlyInOtherAreas: otherAreas,
        ...(list.length ? {} : { similarEvents: await similarEvents(index, area, event) }),
        problems
      });
    }
  );

  server.registerTool(
    "find_route_conflicts",
    {
      title: "Find Route Conflicts",
      description: `Route clashes in the merged routes.xml, core and Composer modules included: frontNames claimed by two routes (confirmed conflict) and controller actions present in several modules of one route (often a deliberate override). Pass frontName to inspect one route. ${LOOKUP}`,
      inputSchema: { area: viewArea, frontName: z.string().regex(/^[\w-]+$/).optional().describe("frontName or route id, e.g. checkout") },
      annotations: READ_ONLY
    },
    async ({ area, frontName }) => {
      const index = await load();
      const r = await routes(index, area, frontName);
      return json(index, { area, routesChecked: r.routes.length, ...(frontName ? { routes: r.routes } : {}), confirmedConflicts: r.frontNameConflicts, controllerOverrides: r.controllerOverrides });
    }
  );

  server.registerTool(
    "get_effective_config",
    {
      title: "Get Effective Store Configuration",
      description: `File-based value of a store configuration path (or every path below it): config.xml defaults in load order, then values locked in app/etc/config.php, with what each one overrides and the admin field. Values saved in the admin (database) or env.php are not read. Sensitive values are hidden. ${LOOKUP}`,
      inputSchema: { path: z.string().regex(/^\w+(\/\w+){0,5}$/).describe("section/group/field, or a prefix such as payment/checkmo"), limit: z.number().int().min(1).max(500).default(100) },
      annotations: READ_ONLY
    },
    async ({ path, limit }) => {
      const index = await load();
      const r = await storeConfig(index, await DiConfig.load(index, "adminhtml"), path);
      return json(index, {
        path,
        values: r.values.slice(0, limit),
        ...(r.values.length > limit ? { moreValues: r.values.length - limit } : {}),
        fields: r.fields.slice(0, limit),
        notes: [
          "app/etc/env.php and the core_config_data table are not read. A value in env.php wins over everything here; a value saved in the admin wins over config.xml defaults but not over app/etc/config.php.",
          `To see the running value: bin/magento config:show ${path}`
        ]
      });
    }
  );

  server.registerTool(
    "find_layout_blocks",
    {
      title: "Find Layout Blocks",
      description: `Where layout XML declares, changes, moves or removes a block or container, in merge order across modules and themes. Search by element name, block class, template and/or handle. ${LOOKUP}`,
      inputSchema: {
        name: z.string().optional().describe("Block or container name, e.g. product.info.main"),
        blockClass: className.optional().describe("Block class"),
        template: template.optional(),
        handle: z.string().regex(/^\w+$/).optional().describe("Layout handle, e.g. catalog_product_view"),
        area: viewArea,
        theme: themeArg,
        limit: z.number().int().min(1).max(500).default(100)
      },
      annotations: READ_ONLY
    },
    async ({ area, theme, limit, ...query }) => {
      if (!query.name && !query.blockClass && !query.template && !query.handle) throw new Error("Pass at least one of name, blockClass, template or handle.");
      const index = await load();
      // Parents first: that is the merge order.
      const themes = [...new Set(pickThemes(index, area, theme).flatMap(t => index.themeChain(t).reverse()))];
      const hits = await findLayout(index, area, query, themes);
      return json(index, {
        ...query,
        area,
        themes: themes.map(t => t.code),
        total: hits.length,
        hits: hits.slice(0, limit),
        notes: ["Static layout XML only: blocks created in PHP, CMS content or admin layout updates are not listed."]
      });
    }
  );

  server.registerTool(
    "find_template_override",
    {
      title: "Find Template Override",
      description: `Which .phtml file each theme really uses for a Vendor_Module::path.phtml template (theme, parent themes, module), plus layout XML that swaps it. ${LOOKUP}`,
      inputSchema: { template, area: viewArea, theme: themeArg },
      annotations: READ_ONLY
    },
    async ({ template, area, theme }) => {
      const index = await load();
      const themes = pickThemes(index, area, theme);
      const r = await templateFallback(index, area, template, themes);
      const problems: string[] = [];
      if (!index.module(template.split("::")[0])) problems.push(`Module ${template.split("::")[0]} is not enabled or was not found`);
      else if (!r.moduleFile && !r.perTheme.some(t => t.used)) problems.push("No file exists for this template");
      const chain = [...new Set(themes.flatMap(t => index.themeChain(t).reverse()))];
      const layout = await findLayout(index, area, { template }, chain);
      const swaps = layout.filter(h => h.template && h.template !== template);
      return json(index, {
        template,
        area,
        ...r,
        perTheme: r.perTheme.map(({ searched, ...t }) => (t.used ? t : { ...t, searched })),
        blocksUsingIt: layout.filter(h => h.template === template).slice(0, 50),
        layoutUsesAnotherTemplate: swaps.slice(0, 50),
        problems,
        notes: ["Not detected: templates changed in PHP (setTemplate) and Hyvä compatibility modules registered through CompatModuleRegistry."]
      });
    }
  );
}
