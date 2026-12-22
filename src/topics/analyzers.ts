/**
 * Rules contributed by topic folders, run by the PHP and XML analyzers.
 * Add a topic's rule modules here when it has its own rules.
 */
import type { PatternRule } from "../analyzers/rule-engine.js";
import type { GqlTopicHook, PhpTopicHook, TextTopicHook, XmlTopicHook } from "../analyzers/topic-hooks.js";
import { databasePatternRules, databasePhpChecks } from "./database/php-rules.js";
import { dbSchemaHook } from "./database/schema-rules.js";
import { catalogEavPatternRules, catalogEavPhpChecks } from "./catalog-eav/php-rules.js";
import { apiPatternRules, apiPhpChecks } from "./api/php-rules.js";
import { diQueryLimitsHook, gqlSchemaHook } from "./api/schema-rules.js";
import { performancePatternRules, performancePhpChecks } from "./performance/php-rules.js";
import { diHotPluginHook, layoutPerfHook } from "./performance/xml-rules.js";
import { securityPatternRules, securityPhpChecks } from "./security/php-rules.js";
import { cspConfigHook, cspWhitelistHook, uiHtmlCellHook, webapiResourceHook } from "./security/xml-rules.js";
import { emailPatternRules } from "./security/email-rules.js";
import { templatePatternRules, templateTopicHook } from "./frontend/template-rules.js";
import { jsPatternRules, jsTopicHook } from "./frontend/js-rules.js";
import { styleTopicHook } from "./frontend/style-rules.js";
import { layoutFrontendHook } from "./frontend/xml-rules.js";
import { emailSendingChecks, emailStructureHook } from "./frontend/email-rules.js";

/** Line/pattern rules for PHP and PHTML. */
export const PHP_TOPIC_PATTERN_RULES: PatternRule[] = [...databasePatternRules, ...catalogEavPatternRules, ...apiPatternRules, ...performancePatternRules, ...securityPatternRules];

/** Structural PHP checks (loops, functions, class). */
export const PHP_TOPIC_HOOKS: PhpTopicHook[] = [databasePhpChecks, catalogEavPhpChecks, apiPhpChecks, performancePhpChecks, securityPhpChecks, emailSendingChecks];

/** Checks per Magento XML file type. */
export const XML_TOPIC_HOOKS: XmlTopicHook[] = [dbSchemaHook, diQueryLimitsHook, diHotPluginHook, layoutPerfHook, cspConfigHook, cspWhitelistHook, uiHtmlCellHook, webapiResourceHook, layoutFrontendHook];

/** Checks for GraphQL schema files (schema.graphqls). */
export const GQL_TOPIC_HOOKS: GqlTopicHook[] = [gqlSchemaHook];

/** Rules for transactional email templates (view/<area>/email/*.html). */
export const EMAIL_TOPIC_PATTERN_RULES: PatternRule[] = [...emailPatternRules];

/** Whole-file checks for email templates. */
export const EMAIL_TOPIC_HOOKS: TextTopicHook[] = [emailStructureHook];

/** Pattern rules and whole-file checks for PHTML and Knockout/HTML templates (template part, not PHP). */
export const TEMPLATE_TOPIC_PATTERN_RULES: PatternRule[] = [...templatePatternRules];
export const TEMPLATE_TOPIC_HOOKS: TextTopicHook[] = [templateTopicHook];

/** Pattern rules and whole-file checks for JavaScript and requirejs-config.js. */
export const JS_TOPIC_PATTERN_RULES: PatternRule[] = [...jsPatternRules];
export const JS_TOPIC_HOOKS: TextTopicHook[] = [jsTopicHook];

/** Whole-file checks for LESS/CSS. */
export const STYLE_TOPIC_HOOKS: TextTopicHook[] = [styleTopicHook];
