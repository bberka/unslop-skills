# unslop-skills

Agent skills that find and remove AI slop: patterns that mark text, interfaces, commits, tests, and code as generated without judgment. Each skill pairs a catalog of **tells** (stable ids such as `text-10` or `cs-2`) with scripts that find the lexical ones, so the agent spends its reading on the tells a regex can't see.

| Skill | Covers | Scripts |
| --- | --- | --- |
| `unslop-text` | Docs, READMEs, posts, emails, code comments | `scan.mjs` |
| `unslop-ui` | Diff-scoped UI, design tokens, copy, charts, and product tells; delegates full visual/mobile passes to [`unslop-anything`](https://github.com/erkamyaman/unslop-anything) when installed | `scan.mjs`, `tokens.mjs` (design-token inventory), lazy `reference/*.md` guides |
| `unslop-git` | Writing new commit messages, auditing and rewording history | `lint-msg.mjs`, `reword.mjs` |
| `unslop-typescript` | TypeScript and JavaScript code | `scan.mjs` (plus `knip` and `jscpd` via `npx`) |
| `unslop-react` | React components, hooks, near-duplicate components | `scan.mjs`, `inventory.mjs` |
| `unslop-csharp` | C# and .NET code | `scan.mjs`, `dead-code.mjs` |
| `unslop-go` | Go code | `scan.mjs` (plus `go vet`, `staticcheck`, and `go fix -diff`) |
| `unslop-rust` | Rust code | `scan.mjs` (plus `cargo clippy`) |
| `unslop-tests` | Test suites in JS/TS, C#, Python, and Go | `scan.mjs` |
| `unslop-all` | Surveys the repo, asks what to cover, then runs the applicable skills one pass at a time | `detect.mjs` |
| `unslop-diff` | A PR, a branch, or uncommitted work: runs the applicable skills on the changed lines only | `detect.mjs` |

## How the skills call each other

Only four entry skills stay always-loaded in model context (`unslop-all`, `unslop-diff`, `unslop-text`, `unslop-git`). The seven specialist skills (`unslop-tests`, `unslop-typescript`, `unslop-react`, `unslop-csharp`, `unslop-go`, `unslop-rust`, `unslop-ui`) set `disable-model-invocation: true`, so they load on demand via `unslop-all`, `unslop-diff`, or direct `/unslop-<name>` invocation.

```
unslop-all (Wave 1: disjoint passes run in parallel when subagents are available)
├── unslop-tests
├── unslop-typescript ── unslop-react ── unslop-ui / unslop-anything ── unslop-text (UI copy)
├── unslop-csharp
├── unslop-go
├── unslop-rust
├── unslop-ui / unslop-anything (non-React UI: Vue, Svelte, Razor, HTML/CSS, native mobile)
├── unslop-text                 (docs)
└── unslop-git                  (Wave 2: last, so it can also describe the passes)
```

`unslop-all` starts with a survey (`detect.mjs --questions`) and asks up to four questions in one prompt, through `AskUserQuestion` in Claude Code or as one message elsewhere. A question is left out when the survey or the request already settles it.

- Scope: the whole repo, this branch's changes, or one of the largest folders.
- Exclude: folders the project's `AGENTS.md`, `CLAUDE.md`, or `CONTRIBUTING.md` marks read-only or owner-only, release records, and generated code.
- Passes: tests, code, docs, and commit messages, as the survey found them.
- Changes: a review branch with one commit per pass, the current branch left uncommitted, or a report only that changes no file.

It then plans from the files inside that scope, so a docs folder gets only `unslop-text` and a backend folder never reaches `unslop-react`. Every skill also checks its own scope and stops with "nothing in scope" when it has no files to work on.

`unslop-diff` runs the same chain on a pull request, a branch, or uncommitted work, with no questions. Every scanner takes `--diff=<base>` and keeps only findings on the lines the diff added or changed, so slop that was already in a touched file stays out of the PR. `--diff=HEAD` covers uncommitted work alone, which suits an agent checking its own changes before it commits.

Skills reach each other by name, falling back to the sibling folder (`../unslop-ui/`), so install them together.

## Install

```bash
npx skills add bberka/unslop-skills
```

To install by hand, copy each folder under `skills/` into your agent's skills directory (`~/.agents/skills/`, `~/.claude/skills/`, or the project's `.claude/skills/`).

Scripts need Node 20 or later, and `reword.mjs` needs git 2.38 or later. The language skills also use tools the project may already have: `npx knip` and `npx jscpd` for TypeScript, the .NET SDK for C#, the Go toolchain for Go, and `cargo` with clippy for Rust.

## Using them

