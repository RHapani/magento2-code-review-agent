/**
 * Shape of a review topic. Each topic lives in its own folder under src/topics/<id>/.
 */
import type { FileKind } from "../analyzers/types.js";
import type { RunnerName } from "../core/runners.js";

/** A mandatory check of a topic: every one needs a verdict before the report is rendered. */
export interface TopicCheck {
  id: string;
  text: string;
  /** Built-in rules that flag candidates for this check. Empty = verify by reading code. */
  rules: string[];
  /** What the reviewer must look for when no rule fires (or to confirm a rule hit). */
  verify: string;
}

export interface ReviewTopic {
  id: string;
  title: string;
  /** Words users write for this topic; agents map requests like "only DB performance" to it. */
  aliases: string[];
  description: string;
  /** Checklist categories (C01–C30) whose checks and rules belong to the topic. */
  categories: string[];
  /** Rule categories (RuleMeta.category) that belong to the topic. */
  ruleCategories: string[];
  /** Further rule ids that belong to the topic. */
  extraRules: string[];
  /** Mandatory checks: each needs a verdict before the report is rendered. */
  checks: TopicCheck[];
  /** Label and icon of the report summary line for the checks. */
  label: string;
  icon: string;
  /** Also require these checks in every full (unfocused) review that touches `kinds`. */
  inFullReview: boolean;
  /** With inFullReview: only when the scope contains one of these facets (e.g. "catalog"). */
  fullReviewFacets?: string[];
  /** File kinds the topic applies to. */
  kinds: FileKind[];
  /** External analyzers run by default in a focused review of a module or diff. */
  runners: RunnerName[];
  /** Skills with the topic's review guidance. */
  skills: string[];
}

