/**
 * Database topic: db_schema.xml rules (declarative schema).
 *
 * Tables, columns, primary/foreign keys, indexes, destructive changes, FK type
 * mismatches, lookup columns without an index, redundant indexes and column
 * type choices. The XML analyzer runs this through src/topics/analyzers.ts.
 * The db_schema_whitelist.json cross-file check stays in analyzers/project.ts.
 */
import { childrenNamed, type XmlElement } from "../../analyzers/xml/parser.js";
import type { XmlScan, XmlTopicHook } from "../../analyzers/topic-hooks.js";
import { ruleMap, type FileKind } from "../../analyzers/types.js";

const XML_KIND: FileKind[] = ["xml"];

ruleMap([
  { id: "DB.NO_PRIMARY_KEY", category: "database", severity: "high", confidence: "high", title: "Table without primary key", explanation: "Tables without a PK break replication, updates and performance.", recommendation: "Add <constraint xsi:type=\"primary\" referenceId=\"PRIMARY\"> on an identity column.", kinds: XML_KIND },
  { id: "DB.COLUMN_DEFINITION", category: "database", severity: "medium", confidence: "high", title: "Incomplete column definition", explanation: "Missing type/length/precision leads to unexpected defaults (varchar 255, decimal 10,0) or failures.", recommendation: "Declare xsi:type, length (varchar), precision/scale (decimal), nullable and default explicitly.", kinds: XML_KIND },
  { id: "DB.FK_ON_DELETE", category: "database", severity: "low", confidence: "high", title: "Foreign key without onDelete", explanation: "Default behaviour may block deletions or orphan rows.", recommendation: "Set onDelete=\"CASCADE\" / \"SET NULL\" / \"NO ACTION\" explicitly.", kinds: XML_KIND },
  { id: "DB.DESTRUCTIVE_CHANGE", category: "database", severity: "medium", confidence: "medium", title: "disabled=\"true\" removes a table/column/index", explanation: "Declarative schema drops disabled elements on setup:upgrade, destroying production data.", recommendation: "Confirm data migration/backup and that no code still uses it.", manual: true, kinds: XML_KIND },
  { id: "DB.TABLE_COMMENT", category: "database", severity: "low", confidence: "high", title: "Table without comment", explanation: "Comments document ownership/purpose of custom tables.", recommendation: "Add comment=\"...\" to the table.", kinds: XML_KIND },
  { id: "DB.FK_TYPE_MISMATCH", category: "database", severity: "high", confidence: "high", title: "Foreign key column type differs from the referenced column", explanation: "MySQL rejects or silently mis-indexes foreign keys whose column type, size or signedness differ from the referenced column.", recommendation: "Declare the column with exactly the referenced column's xsi:type and unsigned flag.", kinds: XML_KIND },
  { id: "DB.LOOKUP_COLUMN_NO_INDEX", category: "performance", severity: "low", confidence: "low", title: "Lookup column (*_id) without index or foreign key", explanation: "Filtering or joining on an unindexed column scans the whole table as it grows.", recommendation: "Add an index (or a composite index matching the WHERE/JOIN columns) if queries filter on it; confirm with EXPLAIN.", manual: true, kinds: XML_KIND },
  { id: "DB.REDUNDANT_INDEX", category: "performance", severity: "low", confidence: "high", title: "Index is a left prefix of another index", explanation: "A composite index (a, b) already serves lookups on (a); the extra index only slows writes and uses space.", recommendation: "Drop the redundant index, or extend it into the composite index the queries need.", kinds: XML_KIND },
  { id: "DB.COLUMN_TYPE_CHOICE", category: "database", severity: "medium", confidence: "medium", title: "Column type does not fit the data it stores", explanation: "Prices in float/varchar lose precision; dates stored as text cannot be compared, sorted or range-filtered with an index.", recommendation: "Use decimal with explicit precision/scale for money and quantities, and date/datetime/timestamp for dates.", manual: true, kinds: XML_KIND },
  { id: "DB.IDENTITY_SIGNED", category: "database", severity: "low", confidence: "medium", title: "Identity column not unsigned", explanation: "Signed identity columns halve the ID range and mismatch core FKs (unsigned).", recommendation: "Set unsigned=\"true\" on identity int columns.", kinds: XML_KIND }
]);