Ask in plain words: "unslop this README", "unslop the tests", "unslop the whole repo". Or name the skill: `/unslop-react src/components`.

Every code skill follows the same fast-triage contract:

1. Check `.unslop/waivers.md` and record a baseline (build, typecheck, lint, tests).
2. Triage with `scan.mjs --summary` first, then inspect files with hits plus the highest-risk files (reading every file when the scope is small or an exhaustive audit is requested).
3. Skip cold external downloads (`npx knip`, `npx jscpd`, `go run ...@latest`, `dotnet format`) and ledger/HTML ceremony on small standalone diffs unless requested.
4. Fix in batches as behavior-preserving refactors, rechecking once after small diffs or per batch on large refactors.
5. List anything that changes public API, runtime behavior, or architecture as a proposal instead of applying it.
6. Report fixed, proposed, and kept findings by tell id.

Documented repo standards (lint config, `.editorconfig`, `CONTRIBUTING.md`) override any tell, with one exception: `unslop-git` removes AI tool attribution (`Co-authored-by` trailers and "Generated with" footers) whatever the history does, and never adds it.

### Change ledger and HTML report

Every skill records what it changed, kept, or proposed in `.unslop/ledger.jsonl`, one entry per change, with the tell id, the reason, and the evidence that made the change safe (`rg getUser: 0 callers`, `knip: unused file`, `mutation: test stayed green`). `ledger.mjs` rejects a removal without evidence. At the end of a run the skill renders `.unslop/report.html`, a single file that needs nothing else to open, with:

- every change grouped by file, with its tell, reason, evidence, and git diff
- deleted files, kept findings, and proposals waiting for a decision
- the files that changed with no ledger entry, so an unexplained change stands out
- filters by skill, action, tell, and text

`ledger.mjs start` records the commit a run begins from, and the report diffs against it. Starting a new run moves the previous ledger and report into `.unslop/history/`. The folder gets its own `.gitignore` and a line in `.git/info/exclude`, so it stays out of commits and out of lint and format runs (XO, ESLint, Prettier) without touching the project's `.gitignore`.

### Silencing a hit and standing waivers

The scanners skip a line containing `unslop-ignore` and a file containing `unslop-ignore-file`. For project-wide standing waivers that survive across runs:

- **`.unslop/config.json`** (read automatically by `scan.mjs` and `detect.mjs`; pass `--no-config` to bypass):
  ```json
  { "ignoreRules": ["ui-24", "ts-27"], "ignorePaths": ["src/legacy"] }
  ```
- **`.unslop/waivers.md`**: human-readable accepted design or architecture decisions that skills read before flagging. Both files are whitelisted in `.unslop/.gitignore` so you can commit them while keeping `ledger.jsonl` and `report.html` ignored.

To leave out an area on a single run, pass `--exclude <path>` to any scanner or to `detect.mjs`. Agent tooling folders (`.claude/`, `.agents/`, `.cursor/`) are never scanned as project code. The text scanner also skips changelogs (`CHANGELOG`, `HISTORY`, `RELEASE_NOTES`) on a directory walk, since release tooling writes those; naming one explicitly scans it.

### Commit-message hook

`lint-msg.mjs` works as a `commit-msg` hook:

```bash
#!/bin/sh
node ~/.agents/skills/unslop-git/scripts/lint-msg.mjs --check "$1"
```

## Credits

The copy, state, and chart tells in `unslop-ui` (`ui-44` to `ui-54`) and its examples are adapted from [felipebasurto/unslop-ui](https://github.com/felipebasurto/unslop-ui) under the MIT license; see [skills/unslop-ui/NOTICE.md](skills/unslop-ui/NOTICE.md).

## Development

```bash
npm test        # fixture tests for every script, plus a check that scanner copies are in sync
npm run sync    # copy the shared scripts into every skill
```

Each skill installs on its own, so shared scripts are vendored. `tools/sync.mjs` copies `shared/scan.mjs` into every skill that has a `scripts/rules.mjs`; `shared/ledger.mjs`, `shared/report.mjs`, and `shared/worktree.mjs` into every skill; `shared/files.mjs` into the skills with an inventory script; and `shared/detect.mjs` into `unslop-all` and `unslop-diff`. Edit the shared copies only.

To add a tell:

1. Add it to the skill's `TELLS.md` with the next free id. Ids are never reused or renumbered.
2. If a regex can find it, add a rule to `scripts/rules.mjs` (the rule shape is documented at the top of `shared/scan.mjs`) and mark the tell **(L)**.
3. Add a line that triggers it to the slop fixture in `fixtures/<skill>/`, then run `npm test`. The clean fixture must stay silent.
