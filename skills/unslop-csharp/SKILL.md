---
name: unslop-csharp
description: "Finds and removes AI slop in C# and .NET code: interface-per-class, forwarding service layers, DTO sprawl, blocking on async, log-and-rethrow, null-check noise, restating XML docs, dead code, god files, static mutable state, layering violations, layer-first folders. Use when the user asks to unslop, de-slop, or clean up a C#, .NET, or ASP.NET Core codebase, or to audit one for slop."
disable-model-invocation: true
---

# Unslop C#

Slop is code that exists because generating it was cheap, not because the program needs it. Examples are an interface for every class, a service that forwards to a manager that forwards to a repository, a `try/catch` that logs and rethrows at every layer, and XML docs that repeat the method name. Apply the **deletion test** to anything flagged: if deleting or inlining it changes no behavior and costs a reader no information, it is slop.

Each tell has a stable id (`cs-2`) in [TELLS.md](TELLS.md). Every fix is a **refactor**: behavior and public API stay identical, and the build and tests stay green. `.editorconfig`, `Directory.Build.props` analyzer settings, `.unslop/waivers.md`, and documented repo standards override any tell. Test projects belong to the `unslop-tests` skill.

## Workflow

1. **Scope and waivers.** Use the paths the user named, or the scope the invoking skill passed. Otherwise ask whether to cover this branch's changes or the whole solution. If the scope holds no C# source files outside test projects, report "nothing in scope" and stop. Read `.unslop/waivers.md` if present (`.unslop/config.json` is applied by `scan.mjs`). When the scope is a diff, run scanners with `--diff=<base>` and fix only changed lines.
2. **Baseline.** Reuse the baseline the invoking skill passed. Otherwise, from a clean worktree, run `dotnet build` and `dotnet test` on the solution and record warnings, errors, and test counts. Note `LangVersion`, target framework, nullable reference types, and whether each project is a library or an app.
3. **Scan and triage first.**
   - Run `node scripts/scan.mjs --summary <paths>` (with `--diff=<base>` on a diff), then full `scan.mjs` on files with hits. It reads the nearest `.csproj` and skips generated files and test projects.
   - Read [TELLS.md](TELLS.md) for the tell families that hit and the non-lexical tells (`cs-1` to `cs-4`, `cs-6`, `cs-11`, `cs-13`, `cs-20`, `cs-21`).
   - **Whole-solution analyzers (full passes or when requested):** skip slow solution-wide tools on small diffs (≤10 changed files) unless asked. On full passes, run `node scripts/dead-code.mjs <solution-or-project>` (`cs-7`), `dotnet format <solution-or-project> --verify-no-changes --severity info --no-restore` (`cs-13`), and `npx jscpd --min-tokens 60 --format csharp --similarity <paths>` (`cs-6`, if locally installed or requested).
   - **Targeted reading:** inspect files with hits plus the largest/highest-churn files for non-lexical tells; skip zero-hit files on large scopes (>15 files) unless exhaustive audit was asked. For `cs-1`, list `interface I...` in scope and count implementations/test doubles across the solution.
   - On non-diff scopes, check architecture once: `ls src/*/` and project references for `cs-26`/`cs-24`, and `git log --stat -20` for `cs-23`.
4. **Fix in batches,** with the smallest blast radius first:
   1. Residue and dead code: `cs-7`, `cs-16` to `cs-19`.
   2. Local idioms: `cs-8` to `cs-15`.
   3. Structure: `cs-1` to `cs-6`, `cs-22`.
   4. Architecture: `cs-21`, `cs-23` to `cs-26`. These move files or change project references, so they are proposals (step 5) unless the user asked for the restructuring.

   Removing an interface or a layer means updating the DI registrations in `Program.cs` or the `ServiceCollection` extensions. On small diffs (≤5 files), run `dotnet build` and `dotnet test` once after edits; on larger refactors, run them after each batch. If a batch goes red, fix or revert it and record why.
5. **Propose instead of fixing** anything that changes a public API in a library, alters the exception or logging behavior that operators depend on, enables nullable reference types project-wide, or reshapes the architecture. List these with the reason.
6. **Verify.** The build has no new warnings, tests match the baseline, and `scan.mjs` shows only justified keeps. If a ledger was used, `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Ledger

Skip the ledger on small standalone diffs (≤5 changed files) unless another skill started one or the user asked for `.unslop/report.html`. Otherwise start with `node scripts/ledger.mjs start` (unless invoked by another skill) and record batches via `ledger.mjs import`:

```
node scripts/ledger.mjs import - --skill unslop-csharp <<'EOF'
{"tell":"cs-1","action":"delete-file","file":"src/Orders/IOrderService.cs","why":"One implementation and no test double","evidence":"rg IOrderService: 1 implementation, 0 mocks; DI updated; build and tests green"}
{"tell":"cs-16","action":"remove","file":"src/Orders/OrderService.cs","count":12,"why":"XML docs restate member names","evidence":"comments only; build green"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`; the first five need `evidence`. In report-only mode, record findings as `propose` and change no file. When a ledger was used and this skill was invoked directly, finish with `node scripts/report.mjs`.

## Report

```
## unslop-csharp
Fixed:    cs-16 x58, cs-7 x31, cs-2 x4 ...   (one line per notable fix: path:line  id  what)
Proposed: path:line  cs-1  what  ->  suggested change  (why it needs a decision)
Kept:     path:line  cs-9  reason
Checks:   build 0 errors, 12 warnings (baseline 19), tests 340/340 (baseline 340/340)
```
