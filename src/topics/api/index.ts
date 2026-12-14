/**
 * API topic (REST / GraphQL): response size, pagination, resolvers and
 * batching, nesting limits, validation, auth, rate limits, data exposure,
 * payload logging, status codes, timeouts and retries.
 *
 * Files in this folder:
 *   - index.ts         the topic definition
 *   - checks.ts        mandatory checks API01–API21
 *   - php-rules.ts     resolver, service and outbound integration rules
 *   - schema-rules.ts  schema.graphqls and di.xml (query limits) rules
 * Shared database/EAV rules are reused by name.
 * Skill: skills/magento-api-review/ (references/api-performance.md).
 */
import type { ReviewTopic } from "../types.js";
import { API_CHECKS } from "./checks.js";

export const apiTopic: ReviewTopic = {
  id: "api",
  title: "API performance and safety (REST / GraphQL)",
  aliases: ["api", "apis", "rest", "rest api", "graphql", "graphql api", "webapi", "web api", "api performance", "resolver", "resolvers", "integration", "integrations", "headless"],
  description: "REST and GraphQL endpoints and outbound integrations: response fields, pagination, collections, N+1 and batch resolvers, nesting limits, external calls per product, validation, auth, rate limiting, data exposure, payload logging, status codes, timeouts and retries.",
  categories: ["C10", "C15"],
  ruleCategories: [],
  extraRules: [],
  checks: API_CHECKS,
  label: "API checks",
  icon: "🔌",
  inFullReview: true,
  fullReviewFacets: ["api", "graphql", "integration"],
  kinds: ["php", "xml", "graphqls"],
  runners: [],
  skills: ["magento-api-review"]
};
