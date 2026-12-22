/**
 * Review topics: focused reviews such as "check only the database queries".
 *
 * Each topic is one folder, src/topics/<id>/, holding its definition (index.ts),
 * its mandatory checks and its own rules. To add a topic: create the folder,
 * export its ReviewTopic from index.ts, list it in TOPICS below and, if it has
 * rules, register them in src/topics/analyzers.ts.
 */
import { RULE_REGISTRY } from "../analyzers/types.js";
import { CHECKLIST } from "../checklist/catalog.js";
import type { ReviewTopic } from "./types.js";
import { databaseTopic } from "./database/index.js";
import { catalogEavTopic } from "./catalog-eav/index.js";
import { apiTopic } from "./api/index.js";
import { performanceTopic } from "./performance/index.js";
import { securityTopic } from "./security/index.js";
import { frontendTopic } from "./frontend/index.js";

export type { ReviewTopic, TopicCheck } from "./types.js";

export const TOPICS: ReviewTopic[] = [databaseTopic, catalogEavTopic, apiTopic, performanceTopic, securityTopic, frontendTopic];

export const TOPIC_IDS = TOPICS.map(t => t.id) as [string, ...string[]];

export function findTopic(key: string | undefined): ReviewTopic | undefined {
  if (!key) return undefined;
  const k = key.trim().toLowerCase();
  return TOPICS.find(t => t.id === k || t.aliases.includes(k));
}

const ruleCache = new Map<string, Set<string>>();

/** Every rule id that belongs to the topic. */
export function topicRules(topic: ReviewTopic): Set<string> {
  const hit = ruleCache.get(topic.id);
  if (hit && hit.size) return hit;
  const ids = new Set<string>(topic.extraRules);
  for (const c of topic.checks) for (const r of c.rules) ids.add(r);
  for (const c of CHECKLIST) if (topic.categories.includes(c.id)) for (const i of c.items) for (const r of i.rules) ids.add(r);
  for (const r of RULE_REGISTRY.values()) if (topic.ruleCategories.includes(r.category)) ids.add(r.id);
  ruleCache.set(topic.id, ids);
  return ids;
}

/** Topics whose checks must be answered for a review: the focus topic, or every full-review topic that applies. */
export function mandatoryTopics(kinds: Iterable<string>, focus?: ReviewTopic, facets: Iterable<string> = []): ReviewTopic[] {
  const set = new Set(kinds);
  const has = new Set(facets);
  const applies = (t: ReviewTopic) => t.kinds.some(k => set.has(k));
  if (focus) return applies(focus) ? [focus] : [];
  return TOPICS.filter(t => t.inFullReview && applies(t) && (!t.fullReviewFacets || t.fullReviewFacets.some(f => has.has(f))));
}

/** Rule ids referenced by topics that are not registered (used by tests). */
export function unknownTopicRuleRefs(): string[] {
  return [...new Set(TOPICS.flatMap(t => [...t.extraRules, ...t.checks.flatMap(c => c.rules)]))].filter(r => !RULE_REGISTRY.has(r));
}

export function renderTopics(): string {
  const out = ["# Review topics", "", "Pass `topic` to review_path, review_git_diff or review_file for a focused review: only that topic's rules, checklist and mandatory checks are reported.", ""];
  for (const t of TOPICS) {
    out.push(`## \`${t.id}\` — ${t.title}`, "", t.description, "", `- Asked as: ${t.aliases.join(", ")}`, `- ${t.categories.length ? `Checklist categories: ${t.categories.join(", ")} · ` : ""}${topicRules(t).size} rules · skills: ${t.skills.join(", ")}`, `- Mandatory checks (${t.checks.length}${t.inFullReview ? (t.fullReviewFacets ? `, also in full reviews that touch ${t.fullReviewFacets.join("/")} code` : ", also in every full review") : ""}): ${t.checks.map(c => `${c.id} ${c.text}`).join("; ")}`, "");
  }
  return out.join("\n").trimEnd() + "\n";
}
