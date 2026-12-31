---
name: unslop-react
description: "Finds and removes AI slop in React code: near-duplicate components, effects for derived state, props copied into state, boolean soup, memo theater, god components. Then runs unslop-ui or unslop-anything. Use when the user asks to unslop, dedupe, or clean up React components, hooks, or a React or Next.js codebase."
disable-model-invocation: true
---

# Unslop React

React slop comes in two kinds. The first is code that fights the framework: effects that recompute what render could compute, state that copies props, memoization nobody measured. The second is components generated one at a time, so the codebase ends up with five buttons and three modals that each almost match. Apply the **deletion test**: if removing or merging it changes no behavior, it is slop.

Each tell has a stable id (`react-9`) in [TELLS.md](TELLS.md). Fixes are **refactors**: behavior and public props stay identical, and checks stay green. Documented repo standards and `.unslop/waivers.md` override any tell.

## Workflow

1. **Scope, waivers, and baseline.** Use the scope the user named or the invoking skill passed. Read `.unslop/waivers.md` if present (`.unslop/config.json` is applied by `scan.mjs`). If `unslop-typescript` invoked this skill, reuse its baseline. Otherwise ask for scope (this branch's changes or the whole repo), then record typecheck, lint, and test results from a clean worktree. If the scope holds no React code (no `.jsx` or `.tsx` files and no modules importing `react`), report "nothing in scope" and stop. When the scope is a diff, run scanners with `--diff=<base>` and fix only changed lines.
2. **Learn the project's patterns** (quick check of `package.json` / config):
   - React version (React 19 passes `ref` as a prop, no `forwardRef` needed).
   - Data layer (TanStack Query, SWR, server components, loaders), class helper (`cn`, `clsx`, `cva`, `tv`), React Compiler, and design-system folder.
3. **Inventory and scan first.**
   - Run `node scripts/scan.mjs --summary <paths>` (with `--diff=<base>` on a diff), then full `scan.mjs` on files with hits.
   - Run `node scripts/inventory.mjs <paths>` on non-diff scopes (or when new components were added in a diff) to list components by size, group shared role suffixes, and find duplicate names.
   - Skip cold `npx jscpd` downloads on small diffs (≤10 changed files) unless already installed or requested; on full passes run `npx jscpd --min-tokens 40 --format "tsx,jsx" --similarity <paths>`.
   - Read [TELLS.md](TELLS.md) for the tell families that hit and the non-lexical tells (`react-3`, `-6`, `-9`, `-13` to `-16`).
4. **Judge duplicates and hotspots.** Open inventory duplicate groups and clone pairs side by side (merge into variants, replace with design-system component, or keep with a behavioral reason). Inspect hit files and top-sized components for non-lexical tells; skip zero-hit small files on large scopes (>15 files) unless exhaustive audit was asked.
5. **Fix in batches,** with the smallest blast radius first:
   1. JSX: `react-17` to `react-20`.
   2. State and effects: `react-1` to `react-7`.
   3. Memoization: `react-8`.
   4. Components: `react-9` to `react-16`.

   To merge duplicates, keep the API of the most-used member, migrate every call site, and delete the rest. On small diffs (≤5 files), run typecheck and tests once after all edits; on larger refactors, run them after each batch.
6. **Propose instead of fixing** anything that changes a shared component's public props across packages, swaps the data layer, or moves the client/server boundary. List these with the reason.
7. **UI layer.** If the scope holds markup or styles:
   - For full UI/visual passes when `../unslop-anything/SKILL.md` is installed, hand off to `unslop-anything` (plus `unslop-ui` for tokens/charts/product tells if relevant).
   - For `--diff=<base>` passes or when `unslop-anything` is absent, run `../unslop-ui/SKILL.md` on the same scope.
   - A scope of hooks and logic alone has no UI layer.
8. **Verify.** Checks match the baseline. Rerun `scan.mjs` (and `inventory.mjs` if components changed); remaining hits are justified keeps. If a ledger was used, `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Ledger

Skip the ledger on small standalone diffs (≤5 changed files) unless another skill started one or the user asked for `.unslop/report.html`. Otherwise start with `node scripts/ledger.mjs start` (unless invoked by another skill) and record batches via `ledger.mjs import`:

```
node scripts/ledger.mjs import - --skill unslop-react <<'EOF'
{"tell":"react-9","action":"merge","file":"src/components/SubmitButton.tsx","what":"SubmitButton into Button variant=\"primary\"","why":"Differs from PrimaryButton only by type=submit","evidence":"4 call sites migrated; tsc and tests green"}
{"tell":"react-17","action":"rewrite","file":"src/components/CartList.tsx","line":22,"why":"Index key on a list that reorders","evidence":"item.id is unique; tests green"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`; the first five need `evidence`. In report-only mode, record findings as `propose`, change no file, and pass report-only to any skill invoked. When a ledger was used and this skill was invoked directly, finish with `node scripts/report.mjs`.

## Report

Under `## unslop-react`, list:

- Fixed: counts by id, plus one `path:line  id  what` line per notable fix.
- Merged: the old component names, the survivor they merged into, and the number of call sites migrated.
- Proposed: `path:line  id  what  ->  suggested change`, with why it needs a decision.
- Kept: `path:line  id  reason`.
- Checks: before and after.
