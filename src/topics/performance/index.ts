/**
 * Performance topic: the full performance checklist (PERF-DB, PERF-EAV,
 * PERF-IDX, PERF-CACHE, PERF-PLG, PERF-OBJ, PERF-EXT, PERF-GQL, PERF-FE,
 * PERF-OPS).
 *
 * Files in this folder:
 *   - index.ts      the topic definition
 *   - checks.ts     mandatory checks PERF-DB-001 … PERF-OPS-005 (74)
 *   - php-rules.ts  PHP/PHTML rules no other topic covers
 *   - xml-rules.ts  di.xml (hot plugins) and layout (ESI ttl, head scripts) rules
 * Shared rules are reused by name from the database, catalog-eav and api topics.
 * Skill: skills/magento-performance/ (references/performance-checklist.md).
 */
import type { ReviewTopic } from "../types.js";
import { PERF_CHECKS } from "./checks.js";

export const performanceTopic: ReviewTopic = {
  id: "performance",
  title: "Performance (full checklist)",
  aliases: ["performance", "perf", "speed", "slow", "page speed", "performance review", "performance audit", "cache", "caching", "fpc", "full page cache", "indexers", "frontend performance"],
  description: "Queries and collections, EAV, indexers and mview, full page/block/app cache, plugins and observers on hot paths, object creation and memory, external calls, GraphQL/REST, frontend assets and operational settings.",
  categories: ["C04", "C22", "C28"],
  ruleCategories: ["performance", "cache"],
  extraRules: [],
  checks: PERF_CHECKS,
  label: "Performance checks",
  icon: "⚡",
  inFullReview: false,
  kinds: ["php", "phtml", "xml", "graphqls", "js", "requirejs-config", "less", "css", "html"],
  runners: [],
  skills: ["magento-performance"]
};
