/**
 * Product collection and EAV topic: attribute loading, product/category/child
 * loads per item, media gallery, stock and price per product, pagination,
 * SKU lookups, index tables, custom attribute models and EAV joins.
 *
 * Files in this folder:
 *   - index.ts      the topic definition
 *   - checks.ts     mandatory checks EAV01–EAV16
 *   - php-rules.ts  PHP/PHTML rules specific to product collections and EAV
 * Shared database rules are reused by name from src/topics/database/.
 * Skill: skills/magento-performance/ (references/product-collections-and-eav.md).
 */
import type { ReviewTopic } from "../types.js";
import { EAV_CHECKS } from "./checks.js";

export const catalogEavTopic: ReviewTopic = {
  id: "catalog-eav",
  title: "Product collections and EAV",
  aliases: ["eav", "catalog-eav", "product collection", "product collections", "collection", "attributes", "product attributes", "plp", "category page", "product listing", "catalog performance", "configurable children"],
  description: "Product and category collections, EAV attribute loading, per-product loads of categories, children, media, stock and prices, pagination, getSize(), SKU lookups, index tables, custom attribute models and EAV joins.",
  categories: [],
  ruleCategories: [],
  extraRules: [],
  checks: EAV_CHECKS,
  label: "Product collection and EAV checks",
  icon: "🗂️",
  inFullReview: true,
  fullReviewFacets: ["catalog"],
  kinds: ["php", "phtml", "xml"],
  runners: [],
  skills: ["magento-performance"]
};
