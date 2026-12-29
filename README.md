# Magento 2 Code Review Agent (MCP)

[![npm](https://img.shields.io/npm/v/magento2-code-review-agent.svg)](https://www.npmjs.com/package/magento2-code-review-agent)
[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)
[![MCP](https://img.shields.io/badge/MCP-stdio-blue.svg)](https://modelcontextprotocol.io)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-orange.svg)](.claude-plugin/plugin.json)
[![Cursor plugin](https://img.shields.io/badge/Cursor-plugin-black.svg)](.cursor-plugin/plugin.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A local, **read-only** code reviewer for **Magento 2 and Adobe Commerce**, built as an
[MCP](https://modelcontextprotocol.io) server plus a set of review skills for **Claude Code** and **Cursor**.

Point it at a whole project, one module, a theme, a single file or just the lines you changed in Git.
It parses the code, runs 404 Magento-aware rules and your installed analyzers, maps every result to a
30-category, 762-check review checklist, and hands your AI agent verified evidence. The agent then
confirms each finding in the code and answers in one fixed, easy-to-read report.

> **The question it answers:** *"Is this Magento code safe, correct and ready for production, and what
> do we fix first?"*

---

## Contents

- [Why use it](#why-use-it)
- [How a review works](#how-a-review-works)
- [Requirements](#requirements)
- [Install](#install)
  - [Claude Code](#claude-code)
  - [Cursor](#cursor)
  - [Any other MCP client](#any-other-mcp-client)
- [Quick start](#quick-start)
- [How the project root is chosen](#how-the-project-root-is-chosen)
- [Configuration](#configuration)
- [External analyzers (optional)](#external-analyzers-optional)
- [Tools](#tools)
- [Resources and prompt](#resources-and-prompt)
- [Skills and the Cursor rule](#skills-and-the-cursor-rule)
- [Example](#example)
- [The review report](#the-review-report)
- [Checklist coverage](#checklist-coverage)
- [Safety and privacy](#safety-and-privacy)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)
- [Check which version is running](#check-which-version-is-running)
- [Development](#development)
- [License](#license)

---

## Why use it

A general-purpose AI agent can read PHP, but it does not know Magento's rules by heart, it reads XML
as plain text, and every review it writes looks different. A linter such as `phpcs` knows the coding
standard, but it cannot tell whether a plugin targets a class that exists, whether an ACL resource is
defined anywhere, or whether a template belongs to a Hyvä theme. This server sits between the two:

| | What it brings |
|---|---|
| **Magento knowledge** | 404 built-in rules for PHP, phtml, Magento XML, JavaScript/RequireJS, Hyvä/Alpine.js, LESS/CSS, GraphQL, `composer.json` and infrastructure files (Dockerfile, compose, CI workflows, shell, nginx, `.htaccess`). |
| **Cross-file checks** | Resolves classes through PSR-4 (app/code, `vendor/composer/autoload_psr4.php`, root `composer.json`) and checks plugins, preferences, observers, routes/frontName conflicts, ACL references, the `db_schema` whitelist, layout templates, RequireJS maps, theme overrides, indexers/mview and queues across the whole project. |
| **Real XML validation** | Magento XML is parsed with line numbers for 30 file types, and validated against the real XSDs from `vendor/magento` (through `xmllint`, or PHP ext-dom when `xmllint` is missing). It is never judged as plain text. |
| **Stack awareness** | Detects Hyvä, Luma, Breeze or PWA Studio per theme and per file, plus MSI. Hyvä code is never held to RequireJS or Knockout rules. |
| **Change review** | Reviews only the lines you added or changed, against a branch, staged, or in the working tree. |
| **One report format** | Every review ends in the same four sections: Review Findings, Overall Assessment, Roadmap Recommendations and Next Steps. |
| **Stays local** | No LLM API calls, no edits, no network access of its own. Secret files are never opened. |

**What it is not:** the rules flag *candidates*. Pattern-based results are marked "(verify manually)",
and the agent is told to confirm every finding in the code before it reports it. Business logic,
checkout flows and MSI salability are covered by AI-guided checklist items, not by rules.

---

## How a review works

```text
  You: "Review app/code/Acme/Checkout"
        │
        ▼
  1. Evidence   review_path / review_git_diff / review_file      (one MCP call)
                ├─ project context: edition, version, frontend stack, MSI
                ├─ built-in rules + cross-file checks, grouped per file with the evidence line
                ├─ external analyzers (phpcs, phpstan, phpmd, eslint, stylelint, php -l, XSD)
                └─ the AI-guided checklist items relevant to the files in scope
        │
        ▼
  2. Verify     the agent opens each flagged file and confirms or drops the finding
        │
        ▼
  3. Report     format_review_report → 4-section Markdown, sorted by severity,
                duplicates merged, review time, closing footer, plus a PDF copy
```

The skills and the Cursor rule tell the agent to follow exactly these three steps, with one evidence
call per review.

---

## Requirements

| Need | Why |
|---|---|
| **Node.js 20 or later** on your `PATH` | Runs the server. |
| A Magento 2 / Adobe Commerce project | The server looks for `bin/magento` or `app/etc/di.xml` to find its root. |
| *(optional)* `php`, `phpcs` + Magento2 standard, `phpstan`, `phpmd`, `eslint`, `stylelint`, `composer`, `xmllint` | Deeper checks. A missing tool is reported as **not installed**, never as passed. See [External analyzers](#external-analyzers-optional). |
| *(optional)* `vendor/` installed | Lets the server verify references to Magento core classes and find the XSDs for XML validation. |

The plugins run `server/magento-review-mcp.mjs`, a single prebuilt file with every dependency
bundled in, so installing the plugin needs **no `npm install` and no build step**.

---

## Install

### Claude Code

The repository root is a Claude Code plugin. Its marketplace is called `magento2-review-tools`, and
the MCP server inside it is called `magento-review`.

**From a Git repository** (best for a team):

```text
/plugin marketplace add <owner>/<repo>
/plugin install magento2-code-review-agent@magento2-review-tools
```

On Claude Code 2.1.275 or later both steps fit in one command:

```text
/plugin install magento2-code-review-agent --marketplace <owner>/<repo>
```

For a Git host other than GitHub, pass the full Git URL to `/plugin marketplace add`.

**From a folder on your machine:**

```bash
claude plugin marketplace add /path/to/magento2-code-review-agent
claude plugin install magento2-code-review-agent@magento2-review-tools
```

A marketplace added from a local path loads the plugin in place, so your edits apply at the next
session start or after `/reload-plugins`.

**Just try it for one session**, without installing:

```bash
claude --plugin-dir /path/to/magento2-code-review-agent
```

**Check it is running:** start Claude Code in your Magento project root and run `/mcp`. The server
appears as `plugin:magento2-code-review-agent:magento-review`. Claude Code asks you to trust the
project folder before a plugin MCP server starts there. The plugin passes the folder Claude Code was
started in to the server as `MAGENTO_PROJECT_ROOT`.

### Cursor

**Option A: as a Cursor plugin** (MCP server, skills and rule together)

1. Copy the plugin into Cursor's local plugin folder. Cursor does not follow symlinks that point
   outside that folder, so copy the files rather than linking them:

   ```bash
   DEST=~/.cursor/plugins/local/magento2-code-review-agent
   mkdir -p "$DEST"
   cp -R .cursor-plugin skills rules server mcp.json README.md LICENSE "$DEST"/
   ```

2. Run **Developer: Reload Window**, or restart Cursor.
3. Open **Customize** and check that the `magento-review` MCP server, the skills and the
   `magento-review` rule are listed and turned on.

On a Cursor Enterprise plan an admin must first turn on **Allow local plugin imports** under
**Settings > Marketplace and plugins** in the dashboard. To share the plugin with a team, an admin can
import the Git repository as a team marketplace under **Dashboard > Plugins & MCPs**.

You do not need to set `MAGENTO_PROJECT_ROOT` for Cursor: the server asks Cursor for the open
workspace folder. See [How the project root is chosen](#how-the-project-root-is-chosen).

**Option B: per project, without the plugin**

Use this when local plugins are not allowed. Do not combine it with Option A, or Cursor starts the
server twice.

1. Create `.cursor/mcp.json` in the Magento project root:

   ```json
   {
     "mcpServers": {
       "magento-review": {
         "type": "stdio",
         "command": "node",
         "args": ["/absolute/path/to/magento2-code-review-agent/server/magento-review-mcp.mjs"]
       }
     }
   }
   ```

2. Copy the skills so Cursor's agent can use them:

   ```bash
   mkdir -p .cursor/skills
   cp -R /path/to/magento2-code-review-agent/skills/* .cursor/skills/
   ```

3. Optional: copy `rules/magento-review.mdc` to `.cursor/rules/`.

### Any other MCP client

The server is published on npm as
[`magento2-code-review-agent`](https://www.npmjs.com/package/magento2-code-review-agent) and speaks MCP
over stdio. Any client that accepts a `command` + `args` server entry can start it with `npx`:

```json
{
  "mcpServers": {
    "magento-review": {
      "command": "npx",
      "args": ["-y", "magento2-code-review-agent"],
      "env": {
        "MAGENTO_PROJECT_ROOT": "/absolute/path/to/your/magento/project"
      }
    }
  }
}
```

Or point `command: "node"` at `server/magento-review-mcp.mjs` from a clone of this repository.
Without the plugins you get the MCP tools, resources and the `magento_code_review` prompt, but not
the skills; the server still sends its review instructions to the client when it connects.

---

## Quick start

Open your Magento project and ask in plain words:

| You ask | What happens |
|---|---|
| "Review app/code/Acme/Checkout" | `review_path` on the module, with analyzers, then the report. |
| "Review my changes against origin/develop" | `review_git_diff` with `base: origin/develop`, findings limited to changed lines. |
| "Review my staged changes" | `review_git_diff` with `staged: true`. |
| "Check only the database queries of app/code/Acme/Checkout" | `review_path` with `topic: "database"`: only database findings, the C04/C27 checklist and the 21 database checks, in a database-only report. |
| "Security review of app/code/Acme/Payment" | The `magento-security` skill loads and focuses the review. |
| "Review app/design/frontend/Acme/hyva" | Frontend rules follow the detected stack (here Hyvä). |
| "Is this di.xml valid?" | `review_file` parses it and validates it against the XSD. |

Skills load on their own when a request matches. You can also call one by name, for example
`/magento2-code-review-agent:magento-code-review` in Claude Code, or use the `magento_code_review`
MCP prompt.

---

## How the project root is chosen

Every path the server reads must stay inside one Magento project root. The server finds that root in
this order, and **prints the root it used at the end of every tool result** as
`Project root used: <path> (from <source>)`.

| Order | Source shown | When it applies |
|---|---|---|
| 1 | `MAGENTO_PROJECT_ROOT` | The variable is set to an existing folder. A value with an unexpanded placeholder such as `${workspaceFolder}`, or one that does not exist, is ignored with a note on stderr. |
| 2 | `editor workspace` | The editor shares its workspace folders (MCP roots), as Cursor does. Re-read when the workspace changes. Never overrides 1 or 4. |
| 3 | `server folder` | The folder the server was started in is inside a Magento project. |
| 4 | `projectRoot argument` | The agent passes `projectRoot` (an absolute path) to any tool. Every tool except `format_review_report` accepts it. |
| 5 | `absolute path` | The agent passes an absolute `filePath` or `paths` entry outside the current root that is inside a Magento project; the root moves there. |
| – | `unresolved` | None of the above found a Magento project. The result says to call again with `projectRoot`. |

In each case the server walks up from the folder it was given to the nearest parent that holds
`bin/magento` or `app/etc/di.xml`, so opening `app/code/Acme` still reviews the whole project.

---

## Configuration

Set these in the MCP server's `env` only when you need to change a default.

| Variable | Default | Meaning |
|---|---|---|
| `MAGENTO_PROJECT_ROOT` | not set (see [above](#how-the-project-root-is-chosen)) | Magento project to review. The Claude Code plugin sets it to `${CLAUDE_PROJECT_DIR}`. |
| `MAGENTO_MAX_FILE_BYTES` | `500000` | Files larger than this are skipped; `review_file` returns an error for them. |
| `MAGENTO_RUNNER_TIMEOUT_MS` | `180000` (3 min) | Time limit for each external analyzer run. |
| `MAGENTO_REVIEW_PROFILE` | `standard` | Profile name, reported in `get_project_context`. |

---

## External analyzers (optional)

The built-in rules work with nothing but Node.js. When these tools are installed, the server also
runs them and folds their results into the same evidence, tagged with the tool name. Each is looked up
in the project first, then on your `PATH`. All of them run with `execFile` (no shell), with the
timeout above and a bounded output size.

| Runner | Looked up at | Runs on | If missing, install with |
|---|---|---|---|
| `phpcs` | `vendor/bin/phpcs`, `phpcs` | php, phtml | `composer require --dev magento/magento-coding-standard` |
| `phpstan` | `vendor/bin/phpstan`, `phpstan` | php | `composer require --dev phpstan/phpstan bitexpert/phpstan-magento` |
| `phpmd` | `vendor/bin/phpmd`, `phpmd` | php | `composer require --dev phpmd/phpmd` |
| `php-lint` | `php` | php, phtml | PHP on your `PATH` (`php -l`) |
| `eslint` | `node_modules/.bin/eslint`, `eslint` | js, requirejs-config | `npm i -D eslint` with Magento's config |
| `stylelint` | `node_modules/.bin/stylelint`, `stylelint` | less, css | `npm i -D stylelint` |
| `xmllint` | `xmllint`, else PHP with ext-dom | xml | `libxml2-utils`; needs Magento XSDs in `vendor/magento` or `lib/internal` |
| `composer-audit` | `vendor/bin/composer`, `composer`, `composer.phar` | whole project | Composer on your `PATH` |

**When they run by default:**

| Tool | Default runners |
|---|---|
| `review_path` on a module, theme or folder | phpcs, phpstan, phpmd, eslint, stylelint, php-lint, xmllint |
| `review_path` on the whole project (`.`) | none (pass `runners` to opt in) |
| `review_git_diff` | phpcs, phpstan, phpmd, eslint, stylelint, php-lint, xmllint, on the changed files |
| `run_static_analysis` | phpcs, phpstan, phpmd, eslint, composer-audit, php-lint, xmllint |

A runner with no matching files in scope is skipped at once. Pass `runners: []` to skip all of them.
Each runner reports one status: `ok`, `not-installed`, `failed`, `timeout` or `skipped`.

---

## Tools

Twenty-two tools: 13 for reviews and context, 9 for configuration lookups. Every tool except `format_review_report` also accepts an optional `projectRoot`.

### Review tools (start here)

| Tool | Use it for |
|---|---|
| `review_path` | A module (`app/code/Vendor/Module`), theme, folder, or the whole project (`.` = app/code, app/design, config and infrastructure files). |
| `review_git_diff` | Only what changed: working tree (default), staged, or against a base ref. |
| `review_file` | One file of any supported type. |
| `format_review_report` | Renders the final four-section report. Call it once, at the end. |

The three review tools return everything a review needs in one call: project context, frontend stack,
MSI, findings grouped per file with the evidence line, analyzer results and the relevant AI-guided
checklist items. There is no need to call the context tools first.

<details>
<summary><b><code>review_path</code> parameters</b></summary>

| Parameter | Default | Meaning |
|---|---|---|
| `paths` | `["."]` | Paths relative to the project root. |
| `runners` | see [defaults](#external-analyzers-optional) | External analyzers to run; `[]` skips them. |
| `checklist` | `true` | Append the AI-guided checks relevant to this scope. |
| `maxFiles` | `3000` | Upper limit on files walked (max 20000). |
| `includeVendor` | `false` | Also scan `vendor/` when a path includes it. |
| `maxFindings` | `300` | Findings to include, highest severity first (max 5000). |
| `format` | `markdown` | `markdown` evidence report, or `json` raw findings. |
| `topic` | none | Focused review of one [topic](#focused-reviews-by-topic), e.g. `database`. Only that topic's findings, checklist and mandatory checks are returned. |

</details>

<details>
<summary><b><code>review_git_diff</code> parameters</b></summary>

| Parameter | Default | Meaning |
|---|---|---|
| `base` | none | Base ref or range, e.g. `origin/develop` or `origin/main...HEAD`. Invalid refs are rejected. |
| `staged` | `false` | Review the index instead of the working tree. |
| `includeUntracked` | `true` | Include new, untracked files (working-tree mode only). |
| `onlyChangedLines` | `true` | Keep findings on added or changed lines and new files only. Set `false` to see everything in the changed files. |
| `paths` | `[]` | Limit to these paths. |
| `runners`, `checklist`, `maxFindings`, `format`, `topic` | as `review_path` | |

</details>

<details>
<summary><b><code>review_file</code> parameters</b></summary>

| Parameter | Default | Meaning |
|---|---|---|
| `filePath` | required | Path relative to the project root. |
| `projectChecks` | `true` | Also run cross-file checks for this file (class/plugin resolution, conflicts, ACL references). |
| `format` | `markdown` | `markdown` or `json`. |
| `topic` | none | Focused review of one topic, as in `review_path`. |

Supported: PHP, phtml, XML (di, events, routes, webapi, acl, db_schema, layout, ui_component, system,
crontab, queue and more), JS, `requirejs-config.js`, LESS/CSS, GraphQL schema, `composer.json`,
Dockerfile, compose, CI workflows, shell, nginx, `.htaccess`. Secret files are refused.

</details>

<details>
<summary><b><code>format_review_report</code> input</b></summary>

| Field | Meaning |
|---|---|
| `title`, `scope` | Optional report title (e.g. "Vendor_Module Review Report") and what was reviewed. |
| `findings[]` | Verified findings only: `severity` (`critical`, `high`, `medium`, `low`, `good`), `title`, `file`, `line`, `endLine`, `status` (`implemented`, `partial`, `missing`), `issue`, `impact`, `fix`. |
| `assessment` | `architecture`, `security`, `codeQuality`, `testCoverage`, `documentation`, `productionReadiness`, each a `rating` (`good`, `fair`, `weak`, `poor`, `not-assessed`) and a one-line `summary`. |
| `roadmap[]` | `priority` (`P0`–`P3`), `item`, `benefit`, optional `status`. |
| `nextSteps[]` | Actions in implementation order; the first 5 are shown. |
| `mandatoryChecks[]` | `id` and `status` (`pass`, `issue`, `not-applicable`) for every mandatory check the evidence listed: DB01–DB21 after any PHP, phtml or XML review, or the focus topic's checks. The report is refused while any id is missing. `databaseChecks` is accepted as an older name. |
| `pdf` | Also save the report as a PDF (default `true`). |

</details>

### Analysis and lookup tools

| Tool | What it returns |
|---|---|
| `run_static_analysis` | Only external analyzer results, for a tool set other than the defaults. Takes `tools`, `paths`, `phpstanLevel` (0–10), `maxFindings`, `format`. |
| `get_review_checklist` | The checklist, filtered by `category` (C01–C30, a number or part of the title such as "security" or "Hyvä"), `fileTypes` and `mode` (`automated`, `tool`, `ai`). |
| `list_review_topics` | The topics for focused reviews, the words users use for them, their checklist categories, rule counts and mandatory checks. |
| `list_review_rules` | Every built-in rule with id, severity, file types and the checklist items it covers; filter by `fileType`. |

### Configuration lookup tools

These answer everyday questions without a review, for example "which plugins run on `ProductRepository::save` in
adminhtml, and in what order?". They merge the XML of every enabled module, core and Composer packages included, in
Magento's load order, and give the file and line behind each answer. They run no PHP and need no database.

| Tool | What it answers |
|---|---|
| `resolve_di_preference` | Which class is injected for an interface or class, every competing preference, and areas where it differs. |
| `find_class_plugins` | Plugins on a class, inherited and disabled ones included. With `method`: the exact before/around/after order. |
| `resolve_virtual_type` | The real class behind a virtual type and its merged constructor arguments. |
| `trace_class_dependencies` | What is injected into a constructor, nested up to 5 levels, with circular dependencies. |
| `find_event_observers` | Observers of an event per area, in order, disabled ones included. |
| `find_route_conflicts` | frontNames claimed by two routes, and controllers overridden by another module. |
| `get_effective_config` | File-based value of a store configuration path and what it overrides. Admin (database) and `env.php` values are not read; sensitive values are hidden. |
| `find_layout_blocks` | Where layout XML declares, changes, moves or removes a block, across modules and themes. |
| `find_template_override` | Which `.phtml` file each theme really uses, and layout XML that swaps it. |

Most take an `area` (`global`, `frontend`, `adminhtml`, `webapi_rest`, `webapi_soap`, `graphql`, `crontab`; default
`frontend`). Without `vendor/` or `app/etc/config.php` they still answer, and `notes` says what is missing or estimated.

### Context tools

| Tool | What it returns |
|---|---|
| `get_server_info` | Running version, server file, Node.js version, project root and where it came from. |
| `detect_magento_project` | Edition hints, PHP constraints, Composer packages and project markers. Does not read `env.php`. |
| `get_project_context` | Project details plus frontend stack, review profile and checklist statistics. |
| `list_custom_modules` | Modules under `app/code` that contain `registration.php`. |
| `detect_frontend_stack` | Hyvä/Alpine.js, Luma (RequireJS/Knockout), Breeze or PWA Studio per theme, Hyvä version and MSI presence. |

---

## Resources and prompt

| URI / name | Content |
|---|---|
| `magento-review://checklist` | The full 30-category checklist as Markdown. |
| `magento-review://checklist/{C01..C30}` | One category. |
| `magento-review://rules` | The built-in rule catalogue. |
| Prompt `magento_code_review` | A full review of `target` (default: the whole project), with optional `focus` such as "security, MSI" or `topic` such as `database` for a topic-only review, answered in the standard report. |

---

## Skills and the Cursor rule

Skills are instructions that load when a request matches. `magento-code-review` is the main entry
point; the others focus a review on one area. Each keeps short reference notes in its `references/`
folder, checked against the Adobe Commerce and Hyvä documentation with the sources listed, and reads
them only when a review needs them.

| Skill | Focus |
|---|---|
| `magento-code-review` | **Start here.** Any review: project, module, folder, theme, file, or a diff. |
| `magento-review-report` | The fixed four-section final answer through `format_review_report`. |
| `magento-architecture` | Module boundaries, service contracts, DI, factories, proxies, preferences, virtual types, plugins, observers. |
| `magento-security` | Escaping and XSS, CSP, SQL from input, CSRF/form keys, admin ACL, web API access, file paths, SSRF, unserialize, and the full security checklist (`topic: "security"`, 107 checks). |
| `magento-performance` | Full page cache breakers, cache tags, private content, GraphQL cache, N+1 loads, unpaged collections, product collection and EAV loading (`topic: "catalog-eav"`, EAV01–EAV16), and the full performance checklist (`topic: "performance"`, 74 checks). |
| `magento-database-performance` | Database-only reviews (`topic: "database"`): the 21 checks DB01–DB21, queries, N+1, indexes, keys, column types. |
| `magento-database` | Declarative schema, whitelist, data and schema patches, query builder use. |
| `magento-api-review` | REST, SOAP and GraphQL: `webapi.xml` access, service interfaces, schema and resolvers, API performance and integrations (`topic: "api"`, API01–API21). |
| `magento-xml-review` | Magento XML parsed and validated against the real XSD. |
| `magento-frontend-review` | Per stack: Hyvä (Alpine.js, Tailwind, CSP), Luma (RequireJS, mixins, Knockout), templates and escaping, and the full frontend checklist (`topic: "frontend"`, 57 checks). |
| `magento-msi` | Source items vs salable quantity, reservations, stock and sales-channel resolution. |
| `magento-scalability` | Cron groups, locks, message queues and consumers, shared cache and sessions for multi-node setups. |
| `magento-testing` | Unit, integration and API functional tests, fixtures, MFTF. |
| `magento-devops-review` | Composer, `config.php`, production mode, build and deploy steps, infrastructure files. |

Cursor also gets `rules/magento-review.mdc`, applied in every chat. It tells the agent to make one
evidence call, verify findings in the code, judge frontend files by their own stack, never open
secret files, not edit during a review, and end with `format_review_report`.

---

## Example

A small module with a controller that builds SQL from `$_GET`. The agent calls
`review_path` with `paths: ["app/code/Acme/Demo"]`. The evidence it receives (trimmed):

```markdown
# Automated Review Evidence

**Scope:** app/code/Acme/Demo: 3 file(s)
**Project:** Magento (edition not determined) · **Frontend:** luma · **MSI:** not detected
**Files:** php 2 · xml 1

## Candidate findings (13 hits in 13 groups: 🟠 high 1 · 🟡 medium 3 · 🔵 low 9)

| # | Sev | Where | Rule · Finding | Evidence |
|---|-----|-------|----------------|----------|
| 1 | 🟠 | `app/code/Acme/Demo/Controller/Index/Index.php:12` | `MAGENTO.DB.SQL_INJECTION` SQL built with concatenated or interpolated variables (verify) | `...fetchAll("SELECT * FROM sales_order WHERE entity_id = " . $id);` |
| 3 | 🟡 | `app/code/Acme/Demo/Controller/Index/Index.php:10` | `MAGENTO.PHP.OBJECT_MANAGER` Direct ObjectManager usage detected (verify) | `$resource = ObjectManager::getInstance()->get(...);` |
| … | | | | |

> vendor/ not found: references to Magento core classes were not verified (only custom code).

Project root used: /var/www/magento (from server folder)
```

The agent opens each flagged file and confirms the candidates in the code: it raises the injection to
critical because the value comes straight from `$_GET`, merges related hits, notes what is done well,
rates all six assessment areas, and calls `format_review_report`. The user sees:

> # Acme_Demo Review Report
>
> **Scope:** app/code/Acme/Demo (3 files: 1 controller, registration.php, module.xml)
>
> **Legend:** 🔴 Critical · 🟠 High · 🟡 Medium · 🔵 Low · 🟢 Good
>
> ## 1. Review Findings
>
> ### 1. SQL injection in order lookup
>
> **Severity :** 🔴 Critical  
> **File :** `app/code/Acme/Demo/Controller/Index/Index.php:12`  
> **Issue / Gap :** Request value $id from $_GET is concatenated into a raw SQL query.  
> **Impact :** Any visitor can read other customers' orders or alter sales data.  
> **Recommended Fix :** Load the order through OrderRepositoryInterface, or use the select builder with a bound parameter.
>
> ### 2. Order data printed without escaping
>
> **Severity :** 🟠 High  
> **File :** `app/code/Acme/Demo/Controller/Index/Index.php:13`  
> **Issue / Gap :** The controller echoes increment_id straight to the response, with no escaping and no result object.  
> **Impact :** Bypasses layout, full page cache and response headers, and opens an XSS path if the value is ever user-controlled.  
> **Recommended Fix :** Return a Json or Page result object and escape the value in the template.
>
> ### 3. Controller accepts every HTTP method
>
> **Severity :** 🟡 Medium  
> **File :** `app/code/Acme/Demo/Controller/Index/Index.php:6`  
> **Issue / Gap :** The controller extends the deprecated Action class and implements neither HttpGetActionInterface nor HttpPostActionInterface.  
> **Impact :** The route answers any verb and relies on legacy behaviour removed from new code paths.  
> **Recommended Fix :** Implement HttpGetActionInterface and inject only the dependencies the action needs.
>
> ### 4. ObjectManager used directly
>
> **Severity :** 🟡 Medium  
> **File :** `app/code/Acme/Demo/Controller/Index/Index.php:10`  
> **Issue / Gap :** ObjectManager::getInstance() fetches ResourceConnection instead of constructor injection.  
> **Impact :** Hides dependencies, blocks DI preferences and plugins, and makes the class hard to test.  
> **Recommended Fix :** Inject the repository or ResourceConnection through the constructor.
>
> ### 5. Table name hard-coded in SQL
>
> **Severity :** 🔵 Low  
> **File :** `app/code/Acme/Demo/Controller/Index/Index.php:12`  
> **Issue / Gap :** The query names sales_order directly.  
> **Impact :** Breaks on installations that use a table prefix.  
> **Recommended Fix :** Resolve the name with $resource->getTableName('sales_order'), or drop raw SQL entirely.
>
> ### 6. Module has no tests or composer.json
>
> **Severity :** 🔵 Low  
> **File :** `app/code/Acme/Demo/registration.php`  
> **Issue / Gap :** Acme_Demo has a controller but no Test/ folder and no composer.json.  
> **Impact :** Regressions go unnoticed and dependencies are undocumented.  
> **Recommended Fix :** Add a composer.json (type magento2-module) and unit tests for the controller logic.
>
> ### 7. Module registration and module.xml are valid
>
> **Severity :** 🟢 Good  
> **File :** `app/code/Acme/Demo/etc/module.xml`  
> **Issue / Gap :** registration.php and module.xml are well-formed and the module name matches.  
> **Impact :** The module installs and enables cleanly.  
> **Recommended Fix :** No change needed.
>
> **Totals:** 🔴 Critical: 1 · 🟠 High: 1 · 🟡 Medium: 2 · 🔵 Low: 2 · 🟢 Good: 1
>
> ## 2. Overall Assessment
>
> | Metric | Result |
> |--------|--------|
> | Architecture | 🟠 Weak — Data access sits in the controller; no service or repository layer. |
> | Security | 🔴 Poor — Unparameterised SQL and unescaped output on a public route. |
> | Code Quality | 🟡 Fair — Small and readable, but uses a deprecated base class and no strict types. |
> | Test Coverage | 🔴 Poor — No unit or integration tests. |
> | Documentation | 🟠 Weak — No composer.json or README describing the module. |
> | Production Readiness | 🔴 Poor — Not safe to deploy until the SQL injection is fixed. |
>
> ## 3. Roadmap Recommendations
>
> | Priority | Feature / Improvement | Expected Benefit |
> |----------|-----------------------|------------------|
> | 🔴 P0 | Replace raw SQL with OrderRepositoryInterface _(Missing)_ | Closes the injection path and respects table prefixes |
> | 🟠 P1 | Return a result object and escape output in a template _(Missing)_ | Removes the XSS risk and keeps full page cache working |
> | 🟡 P2 | Move to HttpGetActionInterface with constructor injection _(Partial)_ | Clear dependencies, testable code, no deprecated API |
> | 🔵 P3 | Add composer.json and unit tests _(Missing)_ | Documented dependencies and protection against regressions |
>
> ## 4. Next Steps
>
> 1. Fix the SQL injection in Index.php by loading the order through OrderRepositoryInterface
> 2. Return a Json result instead of echoing, and escape the value
> 3. Implement HttpGetActionInterface and inject dependencies through the constructor
> 4. Add composer.json with type magento2-module
> 5. Add unit tests for the controller and re-run review_path
>
> 🛢️ **Database query checks:** 21/21 checked · 2 with issues (DB01, DB11) · 3 not applicable
>
> ⏱️ **Review time:** 1m 25s
>
> 📄 **PDF report:** `/var/www/magento/var/code-review/Acme_Demo-Review-Report-2026-12-22-194820.pdf`
>
> ---
>
> 🛡️ **Thanks for using [Rohan Hapani](https://rohanhapani.com/)'s Magento 2 Code Review Agent MCP!**  
> _Clean code. Secure checkout. Happy customers._ 🛒✨

---

## The review report

`format_review_report` always produces the same layout, so reports are easy to compare between
modules, sprints and reviewers.

| Section | Content |
|---|---|
| **1. Review Findings** | One block per finding: title, Severity, File (`path:line` or a range), Issue / Gap, Impact, Recommended Fix, then totals per severity. Sorted by severity; duplicates merged. |
| **2. Overall Assessment** | Architecture, Security, Code Quality, Test Coverage, Documentation and Production Readiness, each rated Good, Fair, Weak, Poor or Not assessed with a one-line reason. |
| **3. Roadmap Recommendations** | P0–P3 items with the expected benefit, sorted by priority, duplicates dropped. |
| **4. Next Steps** | Up to five actions in the order to do them. |
| **Database query checks** | After any PHP, PHTML or XML review: how many of the 21 mandatory database checks (DB01–DB21) were checked, which have issues and which do not apply. The report is refused until every check has a verdict. |
| **Review time** | From the first tool call of the review to the report. The clock restarts after each report or after 15 minutes without a tool call. |
| **PDF report** | Where the PDF copy of this report was saved. |
| **Footer** | A fixed closing line. Agents are told to return the report unchanged and add nothing after it. |

Severity: 🔴 Critical · 🟠 High · 🟡 Medium · 🔵 Low · 🟢 Good. A finding about a feature can also
carry a status: Implemented, Partial or Missing.

### PDF copy

Every report is also saved as a PDF with the same content, ready to share. Nothing extra has to be
installed.

- **Where:** `var/code-review/` in the Magento project, which Magento's own `.gitignore` excludes.
  Without a Magento root, or when `var/` is not writable, it goes to `~/magento-code-reviews/`.
- **Name:** report title, date and time, e.g. `Vendor_Checkout-Review-Report-2026-12-22-194820.pdf`.
  Older PDFs are kept; delete them when you no longer need them.
- **Skip it:** ask for the review "without a PDF" (the agent passes `pdf: false`).
- **Characters:** Western European text only. Emoji labels become coloured labels, and letters of
  other scripts (for example Hindi or Arabic) print as `?`. The Markdown report keeps them.

---

## Checklist coverage

The checklist has 30 categories and 762 checks. Each check is marked by how it is covered:

- 🤖 **Rule-assisted (476):** a built-in rule flags candidates; the agent confirms them.
- 🧰 **Tool-assisted (32):** needs an external analyzer.
- 🧠 **AI-guided (254):** no reliable static rule exists (business logic, checkout, MSI salability);
  the checklist tells the agent what to read and check.

<details>
<summary><b>All 30 categories</b></summary>

| ID | Category | Checks | 🤖 | 🧰 | 🧠 |
|----|----------|-------:|---:|---:|---:|
| C01 | PHP coding standards and syntax | 21 | 13 | 8 | 0 |
| C02 | Magento architecture and design patterns | 22 | 14 | 0 | 8 |
| C03 | Dependency Injection (DI) | 18 | 14 | 1 | 3 |
| C04 | Database and collection operations | 28 | 21 | 0 | 7 |
| C05 | Models, Resource Models and Repositories | 17 | 5 | 0 | 12 |
| C06 | Controllers and API implementation | 19 | 15 | 0 | 4 |
| C07 | Exception handling and logging | 11 | 8 | 0 | 3 |
| C08 | Plugins, Observers and Events | 26 | 17 | 1 | 8 |
| C09 | Cron Jobs, Queues and Consumers | 22 | 11 | 0 | 11 |
| C10 | GraphQL and REST API | 27 | 19 | 0 | 8 |
| C11 | Security and vulnerability audit | 58 | 56 | 1 | 1 |
| C12 | XML syntax and structural validation | 16 | 12 | 4 | 0 |
| C13 | di.xml | 17 | 16 | 0 | 1 |
| C14 | events.xml | 8 | 8 | 0 | 0 |
| C15 | routes.xml, webapi.xml and acl.xml | 15 | 13 | 0 | 2 |
| C16 | Layout XML and UI component XML | 26 | 13 | 1 | 12 |
| C17 | Other Magento XML configuration | 22 | 17 | 5 | 0 |
| C18 | JavaScript coding standards | 23 | 10 | 7 | 6 |
| C19 | RequireJS implementation | 18 | 15 | 0 | 3 |
| C20 | UI Components and KnockoutJS | 16 | 5 | 0 | 11 |
| C21 | JavaScript security | 16 | 15 | 0 | 1 |
| C22 | JavaScript performance | 26 | 17 | 0 | 9 |
| C23 | Hyvä and Alpine.js | 23 | 11 | 0 | 12 |
| C24 | LESS and CSS coding standards | 28 | 13 | 2 | 13 |
| C25 | PHTML, HTML and templates | 26 | 19 | 0 | 7 |
| C26 | Theme and frontend architecture | 21 | 11 | 0 | 10 |
| C27 | Database schema and setup scripts | 23 | 12 | 0 | 11 |
| C28 | Indexing, cache and performance | 43 | 25 | 0 | 18 |
| C29 | Magento-specific business functionality | 72 | 13 | 0 | 59 |
| C30 | Composer, module configuration and infrastructure | 54 | 38 | 2 | 14 |

</details>

Browse it in your client with `get_review_checklist` or the `magento-review://checklist` resource.

### Focused reviews by topic

Ask for one area only, for example "check only the database performance of app/code/Acme/Checkout",
and the agent passes `topic` to the review tool. The server still scans everything in scope, then
returns only that topic's findings, the AI-guided checks of its checklist categories and its
mandatory checks; external analyzers are skipped by default. The report covers only that area.

| Topic | Asked as | Covers |
|---|---|---|
| `database` | db, database, sql, queries, DB performance, query optimization, indexes, db_schema, collections, N+1 | C04 and C27, every `database` rule, and the 21 mandatory checks below. |
| `catalog-eav` | eav, product collection, attributes, plp, category page, product listing, catalog performance | Product collection and EAV rules (reusing the database rules by name) and the 16 mandatory checks EAV01–EAV16 below. |
| `api` | api, rest, graphql, webapi, resolvers, integration, headless | C10 and C15, API and integration rules (reusing database and EAV rules by name) and the 21 mandatory checks API01–API21 below. |
| `performance` | performance, perf, speed, slow, caching, fpc, indexers, frontend performance | The full performance checklist: 74 mandatory checks PERF-DB-001 … PERF-OPS-005 (see below), every performance and cache rule. Focused reviews only. |
| `security` | security, sec, vulnerabilities, owasp, xss, sqli, csrf, acl, pci | The full security checklist: 107 mandatory checks SEC-XSS-001 … SEC-MISC-007 (see below), every security rule, composer audit. Focused reviews only. |
| `frontend` | frontend, theme, hyva, luma, layout, templates, js, less, tailwind, alpine, a11y, email templates | The full frontend checklist: 57 mandatory checks FE-LAYOUT-001 … FE-EMAIL-004 (see below). Focused reviews only. |

Each topic is one folder, so a change to one area touches only that folder:

```
src/topics/
  index.ts              registry: TOPICS = [databaseTopic, ...]
  analyzers.ts          topic rules plugged into the PHP and XML analyzers
  types.ts              ReviewTopic and TopicCheck
  database/
    index.ts            topic definition: aliases, checklist categories, skills, runners
    checks.ts           mandatory checks DB01–DB21
    php-rules.ts        PHP/phtml rules: queries in loops, N+1, columns, EAV, pagination, COUNT, plugins
    schema-rules.ts     db_schema.xml rules: keys, indexes, column types
  catalog-eav/
    index.ts            topic definition (full reviews list it only when catalog code is in scope)
    checks.ts           mandatory checks EAV01–EAV16
    php-rules.ts        attribute, category, gallery, configurable-children lookups per product, SKU scans, EAV joins
  api/
    index.ts            topic definition (full reviews list it when API or integration code is in scope)
    checks.ts           mandatory checks API01–API21
    php-rules.ts        HTTP calls per item and in resolvers, timeouts, retries, payload logging, validation, responses
    schema-rules.ts     schema.graphqls sensitive fields, GraphQL query limits in di.xml
  performance/
    index.ts            topic definition (focused reviews only)
    checks.ts           mandatory checks PERF-DB-001 … PERF-OPS-005 (74)
    php-rules.ts        query, indexer, cache, session, logging and render rules
    xml-rules.ts        plugins on hot classes, ESI ttl, head scripts
  security/
    index.ts            topic definition (focused reviews only)
    checks.ts           mandatory checks SEC-XSS-001 … SEC-MISC-007 (107)
    php-rules.ts        pattern rules and a request-taint pass (SQL identifiers, prices, dynamic calls, template filter, layout, logs, mail)
    xml-rules.ts        CSP relaxations, security defaults in config.xml, html grid cells, generic web API ACL
    email-rules.ts      {{var x|raw}} in email templates
  frontend/
    index.ts            topic definition (focused reviews only)
    checks.ts           mandatory checks FE-LAYOUT-001 … FE-EMAIL-004 (57)
    template-rules.ts   docblocks, helpers, echo style, translations, inline style/require, Alpine CSP, a11y
    js-rules.ts         Luma JS and requirejs-config rules (never on Hyvä)
    style-rules.ts      Luma LESS rules
    xml-rules.ts        layout override files, names, default handle, moves, template prefixes
    email-rules.ts      email template structure, TransportBuilder store and sender
skills/magento-database-performance/   the skill for database-only requests
skills/magento-performance/references/product-collections-and-eav.md   guide for EAV01–EAV16
skills/magento-api-review/references/api-performance.md               guide for API01–API21
skills/magento-performance/references/performance-checklist.md       guide for the 74 PERF checks
skills/magento-security/references/security-checklist.md             guide for the 107 SEC checks
skills/magento-frontend-review/references/frontend-checklist.md      guide for the 57 FE checks
```

To add a topic (for example `frontend`): create `src/topics/<id>/` with `index.ts` (its `ReviewTopic`),
`checks.ts` (its mandatory checks) and any rule files; add it to `TOPICS` in `src/topics/index.ts`;
register its rule hooks in `src/topics/analyzers.ts`; add `skills/magento-<id>-.../SKILL.md` with a
`references/` folder; and add a test. `list_review_topics` then shows it, and the review tools accept
it as `topic`.

### Mandatory database query checks (DB01–DB21)

Database queries are the most common cause of slow Magento stores, so 21 database checks are
mandatory in every review that touches PHP, phtml or XML. The evidence always lists all of them, with
the rule hits for each, even when `checklist` is off or a focus is given, and `format_review_report`
refuses to render the report until each one has a verdict (`pass`, `issue` or `not-applicable`).
The report then shows one summary line, for example
`🛢️ Database query checks: 21/21 checked · 2 with issues (DB01, DB11) · 3 not applicable`.

| ID | Check | Rules that flag candidates |
|----|-------|----------------------------|
| DB01 | Never execute database queries inside a foreach loop unnecessarily | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.DB.SAVE_IN_LOOP`, `MAGENTO.DB.COUNT_IN_LOOP` |
| DB02 | Avoid N+1 query problems | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.GQL.N_PLUS_ONE` |
| DB03 | Load multiple records using collections instead of loading individual models repeatedly | `MAGENTO.DB.LOAD_IN_LOOP` |
| DB04 | Select only the required columns instead of fetching every column | `MAGENTO.DB.SELECT_STAR`, `MAGENTO.DB.SELECT_NO_COLUMNS`, `MAGENTO.DB.SELECT_ALL_ATTRIBUTES` |
| DB05 | Avoid unnecessary EAV attribute loading | `MAGENTO.DB.SELECT_ALL_ATTRIBUTES`, `MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE` |
| DB06 | Avoid loading the same product or customer multiple times in one request | `MAGENTO.DB.REPEATED_LOAD`, `MAGENTO.DB.LOAD_IN_LOOP` |
| DB07 | Always use appropriate database indexes | `DB.LOOKUP_COLUMN_NO_INDEX`, `DB.REDUNDANT_INDEX` |
| DB08 | Add composite indexes when query conditions require them | `DB.REDUNDANT_INDEX` |
| DB09 | Avoid unnecessary joins, especially on large catalog tables | `MAGENTO.DB.JOIN_EAV_VALUE_TABLE` |
| DB10 | Avoid SELECT * in custom queries | `MAGENTO.DB.SELECT_STAR`, `MAGENTO.DB.SELECT_NO_COLUMNS` |
| DB11 | Use pagination for large datasets | `MAGENTO.DB.UNBOUNDED_COLLECTION`, `MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE`, `MAGENTO.DB.FETCH_UNBOUNDED`, `GQL.SCHEMA.PAGINATION` |
| DB12 | Avoid fetching all products into PHP memory | `MAGENTO.DB.ALL_PRODUCTS`, `MAGENTO.DB.UNBOUNDED_COLLECTION`, `MAGENTO.DB.COUNT_COLLECTION` |
| DB13 | Avoid unnecessary COUNT(*) queries on large tables | `MAGENTO.DB.COUNT_FOR_EXISTENCE`, `MAGENTO.DB.COUNT_IN_LOOP`, `MAGENTO.DB.COUNT_COLLECTION` |
| DB14 | Avoid running the same query repeatedly when its result can be reused | `MAGENTO.DB.REPEATED_LOAD`, `MAGENTO.PERF.CONFIG_IN_LOOP`, `MAGENTO.QUOTE.COLLECT_TOTALS_REPEATED` |
| DB15 | Use EXPLAIN to analyze expensive queries | AI-guided (no static rule possible) |
| DB16 | Check slow query logs before deciding which indexes to add | AI-guided (no static rule possible) |
| DB17 | Avoid database queries from template files | `TPL.BUSINESS_LOGIC` |
| DB18 | Avoid database operations inside frequently executed plugins and observers | `MAGENTO.PLUGIN.DB_CALL`, `MAGENTO.OBSERVER.HEAVY_LOGIC`, `EVT.FREQUENT_EVENT` |
| DB19 | Use correct database column types | `DB.COLUMN_DEFINITION`, `DB.COLUMN_TYPE_CHOICE`, `DB.IDENTITY_SIGNED` |
| DB20 | Define primary keys and foreign keys/indexes appropriately | `DB.NO_PRIMARY_KEY`, `DB.FK_ON_DELETE`, `DB.FK_TYPE_MISMATCH`, `DB.LOOKUP_COLUMN_NO_INDEX` |
| DB21 | Cart/checkout with many items: batch-load products, stock and prices, reuse calculated results | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.PERF.STOCK_IN_LOOP`, `MAGENTO.PERF.PRICE_IN_LOOP`, `MAGENTO.QUOTE.COLLECT_TOTALS_REPEATED` |


### Mandatory product collection and EAV checks (EAV01–EAV16)

Required in a `catalog-eav` review and in every full review whose scope touches catalog code
(`Magento\Catalog`, product or category collections, `catalog_product_*` tables). The report shows
`🗂️ Product collection and EAV checks: 16/16 checked · …`.

| ID | Check | Rules that flag candidates |
|----|-------|----------------------------|
| EAV01 | Don't load every product attribute unnecessarily | `MAGENTO.DB.SELECT_ALL_ATTRIBUTES`, `MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE` |
| EAV02 | Use addAttributeToSelect() for the required attributes | `MAGENTO.DB.SELECT_ALL_ATTRIBUTES` |
| EAV03 | Avoid loading products individually in loops | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.DB.REPEATED_LOAD` |
| EAV04 | Avoid unnecessary getCustomAttribute() calls that cause repeated loading | `MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE`, `MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP` |
| EAV05 | Avoid loading media gallery data if not required | `MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP` |
| EAV06 | Avoid loading category information unnecessarily | `MAGENTO.EAV.CATEGORY_IN_LOOP` |
| EAV07 | Avoid unnecessary stock and price calculations | `MAGENTO.PERF.STOCK_IN_LOOP`, `MAGENTO.PERF.PRICE_IN_LOOP` |
| EAV08 | Avoid repeated category collection loading | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.DB.REPEATED_LOAD`, `MAGENTO.EAV.CATEGORY_IN_LOOP` |
| EAV09 | Avoid loading configurable child products repeatedly | `MAGENTO.EAV.CHILDREN_IN_LOOP` |
| EAV10 | Use pagination for product collections | `MAGENTO.DB.ALL_PRODUCTS`, `MAGENTO.DB.UNBOUNDED_COLLECTION` |
| EAV11 | Avoid unnecessary getSize() calls | `MAGENTO.DB.COUNT_FOR_EXISTENCE`, `MAGENTO.DB.COUNT_IN_LOOP`, `MAGENTO.DB.COUNT_COLLECTION` |
| EAV12 | Avoid loading complete product collections for a single SKU lookup | `MAGENTO.EAV.SKU_SCAN` |
| EAV13 | Use appropriate indexed data where available | `MAGENTO.EAV.DIRECT_VALUE_TABLE_QUERY`, `MAGENTO.DB.JOIN_EAV_VALUE_TABLE` |
| EAV14 | Review custom EAV attributes and their backend/frontend models | `MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL` |
| EAV15 | Avoid excessive joins and filters on EAV tables | `MAGENTO.EAV.MANY_ATTRIBUTE_JOINS`, `MAGENTO.DB.JOIN_EAV_VALUE_TABLE` |
| EAV16 | Product listing (e.g. 48 products on a PLP): no per-product queries for inventory, category, price or custom attributes | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.PERF.STOCK_IN_LOOP`, `MAGENTO.PERF.PRICE_IN_LOOP`, `MAGENTO.EAV.CATEGORY_IN_LOOP`, `MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP`, `MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP` |


### Mandatory API checks (API01–API21)

Required in an `api` review and in every full review whose scope has API or integration code
(GraphQL resolvers, `schema.graphqls`, `webapi.xml`, `/Api/` code, outbound HTTP clients). The report shows
`🔌 API checks: 21/21 checked · …`.

| ID | Check | Rules that flag candidates |
|----|-------|----------------------------|
| API01 | Return only required response fields | `MAGENTO.API.FULL_DATA_RESPONSE`, `MAGENTO.DB.SELECT_ALL_ATTRIBUTES` |
| API02 | Avoid returning complete product objects unnecessarily | `MAGENTO.API.FULL_DATA_RESPONSE`, `MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE` |
| API03 | Implement pagination | `GQL.SCHEMA.PAGINATION`, `MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE` |
| API04 | Avoid loading entire collections in API requests | `MAGENTO.DB.UNBOUNDED_COLLECTION`, `MAGENTO.DB.ALL_PRODUCTS`, `MAGENTO.DB.FETCH_UNBOUNDED` |
| API05 | Avoid N+1 queries in GraphQL resolvers | `MAGENTO.GQL.N_PLUS_ONE`, `MAGENTO.DB.LOAD_IN_LOOP` |
| API06 | Use batch resolvers where appropriate | `MAGENTO.GQL.N_PLUS_ONE` |
| API07 | Avoid duplicate resolver execution and repeated data fetching | `MAGENTO.DB.REPEATED_LOAD`, `MAGENTO.GQL.N_PLUS_ONE` |
| API08 | Avoid unnecessary nested GraphQL queries | `GQL.QUERY_LIMITS_RAISED` |
| API09 | Avoid making external API calls from individual product resolvers | `MAGENTO.API.HTTP_IN_RESOLVER`, `MAGENTO.API.HTTP_IN_LOOP` |
| API10 | Implement request validation | `MAGENTO.API.ARGS_NOT_VALIDATED`, `PHP.MASS_ASSIGNMENT` |
| API11 | Implement appropriate authentication and authorization | `WEBAPI.ANONYMOUS`, `MAGENTO.GQL.MISSING_AUTH`, `MAGENTO.SECURITY.IDOR`, `WEBAPI.MINE_WITHOUT_FORCE` |
| API12 | Add rate limiting where appropriate | AI-guided (configuration, no static rule possible) |
| API13 | Avoid exposing internal database IDs or sensitive information unnecessarily | `GQL.SCHEMA.SENSITIVE_FIELD`, `PHP.EXCEPTION.MESSAGE_EXPOSED` |
| API14 | Avoid logging complete API payloads containing sensitive data | `MAGENTO.API.LOG_PAYLOAD`, `PHP.LOG.SENSITIVE_DATA` |
| API15 | Use appropriate HTTP status codes | `MAGENTO.API.GENERIC_EXCEPTION`, `MAGENTO.GQL.EXCEPTION_TYPE` |
| API16 | Avoid returning unnecessary nested data | `MAGENTO.API.FULL_DATA_RESPONSE` |
| API17 | Implement timeouts for external API calls | `MAGENTO.PERF.HTTP_NO_TIMEOUT` |
| API18 | Avoid indefinite waiting for external services | `MAGENTO.API.TIMEOUT_DISABLED`, `MAGENTO.PERF.SLEEP`, `MAGENTO.API.UNBOUNDED_RETRY` |
| API19 | Implement retry mechanisms carefully | `MAGENTO.API.UNBOUNDED_RETRY` |
| API20 | Avoid retrying non-idempotent operations without an idempotency strategy | `MAGENTO.API.RETRY_NON_IDEMPOTENT` |
| API21 | Product API (e.g. pageSize=100): batch-load inventory, prices, categories, attributes and external data; no per-product calls | `MAGENTO.DB.LOAD_IN_LOOP`, `MAGENTO.PERF.STOCK_IN_LOOP`, `MAGENTO.PERF.PRICE_IN_LOOP`, `MAGENTO.EAV.CATEGORY_IN_LOOP`, `MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP`, `MAGENTO.API.HTTP_IN_LOOP` |


### Performance checklist (PERF-DB-001 … PERF-OPS-005)

Ask for a performance review ("check performance of app/code/Acme/Catalog") and the agent passes
`topic: "performance"`. The evidence lists all 74 checks with their rule hits and the report is refused
until each has a verdict. It shows `⚡ Performance checks: 74/74 checked · …`. The full table, with the rules
behind each check, is in `skills/magento-performance/references/performance-checklist.md`.

| Group | Area | Checks | With rules |
|-------|------|--------|-----------|
| PERF-DB | Queries, collections, N+1 | 15 | 14 |
| PERF-EAV | Product/category/customer EAV | 6 | 6 |
| PERF-IDX | Indexers and mview | 5 | 5 |
| PERF-CACHE | Full page, block and app cache | 12 | 10 |
| PERF-PLG | Interceptors and events on hot paths | 5 | 5 |
| PERF-OBJ | Object creation and memory | 5 | 3 |
| PERF-EXT | External calls | 5 | 4 |
| PERF-GQL | GraphQL / REST | 6 | 6 |
| PERF-FE | Frontend | 10 | 9 |
| PERF-OPS | Operational | 5 | 3 |

### Security checklist (SEC-XSS-001 … SEC-MISC-007)

Ask for a security review ("security audit of app/code/Acme/Payment") and the agent passes
`topic: "security"`. The evidence lists all 107 checks with their rule hits and the report is refused
until each has a verdict. It shows `🔒 Security checks: 107/107 checked · …`. Every value from requests,
headers, cookies, APIs, imports, third parties, queues and user- or admin-written database content is
treated as untrusted. The full table is in `skills/magento-security/references/security-checklist.md`.

| Group | Area | Checks | With rules |
|-------|------|--------|-----------|
| SEC-XSS | Output escaping | 10 | 8 |
| SEC-SQLI | SQL injection | 8 | 8 |
| SEC-CSRF | Request forgery | 5 | 5 |
| SEC-AUTHZ | Authorization and access control | 9 | 6 |
| SEC-INPUT | Input validation | 6 | 4 |
| SEC-RCE | Code execution and injection | 7 | 7 |
| SEC-XXE | XML | 3 | 2 |
| SEC-SSRF | SSRF and redirects | 3 | 3 |
| SEC-FILE | Files and uploads | 9 | 8 |
| SEC-SECRET | Secrets and sensitive data | 6 | 6 |
| SEC-CRYPTO | Cryptography and randomness | 6 | 6 |
| SEC-SESS | Sessions and cookies | 4 | 2 |
| SEC-CSP | Content Security Policy | 4 | 4 |
| SEC-PAY | Payment, pricing and business logic | 7 | 5 |
| SEC-RATE | Abuse protection | 3 | 1 |
| SEC-INFO | Information disclosure | 5 | 5 |
| SEC-DEP | Dependencies and supply chain | 5 | 4 |
| SEC-MISC | Other | 7 | 6 |

### Frontend checklist (FE-LAYOUT-001 … FE-EMAIL-004)

Ask for a frontend or theme review ("review the Hyvä theme", "check layout and templates") and the agent passes
`topic: "frontend"`. The evidence lists all 57 checks and the report is refused until each has a verdict.
It shows `🎨 Frontend checks: 57/57 checked · …`. Luma rules never run on Hyvä files. The full table is in
`skills/magento-frontend-review/references/frontend-checklist.md`.

| Group | Area | Checks | With rules |
|-------|------|--------|-----------|
| FE-LAYOUT | Layout XML | 10 | 10 |
| FE-TPL | PHTML templates | 11 | 10 |
| FE-JS | JavaScript (Luma / RequireJS / Knockout / UI components) | 14 | 14 |
| FE-CSS | LESS / CSS | 7 | 6 |
| FE-HYVA | Hyvä themes | 5 | 5 |
| FE-A11Y | Accessibility | 6 | 3 |
| FE-EMAIL | Email templates | 4 | 4 |

---

## Safety and privacy

- **Read-only for your code.** The server never changes, moves or deletes project files. The only file it writes is the PDF copy of the report, in `var/code-review/`. The skills and rule also
  tell the agent not to edit during a review unless you ask for fixes.
- **Secrets are never read.** `app/etc/env.php`, `auth.json`, `.env` / `.env.*` and key files
  (`*.pem`, `*.key`, `*.p12`, `*.pfx`) are skipped by every scan and refused by `review_file`. If one is
  tracked in Git, the report says where it is, never its value. Secret-looking values in evidence
  lines are masked.
- **Path guard.** Every path is resolved inside the project root; anything outside is refused.
- **No shell.** External analyzers run through `execFile` with a timeout and an output limit, and only
  when a review asks for them.
- **No LLM or cloud calls.** The server sends nothing anywhere. The only tool that reaches the network
  is `composer audit`, when you run it, to fetch security advisories.

---

## Limitations

- **Rules find candidates, not verdicts.** Results marked "(verify manually)" are patterns that need
  context; the report should only contain what the agent confirmed.
- **Without `vendor/`** the server cannot verify references to Magento core classes, and XSD
  validation is skipped. The evidence says so instead of reporting a clean result.
- **Analyzers run where the server runs.** If PHP and Composer only exist inside a Docker or DDEV
  container, the PHP analyzers report `not-installed` on the host. The built-in rules still run.
- **Whole-project reviews skip analyzers by default** to stay fast on large codebases. Review a
  module or pass `runners` to include them.
- **Large files** above `MAGENTO_MAX_FILE_BYTES` are skipped.

---

## Troubleshooting

**The result says `Project root used: … (not a Magento project …)` or a path is not found.**
The editor did not share its workspace and the server was started outside the project. Ask the agent
to call the tool again with `projectRoot` set to the absolute path of your project, or set
`MAGENTO_PROJECT_ROOT` in the server's `env`.

**`MAGENTO_PROJECT_ROOT contains an unexpanded variable` on stderr.**
Your client passed a placeholder such as `${workspaceFolder}` literally. Cursor expands it only in a
project's own `.cursor/mcp.json`. Remove the variable; the server falls back to the editor workspace.

**An analyzer shows `not-installed`.**
Install it in the project (`vendor/bin`, `node_modules/.bin`) or on your `PATH`, using the hints in
[External analyzers](#external-analyzers-optional). Nothing else needs to change.

**`xmllint` shows `skipped: Magento XSD files not found`.**
Run `composer install` so that `vendor/magento` exists. Built-in structural XML checks still ran.

**An analyzer shows `timeout`.**
Raise `MAGENTO_RUNNER_TIMEOUT_MS`, or review a smaller path.

**`review_file` says the file "holds secrets and is never read".**
That is by design for `env.php`, `auth.json`, `.env` and key files.

**Cursor lists the server twice, or tools run twice.**
You have both the Cursor plugin and a `.cursor/mcp.json` entry. Keep one.

**Claude Code does not start the server.**
Run `/mcp` and accept the prompt to trust the project folder. Plugin MCP servers do not start in an
untrusted folder.

**The agent keeps checking processes or environment variables to find the project.**
It does not need to: every tool prints the root it used. Start a new chat; the tool descriptions and
the rule tell the agent to pass `projectRoot` instead.

---

## Check which version is running

Ask the agent: **"Call get_server_info from magento-review"**. It answers with the running
`version`, the `serverFile` it runs from, the Node.js version and the project root. This works the
same in every client.

From a terminal:

```bash
# Cursor local plugin copy
grep -m1 '"version"' ~/.cursor/plugins/local/magento2-code-review-agent/.cursor-plugin/plugin.json
# Claude Code plugin cache
claude plugin list
# Any running server process and the file it runs
ps -eo pid,args | grep '[m]agento-review-mcp'
# Latest version on npm
npm view magento2-code-review-agent version
```

---

## Development

```bash
npm install
npm run build        # TypeScript to dist/
npm run bundle       # one self-contained server/magento-review-mcp.mjs for the plugins
npm run typecheck
npm test
npm run dev          # run the server from source with tsx
claude plugin validate .
```

- Run `npm run bundle` after every change under `src/` and commit `server/magento-review-mcp.mjs`:
  both plugins run that file.
- `tests/packaging.test.ts` checks the manifests, that the bundle's version matches `package.json`,
  the skills' frontmatter, that every reference note is linked from its `SKILL.md`, that links
  resolve, and that notes stating Magento or Hyvä facts cite official sources.
- **Releasing:** raise `version` together in `package.json`, `package-lock.json`,
  `.claude-plugin/plugin.json`, `.cursor-plugin/plugin.json` and `src/version.ts`, then run
  `npm run bundle`. Claude Code keeps users on the version in `plugin.json` until it changes.
- **What to commit:** everything except `node_modules/` and `dist/`. `.gitignore` already excludes
  those, plus `.env` files, `auth.json` and editor files.

### Layout

```text
.claude-plugin/plugin.json        Claude Code plugin manifest (declares the MCP server)
.claude-plugin/marketplace.json   Claude Code marketplace with this one plugin
.cursor-plugin/plugin.json        Cursor plugin manifest
mcp.json                          Cursor plugin MCP server entry
rules/magento-review.mdc          Cursor rule
skills/<name>/SKILL.md            Skills shared by both editors
skills/<name>/references/         Reference notes each skill loads on demand
server/magento-review-mcp.mjs     Bundled MCP server (generated by npm run bundle)
src/core/                         Config, project root, file walk, frontend detection, PSR-4, Git, runners
src/analyzers/                    PHP, phtml, JS, LESS/CSS, GraphQL, XML, project-file and cross-file rules
src/checklist/                    The 30-category checklist and its rule mapping
src/intelligence/                 Merged DI, events, routes, config, layout and template lookups
src/report/                       Evidence output and the four-section report
src/tools/register.ts             MCP tools, resources and prompt
tests/, docs/                     Tests and design notes (docs/architecture.md, docs/roadmap.md)
```

---

## License

MIT. Built by [Rohan Hapani](https://rohanhapani.com/).
