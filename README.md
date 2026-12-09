# magento2-code-review-agent

A local, read-only code reviewer for Magento 2 and Adobe Commerce. It ships as one plugin for **Claude Code** and **Cursor** with two parts that install together:

- **MCP server `magento-review`**: reviews a project, a module or folder, one file, or a Git diff. It parses PHP, phtml, Magento XML (validated against the real XSD), JavaScript/RequireJS, LESS/CSS, GraphQL, composer and infrastructure files, runs optional external analyzers (phpcs Magento2, phpstan, phpmd, eslint, stylelint, composer audit, php -l, xmllint) and maps every result to a 30-category checklist.
- **Skills**: `magento-code-review` (the main entry point) plus focused skills for architecture, security, performance, database, API, XML, frontend, MSI, scalability, testing and DevOps. Cursor also gets a rule, `rules/magento-review.mdc`.

Every review ends in the same 4-section report built by the `format_review_report` tool: **Review Findings**, **Overall Assessment**, **Roadmap Recommendations** and **Next Steps**.

The server never opens or prints `app/etc/env.php`, `auth.json`, `.env` or keys, and it never edits files. It calls no LLM API: it gives the model in your editor verified evidence and a fixed report format.

## Requirements

- Node.js 20 or later on your `PATH`.
- Optional, for deeper checks: `php`, `phpcs` with the Magento2 standard, `phpstan`, `phpmd`, `eslint`, `stylelint`, `composer`, `xmllint`. A missing tool is reported as skipped, never as passed.

The plugin runs `server/magento-review-mcp.mjs`, a single prebuilt file with all dependencies included, so installing the plugin needs no `npm install` and no build step.

## Install in Claude Code

### From a Git repository (recommended for a team)

Push this folder to a Git host, then run inside Claude Code:

```text
/plugin marketplace add <owner>/<repo>
/plugin install magento2-code-review-agent@magento2-review-tools
```

On Claude Code 2.1.275 or later you can do both in one step:

```text
/plugin install magento2-code-review-agent --marketplace <owner>/<repo>
```

For a host other than GitHub, pass the full Git URL to `/plugin marketplace add`.

### From this folder on your machine

```bash
claude plugin marketplace add /path/to/magento2-code-review-agent
claude plugin install magento2-code-review-agent@magento2-review-tools
```

A marketplace added from a local path loads the plugin in place, so your edits apply at the next session start or after `/reload-plugins`.

To try it for one session without installing:

```bash
claude --plugin-dir /path/to/magento2-code-review-agent
```

### Use it

Start Claude Code in your Magento project root. The plugin passes that folder to the server as `MAGENTO_PROJECT_ROOT`. Then ask in plain words, for example:

- "Review app/code/Acme/Checkout"
- "Review my changes against origin/develop"
- "Security review of app/code/Acme/Payment"

The skills load on their own when a request matches. Each skill keeps short Magento reference notes in its `references/` folder (checked against the Adobe Commerce and Hyvä docs, with sources listed) and reads them only when a review needs them. You can also call one by name, such as `/magento2-code-review-agent:magento-code-review`. The `magento_code_review` MCP prompt is available too.

Check the server with `/mcp`. It is listed as `plugin:magento2-code-review-agent:magento-review`. Claude Code asks you to trust the project folder before a plugin MCP server starts there.

## Install in Cursor

### As a Cursor plugin (MCP server, skills and rule together)

1. Copy the plugin files into Cursor's local plugin folder. Cursor does not follow symlinks that point outside that folder, so copy the files:

   ```bash
   DEST=~/.cursor/plugins/local/magento2-code-review-agent
   mkdir -p "$DEST"
   cp -R .cursor-plugin skills rules server mcp.json README.md LICENSE "$DEST"/
   ```

2. Run **Developer: Reload Window** or restart Cursor.
3. Open **Customize** and check that the `magento-review` MCP server, the skills and the `magento-review` rule are listed and turned on.

On a Cursor Enterprise plan an admin must first turn on **Allow local plugin imports** in the dashboard under **Settings > Marketplace and plugins**. To share the plugin with a team, an admin can import the Git repository as a team marketplace under **Dashboard > Plugins & MCPs**.

The server asks Cursor for the open workspace folder (MCP roots) and reviews that project. If the folder is inside a Magento project, it walks up to the folder that holds `bin/magento` or `app/etc/di.xml`. Every tool result ends with `Project root used: <path> (from …)`. If the editor does not share its workspace, the agent passes `projectRoot` (the absolute project path) or absolute file paths, and the server switches to that project. No `MAGENTO_PROJECT_ROOT` setting is needed, and an unexpanded `${workspaceFolder}` is ignored.

### Per project, without the plugin

Use this when local plugins are not allowed. Do not use it together with the plugin, or Cursor runs the server twice.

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

## Configuration

Set these in the MCP server's `env` when you need to change the defaults.

| Variable | Default | Meaning |
|----------|---------|---------|
| `MAGENTO_PROJECT_ROOT` | the editor's workspace folder (MCP roots), else the server's folder when it is in a Magento project | Magento project to review. Every path must stay inside it. A value with an unexpanded `${...}` placeholder, or one that is not an existing folder, is ignored. |
| `MAGENTO_REVIEW_PROFILE` | `standard` | Review profile name. |
| `MAGENTO_MAX_FILE_BYTES` | `500000` | Larger files are skipped. |
| `MAGENTO_RUNNER_TIMEOUT_MS` | `180000` | Timeout for each external analyzer. |

## Tools

`detect_magento_project`, `get_project_context`, `list_custom_modules`, `detect_frontend_stack`, `review_file`, `review_path`, `review_git_diff`, `run_static_analysis`, `get_review_checklist`, `list_review_rules`, `format_review_report`. Resources: `magento-review://checklist`, `magento-review://checklist/{C01..C30}`, `magento-review://rules`. See `docs/architecture.md`.

## Development

```bash
npm install
npm run build      # TypeScript to dist/
npm run bundle     # one self-contained server/magento-review-mcp.mjs for the plugins
npm test
claude plugin validate .
```

Run `npm run bundle` after every change under `src/` and commit `server/magento-review-mcp.mjs`, because both plugins run that file. `npm test` fails when the bundle's version does not match `package.json`. When you release, raise `version` in `package.json`, `.claude-plugin/plugin.json`, `.cursor-plugin/plugin.json` and `src/index.ts` together: Claude Code keeps users on the version in `plugin.json` until it changes.

## What to commit

Commit everything except `node_modules/` and `dist/` (both are rebuilt locally). That includes `server/magento-review-mcp.mjs`: both plugins run it, so it must be in the repository. `.gitignore` already excludes dependencies, build output, `.env` files, `auth.json` and editor files.

## Layout

```text
.claude-plugin/plugin.json        Claude Code plugin manifest (declares the MCP server)
.claude-plugin/marketplace.json   Claude Code marketplace with this one plugin
.cursor-plugin/plugin.json        Cursor plugin manifest
mcp.json                          Cursor plugin MCP server
rules/magento-review.mdc          Cursor rule
skills/<name>/SKILL.md            Skills shared by both editors
skills/<name>/references/         Reference notes each skill loads on demand
server/magento-review-mcp.mjs     Bundled MCP server (generated by npm run bundle)
src/, tests/, docs/               Source, tests and design notes
```

## License

MIT
