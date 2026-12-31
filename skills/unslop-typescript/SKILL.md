---
name: unslop-typescript
description: "Finds and removes AI slop in TypeScript and JavaScript code: any-casts, unvalidated boundary casts, catch-and-log, forwarding layers, speculative abstractions, duplication, dead code, narrating comments, god files, illegal states the types allow, layering violations, layer-first folders. Hands React code on to unslop-react. Use when the user asks to unslop, de-slop, or clean up a TS/JS codebase, or to audit one for slop."
disable-model-invocation: true
---

# Unslop TypeScript

Slop is code that exists because generating it was cheap, not because the program needs it. Examples are guards for states the types rule out, layers that only forward calls, copies of logic that already exists, and comments that repeat the code. Apply the **deletion test** to anything flagged: if deleting or inlining it changes no behavior and costs a reader no information, it is slop.

Each tell has a stable id (`ts-12`) in [TELLS.md](TELLS.md). Every fix is a **refactor**: behavior and public API stay identical, and the checks stay green. Documented repo standards (lint config, `CONTRIBUTING.md`, ADRs) and `.unslop/waivers.md` override any tell.

## Workflow

1. **Scope and waivers.** Use the paths the user named, or the scope passed by the skill that invoked this one. Otherwise ask whether to cover this branch's changes (`git diff --name-only <default-branch>...HEAD`) or the whole repo. If the scope holds no TS or JS source files outside tests, report "nothing in scope" and stop. Read `.unslop/waivers.md` if present (`.unslop/config.json` waivers are applied by `scan.mjs` automatically). When the scope is a diff (a PR, a branch, or uncommitted work), run the scanners with `--diff=<base>` and fix only the lines the diff changed, as `unslop-diff` describes.
2. **Baseline.** Reuse the baseline the invoking skill passed. Otherwise, from a clean worktree, run the project's typecheck (`tsc --noEmit` or its script), lint, and tests, and record the results (including failures that already existed; report, don't fix).
3. **Scan and triage first.**
   - Run `node scripts/scan.mjs --summary <paths>` (add `--diff=<base>` on a diff, `--exclude <path>` for exclusions) to rank hotspots, then run `node scripts/scan.mjs <paths>` on the files with hits. It reads `<script>` blocks of `.svelte`, `.vue`, and `.astro` files, and skips tests, e2e suites, and declaration files.
   - Read [TELLS.md](TELLS.md) for the tell families that hit and the non-lexical tells (`ts-5`, `-6`, `-8`, `-12`, `-13`, `-16`, `-21`, `-22`, `-26`).
   - **External tools (full passes or when locally installed):** skip cold `npx` downloads on small diffs (≤10 changed files) unless already installed or requested. Otherwise run `npx knip` from repo root for dead files/exports/deps (`ts-15`; verify unused exports with `rg -w <name>`) and `npx jscpd --min-tokens 50 --format "typescript,tsx,javascript,jsx" <paths>` for clones (`ts-14`).
   - **Targeted reading:** inspect every file with scanner hits plus the largest/highest-churn files in scope for non-lexical tells. Skip zero-hit files on large scopes (>15 files) unless the user asked for an exhaustive audit.
   - On non-diff scopes, check architecture once: `ls src` for `ts-27`, and `git log --stat -20` for `ts-24`.
4. **Fix in batches,** with the smallest blast radius first:
   1. Residue: `ts-18`, `ts-19`, `ts-20`.
   2. Local idioms: `ts-1` to `ts-4`, `ts-7`, `ts-9` to `ts-11`.
   3. Structure: `ts-5`, `ts-6`, `ts-12` to `ts-17`, `ts-22`, `ts-23`.
   4. Architecture: `ts-24` to `ts-27`. These move files, so they are proposals (step 5) unless the user asked for the restructuring.

   On small diffs (≤5 files), run typecheck and tests once after all edits; on larger refactors, run them after each batch. If a batch goes red, fix or revert it and record why. When you delete dead code, delete the tests that only exercised it.
5. **Propose instead of fixing** anything that changes exported API used outside the package, runtime behavior at a trust boundary (input, network, storage), dependencies, or architecture. List these with the reason.
6. **React.** If the scope holds `.tsx` or `.jsx` files, or modules that import `react`, run the `unslop-react` skill (sibling folder `../unslop-react/`) on the same scope. That skill runs `unslop-ui` (or `unslop-anything`) in turn.
7. **Verify.** Typecheck, lint, and tests match the baseline. Rerun `scan.mjs`; every remaining hit is a keep you can justify. If a ledger was used, `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Ledger

Skip the ledger on small standalone diffs (≤5 changed files) unless another skill started one or the user asked for `.unslop/report.html`. Otherwise start with `node scripts/ledger.mjs start` (unless invoked by another skill) and record batches via `ledger.mjs import` (`--help` lists the fields):

```
node scripts/ledger.mjs import - --skill unslop-typescript <<'EOF'
{"tell":"ts-12","action":"remove","file":"src/api/users.ts","line":40,"what":"getUser wrapper around api.getUser","why":"Forwards to api.getUser unchanged","evidence":"rg getUser: 3 callers migrated; tsc and tests green"}
{"tell":"ts-18","action":"remove","file":"src/api/users.ts","count":6,"why":"Comments restate the code","evidence":"comments only"}
{"tell":"ts-13","action":"propose","file":"src/api/gateway.ts","line":1,"what":"IPaymentGateway, one implementation","why":"Exported from the package API, so removing it needs a decision"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`; the first five need `evidence`. In report-only mode, record findings as `propose`, change no file, and pass report-only to any skill invoked. When a ledger was used and this skill was invoked directly, finish with `node scripts/report.mjs`.

## Report

```
## unslop-typescript
Fixed:    ts-18 x41, ts-1 x12, ts-12 x5 ...   (one line per notable fix: path:line  id  what)
Proposed: path:line  ts-13  what  ->  suggested change  (why it needs a decision)
Kept:     path:line  ts-3   reason
Checks:   typecheck ok, lint ok, tests 212/212 (baseline 212/212)
```