/** Primary keys of core tables most often referenced by custom foreign keys (Magento 2.4 db_schema.xml). */
const CORE_KEY_TYPES: Array<[string, { type: string; unsigned: boolean }]> = [
  ["catalog_product_entity.entity_id", { type: "int", unsigned: true }],
  ["catalog_category_entity.entity_id", { type: "int", unsigned: true }],
  ["customer_entity.entity_id", { type: "int", unsigned: true }],
  ["sales_order.entity_id", { type: "int", unsigned: true }],
  ["quote.entity_id", { type: "int", unsigned: true }],
  ["store.store_id", { type: "smallint", unsigned: true }],
  ["store_website.website_id", { type: "smallint", unsigned: true }]
];

function analyzeDbSchema({ root, add, dup, facts }: XmlScan): void {
  const tables = new Map<string, number>();
  // Column types of every table in this file, plus well-known core keys, for FK type checks.
  const colTypes = new Map<string, { type: string; unsigned: boolean }>(CORE_KEY_TYPES);
  for (const table of childrenNamed(root, "table")) {
    for (const c of childrenNamed(table, "column")) {
      const t = c.attrs["xsi:type"];
      if (t) colTypes.set(`${table.attrs.name}.${c.attrs.name}`, { type: t, unsigned: c.attrs.unsigned === "true" });
    }
  }
  for (const table of childrenNamed(root, "table")) {
    const tname = table.attrs.name ?? "";
    dup(tables, tname, table.line, `table ${tname}`);
    if (table.attrs.disabled === "true") add("DB.DESTRUCTIVE_CHANGE", table.line, { title: `Table ${tname} disabled (will be dropped)` });
    const isNewTable = table.children.some(c => c.name === "constraint" || c.name === "column");
    if (isNewTable && !table.attrs.comment) add("DB.TABLE_COMMENT", table.line, { title: `Table ${tname} has no comment` });
    const cols = new Map<string, number>();
    const refs = new Map<string, number>();
    const info = { name: tname, line: table.line, columns: [] as string[], indexes: [] as string[], constraints: [] as string[] };
    let hasPk = false;
    for (const c of table.children) {
      if (c.name === "column") {
        const cname = c.attrs.name ?? "";
        dup(cols, cname, c.line, `column ${tname}.${cname}`);
        info.columns.push(cname);
        const t = c.attrs["xsi:type"];
        if (c.attrs.disabled === "true") add("DB.DESTRUCTIVE_CHANGE", c.line, { title: `Column ${tname}.${cname} disabled (will be dropped)` });
        else if (!t) add("DB.COLUMN_DEFINITION", c.line, { title: `Column ${tname}.${cname} has no xsi:type` });
        else if (t === "varchar" && !c.attrs.length) add("DB.COLUMN_DEFINITION", c.line, { severity: "low", title: `varchar ${tname}.${cname} without length (defaults to 255)` });
        else if (t === "decimal" && (!c.attrs.precision || !c.attrs.scale)) add("DB.COLUMN_DEFINITION", c.line, { title: `decimal ${tname}.${cname} without precision/scale` });
        if (c.attrs.identity === "true" && /int$/.test(t ?? "") && c.attrs.unsigned !== "true") add("DB.IDENTITY_SIGNED", c.line, { title: `Identity ${tname}.${cname} is signed` });
      } else if (c.name === "constraint") {
        const ref = c.attrs.referenceId ?? "";
        dup(refs, ref, c.line, `constraint ${ref}`);
        info.constraints.push(ref);
        if (c.attrs["xsi:type"] === "primary") hasPk = true;
        if (c.attrs["xsi:type"] === "foreign" && !c.attrs.onDelete) add("DB.FK_ON_DELETE", c.line, { title: `Foreign key ${ref} without onDelete` });
        if (c.attrs.disabled === "true") add("DB.DESTRUCTIVE_CHANGE", c.line, { title: `Constraint ${ref} disabled (will be dropped)` });
      } else if (c.name === "index") {
        const ref = c.attrs.referenceId ?? "";
        dup(refs, ref, c.line, `index ${ref}`);
        info.indexes.push(ref);
        if (c.attrs.disabled === "true") add("DB.DESTRUCTIVE_CHANGE", c.line, { title: `Index ${ref} disabled (will be dropped)` });
      }
    }
    // Index-level checks: FK types, lookup columns without index, redundant prefixes, type choices.
    const keyCols = (el: XmlElement) => childrenNamed(el, "column").map(x => x.attrs.name ?? "");
    const keys: Array<{ ref: string; cols: string[]; line: number; kind: string }> = [];
    for (const c of table.children) {
      if (c.attrs.disabled === "true") continue;
      if (c.name === "index" && c.attrs.indexType !== "fulltext") keys.push({ ref: c.attrs.referenceId ?? "", cols: keyCols(c), line: c.line, kind: "index" });
      if (c.name === "constraint" && (c.attrs["xsi:type"] === "primary" || c.attrs["xsi:type"] === "unique")) keys.push({ ref: c.attrs.referenceId ?? "", cols: keyCols(c), line: c.line, kind: c.attrs["xsi:type"] });
      if (c.name === "constraint" && c.attrs["xsi:type"] === "foreign" && c.attrs.column) {
        keys.push({ ref: c.attrs.referenceId ?? "", cols: [c.attrs.column], line: c.line, kind: "foreign" });
        const own = colTypes.get(`${tname}.${c.attrs.column}`);
        const other = colTypes.get(`${c.attrs.referenceTable}.${c.attrs.referenceColumn}`);
        if (own && other && (own.type !== other.type || (/int$/.test(own.type) && own.unsigned !== other.unsigned))) {
          add("DB.FK_TYPE_MISMATCH", c.line, { title: `FK ${tname}.${c.attrs.column} (${own.type}${own.unsigned ? " unsigned" : ""}) → ${c.attrs.referenceTable}.${c.attrs.referenceColumn} (${other.type}${other.unsigned ? " unsigned" : ""})` });
        }
      }
    }
    for (const k of keys) {
      if (k.kind !== "index" || !k.cols.length) continue;
      const wider = keys.find(o => o !== k && o.kind !== "foreign" && o.cols.length >= k.cols.length && k.cols.every((col, i) => o.cols[i] === col) && (o.cols.length > k.cols.length || o.kind !== "index" || o.line < k.line));
      if (wider) add("DB.REDUNDANT_INDEX", k.line, { title: `Index ${k.ref} (${k.cols.join(", ")}) is covered by ${wider.ref} (${wider.cols.join(", ")})` });
    }
    for (const c of childrenNamed(table, "column")) {
      const cname = c.attrs.name ?? "";
      const t = c.attrs["xsi:type"] ?? "";
      if (!t || c.attrs.disabled === "true") continue;
      if (/(^|_)id$/.test(cname) && cname !== "id" && c.attrs.identity !== "true" && !/(_idx|_tmp|_cl|_replica)$|_index_/.test(tname) && !keys.some(k => k.cols.includes(cname))) {
        add("DB.LOOKUP_COLUMN_NO_INDEX", c.line, { title: `Column ${tname}.${cname} has no index or foreign key` });
      }
      if (/(^|_)(price|amount|total|subtotal|cost|tax|discount|fee|balance|qty)$/.test(cname) && /^(float|double|varchar|text|mediumtext|longtext)$/.test(t)) {
        add("DB.COLUMN_TYPE_CHOICE", c.line, { title: `${tname}.${cname} stores money/quantity as ${t}` });
      } else if (/(_at|_date|^date)$/.test(cname) && /^(varchar|text|mediumtext|longtext)$/.test(t)) {
        add("DB.COLUMN_TYPE_CHOICE", c.line, { title: `${tname}.${cname} stores a date as ${t}` });
      }
    }
    // A table node that only adds columns to a core table doesn't need its own PK.
    if (!hasPk && isNewTable && !/^(catalog_|sales_|quote|customer_|cms_|store|eav_|cataloginventory_|inventory_)/.test(tname)) add("DB.NO_PRIMARY_KEY", table.line, { title: `Table ${tname} has no primary key` });
    facts.tables.push(info);
  }
}

export const dbSchemaHook: XmlTopicHook = { type: "db_schema", run: analyzeDbSchema };
