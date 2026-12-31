---
name: unslop-text
description: "Rewrites prose to strip AI tells: inflated vocabulary, filler, em dashes, previews and recaps, chatbot residue, over-formatting. Use when the user asks to unslop, de-AI, or humanize text, docs, READMEs, posts, emails, or code comments."
---

# Unslop text

A **tell** is a pattern that marks text as machine-written. Each tell has a stable id (`text-10`) defined in [TELLS.md](TELLS.md). Findings and reports cite the ids.

The rewrite changes how the text says things and keeps what it says: every fact, number, name, link, code span, quotation, and the author's register survive.

## Workflow

1. **Scope and waivers.** Use the pasted text or the files the user named. If another skill invoked this one, use the scope it passed. Read `.unslop/waivers.md` if present (`.unslop/config.json` is applied by `scan.mjs`). For "the docs" or "the repo", scan the directory: the scanner covers `.md`, `.mdx`, `.txt`, `.rst`, and `.adoc`, skips dependency/build folders, and skips changelogs unless named explicitly. When the scope is a diff, run scanners with `--diff=<base>` and fix only changed lines. If the scope holds no prose, report "nothing in scope" and stop.
2. **Scan and triage first.**
   - Run `node scripts/scan.mjs --summary <paths>` (with `--diff=<base>` on a diff) for large doc trees, then `node scripts/scan.mjs <paths>` on files with hits. For pasted text, write it to a temp `.md` file first.
   - Read [TELLS.md](TELLS.md) for the tell families that hit and the non-lexical tells (`text-4`, `-6`, `-13`, `-14`, `-21`, `-22`, `-23`, `-24`, `-29`, `-40`).
   - Read every paragraph of the hit files (and all files when scope ≤15 files or exhaustive audit was asked) to judge each hit as a fix or a deliberate keep (quotation, term of art like `robust` in statistics, product name).
3. **Rewrite.** Work one paragraph at a time.
   - Apply each tell's fix. When a fix needs a fact you don't have (a benchmark for `text-6`, a source for `text-3`), list it as an open question. Keep the original claim out of the rewrite until it is answered.
   - Subtract only. The rewrite adds no warmth, joke, opinion, example, or first-person detail the source lacks, and it does not get longer.
   - Don't trade a tell for its neighbor: an em dash for a semicolon or a colon reveal, "leverage" for "harness", three hedges for a certainty the author never claimed, a cut triad for staccato fragments.
   - Keep what is doing work. A hedge stays where the doubt is real, a disagreement or refusal keeps its force, and warnings, legal text, and steps whose order matters stay as literal as they were.
   - Leave code blocks, inline code, front matter, link targets, and quoted material byte-for-byte.
   - In Markdown, changing a heading's case keeps its anchor, but rewording it breaks inbound links. Search the repo for `#anchor` links before rewording a heading.
4. **Verify.** Run `scan.mjs` again. Every remaining hit is a named keep, and every fact, number, and link from the original still appears. If a ledger was used, `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Ledger

Skip the ledger on pasted text or small standalone diffs (≤5 changed files) unless another skill started one or the user asked for `.unslop/report.html`. Otherwise start with `node scripts/ledger.mjs start` (unless invoked by another skill) and record batches via `ledger.mjs import`:

```
node scripts/ledger.mjs import - --skill unslop-text <<'EOF'
{"tell":"text-6","action":"remove","file":"docs/intro.md","line":12,"what":"\"10x faster\" claim","why":"No benchmark backs it","evidence":"no benchmark in the repo; asked the user for a source"}
{"tell":"text-19","action":"rewrite","file":"docs/intro.md","count":7,"why":"Em dashes","evidence":"scan.mjs: 0 text-19 hits after"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`; the first five need `evidence`. In report-only mode, record findings as `propose` and change no file. When a ledger was used and this skill was invoked directly, finish with `node scripts/report.mjs`.

## Report

- Pasted text: reply with the rewritten text, followed by one line per open question.
- Files: edit them in place. For each file, list the tell ids you fixed with counts, then the open questions.

## Scope notes

- Commit messages belong to the `unslop-git` skill and code identifiers to the language skills. In code files, this skill rewrites comment and docstring text only.
- UI copy (buttons, empty states, errors) also follows the copy rules in `unslop-ui`'s `ui-20` and `ui-44` to `ui-48`. Labels, buttons, tabs, and badges are fragments by design, so the sentence rules apply only to full sentences there. When `unslop-ui` invokes this skill, apply both.
