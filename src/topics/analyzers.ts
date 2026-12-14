/**
 * Rules contributed by topic folders, run by the PHP and XML analyzers.
 * Add a topic's rule modules here when it has its own rules.
 */
import type { PatternRule } from "../analyzers/rule-engine.js";
import type { GqlTopicHook, PhpTopicHook, XmlTopicHook } from "../analyzers/topic-hooks.js";
import { databasePatternRules, databasePhpChecks } from "./database/php-rules.js";
import { dbSchemaHook } from "./database/schema-rules.js";
import { catalogEavPatternRules, catalogEavPhpChecks } from "./catalog-eav/php-rules.js";
import { apiPatternRules, apiPhpChecks } from "./api/php-rules.js";
import { diQueryLimitsHook, gqlSchemaHook } from "./api/schema-rules.js";

/** Line/pattern rules for PHP and PHTML. */
export const PHP_TOPIC_PATTERN_RULES: PatternRule[] = [...databasePatternRules, ...catalogEavPatternRules, ...apiPatternRules];

/** Structural PHP checks (loops, functions, class). */
export const PHP_TOPIC_HOOKS: PhpTopicHook[] = [databasePhpChecks, catalogEavPhpChecks, apiPhpChecks];

/** Checks per Magento XML file type. */
export const XML_TOPIC_HOOKS: XmlTopicHook[] = [dbSchemaHook, diQueryLimitsHook];

/** Checks for GraphQL schema files (schema.graphqls). */
export const GQL_TOPIC_HOOKS: GqlTopicHook[] = [gqlSchemaHook];
