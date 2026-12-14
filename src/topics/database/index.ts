/**
 * Database topic: query optimization, indexes and keys, db_schema.xml.
 *
 * Everything database-specific lives in this folder:
 *   - index.ts        the topic definition (aliases, checklist categories, skills, ...)
 *   - checks.ts       the mandatory checks DB01–DB21
 *   - php-rules.ts    PHP/PHTML rules (queries, loops, N+1, columns, EAV, pagination, COUNT, plugins)
 *   - schema-rules.ts db_schema.xml rules (keys, indexes, column types)
 * Skill: skills/magento-database-performance/.
 */
import type { ReviewTopic } from "../types.js";
import { DB_QUERY_CHECKS } from "./checks.js";

export const databaseTopic: ReviewTopic = {
  id: "database",
  title: "Database queries and schema",
  aliases: ["db", "database", "sql", "query", "queries", "db performance", "database performance", "query optimization", "indexes", "db_schema", "collections", "n+1"],
  description: "Query optimization (loops, N+1, columns, EAV, joins, pagination, COUNT, reuse), indexes and keys, db_schema.xml, setup patches, and database work in templates, plugins, observers and cart/checkout.",
  categories: ["C04", "C27"],
  ruleCategories: ["database"],
  extraRules: [],
  checks: DB_QUERY_CHECKS,
  label: "Database query checks",
  icon: "🛢️",
  inFullReview: true,
  kinds: ["php", "phtml", "xml", "graphqls"],
  runners: [],
  skills: ["magento-database-performance", "magento-database", "magento-performance"]
};
