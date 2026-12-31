---
name: unslop-ui
description: "Diff-scoped UI/chart/product/token scanner and cleanup; delegates full visual and mobile audits to unslop-anything when installed."
disable-model-invocation: true
---

# Unslop UI

UI slop is what a generated interface looks like when nothing about the subject shaped it. Tells are indexed in [TELLS.md](TELLS.md) and split into four on-demand guides:

- [reference/template.md](reference/template.md): taste calls (`ui-1`–`ui-12`, `ui-22`–`ui-25`, `ui-27`–`ui-42`). Propose a direction before restyling.
- [reference/craft.md](reference/craft.md): bugs (`ui-13`–`ui-21`, `ui-26`, `ui-43`). Fix without asking.
- [reference/copy-charts.md](reference/copy-charts.md): copy, state, and charts (`ui-44`–`ui-54`) plus [EXAMPLES.md](EXAMPLES.md). Fix without asking.
- [reference/product.md](reference/product.md): product decisions nobody made (`ui-55`–`ui-58`). Record as proposals.

The project's design system, `.unslop/waivers.md`, and the user's brief override every list.

## Handoff to `unslop-anything`

Check if `../unslop-anything/SKILL.md` is installed.

- **Full visual, UX, restyle, or native mobile pass** (not `--diff` line-only): delegate the visual/UX audit and treatment to `unslop-anything` (`review`, `treat`, `style`, `scan`, or `chart`). Use its `dom-probe.js` for one-pass browser checks and `record.js` before/after edits so no link, field, handler, route, or test ID drops. Pair it with `unslop-ui`'s extras only where relevant: `tokens.mjs` scale counts, chart tells (`ui-50`–`ui-54`), and product tells (`ui-55`–`ui-58`).
- **`--diff=<base>` pass or when `unslop-anything` is absent:** run the self-contained workflow below.

## Workflow

1. **Waivers and subject.** Read `.unslop/waivers.md` (and `.unslop-anything/chart.md` if present); never re-flag accepted decisions. From the README, brief, or user, write down in one sentence each: what the product is, who uses it, and the screen's one job.
2. **Scan and measure first.** If the scope holds no markup, styles, components, or chart configs and the user gave no images, report "nothing in scope" and stop.
   - Run `node scripts/scan.mjs --summary <paths>` (add `--diff=<base>` on a diff, `--exclude <path>` for exclusions). Run full `node scripts/scan.mjs <paths>` on the files with hits.
   - On non-diff scopes (or when CSS/tokens changed), run `node scripts/tokens.mjs <ui-src>` for distinct colors, neutrals, radii, shadows, fonts, sizes, weights (budget of 3: `ui-39`), opacity levels, unused CSS variables, and reduced-motion coverage.
   - Load ONLY the `reference/*.md` files whose families triggered or apply to the scope (skip `template.md` on a small craft/diff pass; skip `copy-charts.md` if there are no charts or copy changes; skip `product.md` on marketing pages).
3. **Inspect hotspots.** Take screenshots at 1440px and 375px when a browser is available on full UI passes (or run `../unslop-anything/scripts/dom-probe.js` if installed). For code-only or diff passes, inspect the hit files and changed screens directly; skip zero-hit files unless the scope is small (≤15 files) or the user asked for an exhaustive audit.
4. **Findings.** List each finding as `screen or path:line  ui-N  what  ->  fix`, tagged craft, template, or product. Size the job: many template tells call for a short direction first; a mostly designed screen gets targeted fixes inside its existing system; a clean screen gets no edit.
5. **Fix craft, copy, and chart tells.**
   - If `../unslop-anything/scripts/record.js` is installed and you are editing markup, snapshot wiring first (`node ../unslop-anything/scripts/record.js <paths>`) and check it after (`--check`).
   - Map raw values onto the existing scale, collapse opacity stacks (`ui-26`), add missing states, restore visible focus and semantics, fix contrast to WCAG AA, and respect `prefers-reduced-motion`.
   - Cut copy/state tells (`ui-44`–`ui-49`) and chart tells (`ui-50`–`ui-54`, keeping chart type, data, and series colors). For full sentences of user-facing copy, apply `../unslop-text/SKILL.md` rules alongside `ui-20`.
6. **Template and product tells.** For heavy template restyles, propose a 4–6 color palette, type scale, layout idea, and signature element and wait for approval unless redesign was already asked. Record product tells (`ui-55`–`ui-58`) as `propose` entries; change no file for them until approved.
7. **Verify.** Re-run build, lint, and tests (once after edits on small diffs; per batch on large refactors). Re-run `scan.mjs` (and `tokens.mjs` when tokens changed) and `record.js --check` if recorded. Check that no deletion left an empty wrapper, unused import, or unlabeled control.

## Cut first, write little

Deleting is the default fix for copy. Where a tell says rewrite (`ui-20`, `ui-48`, `ui-50`), state only facts the source already holds.

- Delete any wrapper, spacing, or import that existed only for a deleted element.
- Keep `aria-label`, `alt`, `title` on icon buttons, and screen-reader-only text; move cut visible text into `aria-label` if it was the only accessible name.
- Keep a visible `<label>` tied to every form input.
- Edit copy from data, props, i18n files, or a CMS at its source (or propose), never hard-coded in the component.

## Image or mockup only

With no code, run steps 1–4 (or delegate to `unslop-anything review`) and deliver the findings as a critique with concrete alternatives tied to the subject.

## Ledger

Skip the ledger on small standalone diffs (≤5 changed files) unless the invoking skill started one or the user asked for `.unslop/report.html`. Otherwise start with `node scripts/ledger.mjs start` (unless invoked by another skill) and record batches via `ledger.mjs import`:

```
node scripts/ledger.mjs import - --skill unslop-ui <<'EOF'
{"tell":"ui-13","action":"rewrite","file":"src/components/Card.tsx","line":8,"what":"bg-[#5b5bd6] to bg-primary","why":"Raw hex duplicates the primary token","evidence":"tokens.mjs: colors 23 to 22; screenshot unchanged"}
{"tell":"ui-2","action":"propose","file":"src/routes/index.svelte","what":"Replace the gradient hero with the product screenshot","why":"Template hero; restyling needs approval"}
{"tell":"ui-58","action":"propose","file":"src/routes/tasks/[id].svelte","line":41,"what":"Link the project name to /projects/[id]","why":"Plain text while the route exists; adds navigation, so it needs approval"}
EOF
```

In report-only mode, record findings as `propose` and change no file. When a ledger was used and this skill was invoked directly, finish with `node scripts/report.mjs`.

## Report

Group by screen and list: craft fixes made, template and product proposals, token counts before/after (when measured), and anything left open.
