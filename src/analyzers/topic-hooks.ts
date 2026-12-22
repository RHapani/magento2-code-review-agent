/**
 * Extension points that let each review topic (src/topics/<topic>/) add its own
 * rules to the PHP and XML analyzers without editing them.
 */
import type { Block } from "./source.js";
import type { Texts } from "./rule-engine.js";
import type { FileContext, ReviewFinding } from "./types.js";
import type { XmlElement } from "./xml/parser.js";

/** Everything the PHP analyzer already computed for one file. */
export interface PhpScan {
  t: Texts;
  ctx: FileContext;
  bare: string;
  raw: string;
  starts: number[];
  lines: string[];
  fns: Block[];
  loops: Array<[number, number]>;
  isPhpFile: boolean;
  isClassFile: boolean;
  isTest: boolean;
  classDecl: RegExpExecArray | null;
  path: string;
  at: (line: number) => string;
  /** `${ruleId}:${line}` keys already reported for loop rules. */
  seen: Set<string>;
}

export type PhpTopicHook = (scan: PhpScan) => ReviewFinding[];

/** Helpers the XML analyzer hands to a topic for one file. */
export interface XmlScan {
  root: XmlElement;
  /** Project-relative file path. */
  path: string;
  add: (ruleId: string, line: number, overrides?: Partial<ReviewFinding>) => void;
  dup: (seen: Map<string, number>, key: string, line: number, what: string) => void;
  /** Facts for cross-file checks (tables of db_schema.xml, ...). */
  facts: { tables: Array<{ name: string; line: number; columns: string[]; indexes: string[]; constraints: string[] }> };
}

/** A topic's checks for one Magento XML file type (e.g. db_schema). */
export interface XmlTopicHook {
  type: string;
  run: (scan: XmlScan) => void;
}

/** What the GraphQL schema analyzer hands to a topic for one schema.graphqls file. */
export interface GqlScan {
  source: string;
  /** Source with comments and strings masked. */
  code: string;
  starts: number[];
  at: (line: number) => string;
  ctx: FileContext;
}

export type GqlTopicHook = (scan: GqlScan) => ReviewFinding[];

/** A topic's whole-file check for JS, LESS/CSS or template files (masked texts + context). */
export type TextTopicHook = (t: Texts, ctx: FileContext) => ReviewFinding[];
