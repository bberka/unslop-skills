---
name: unslop-tests
description: "Audits a test suite and deletes, merges, or rewrites tests that can't catch bugs: tautologies, assertion-free tests, mock echoes, duplicates, stale skips, sleeps, snapshot sprawl. Use when the user asks to unslop, prune, dedupe, or clean up tests, or to find useless, redundant, or flaky tests in any language."
disable-model-invocation: true
---

# Unslop tests

A test earns its place by going **red** when the behavior it names breaks. Slop tests fail that bar in one of three ways:

- They can't go red: tautologies, missing assertions, mock echoes.
- They go red for the wrong reason: coupled to the implementation, or dependent on timing.
- They repeat a stronger test.

Each tell has a stable id (`tests-4`) in [TELLS.md](TELLS.md). Test code in every language is this skill's scope, including the C# test projects that `unslop-csharp` hands over and the `_test.go` files that `unslop-go` leaves alone. `.unslop/waivers.md` and repo conventions override any tell.

The **mutation check** settles any genuine doubt. Break the code under test the way the test claims to guard against (flip a condition, return a constant, drop a call) and run that single test. If it stays green, it can't go red. Revert the mutation every time.

## Workflow

1. **Scope, waivers, and baseline.** The scope is the paths the user named or the invoking skill passed; otherwise, the whole suite. If the scope holds no test files, report "nothing in scope" and stop. Read `.unslop/waivers.md` if present (`.unslop/config.json` is applied by `scan.mjs`). When the scope is a diff, run scanners with `--diff=<base>` and fix only changed lines. Reuse the baseline the invoking skill passed; otherwise run the test suite from a clean worktree and record passed/failed/skipped counts and runtime (report pre-existing failures, don't fix them).
2. **Scan and triage first.**
   - Run `node scripts/scan.mjs --summary <test-paths>` (with `--diff=<base>` on a diff), then full `scan.mjs` on files with hits. It parses test bodies (`it`/`test`, `[Fact]`/`[Theory]`/`[Test]`/`[TestMethod]`, pytest, Go `Test*`) and recognizes same-file assertion helpers; a `tests-2`/`tests-3` hit on a test that calls an external assertion helper is a keep once verified.
   - Read [TELLS.md](TELLS.md) for the tell families that hit and non-lexical tells (`tests-4`, `tests-6`, `tests-10`).
   - Inspect files with hits plus the largest test files and test files targeting the same unit (for `tests-10` duplicates); skip zero-hit small test files on large suites (>15 files) unless exhaustive audit was asked. Give each inspected test a verdict (keep, rewrite, merge, or delete) with its tell id.
3. **Confirm ambiguous cases with mutations.** Run the mutation check only on delete or rewrite candidates whose uselessness isn't self-evident from reading the code (skip mutation checks for obvious tautologies, assertion-free tests, and pure duplicates). Revert every mutation and verify `git diff` leaves no production code modified.
4. **Apply.**
   - Delete what can't go red.
   - Merge copy-pasted variants into a table-driven test.
   - Rewrite sleeps with fake timers or condition waits.
   - Rewrite implementation-coupled tests through the public interface.
   - Skipped tests: unskip ones that pass, delete ones whose subject is gone, and ask the user about the rest.
5. **Verify.** Run the test suite once after edits (or per batch on large suites). The suite is green, skipped count went down (or remaining skips have linked issues), and any coverage drop from deleting padding (`tests-6`) is noted. If a ledger was used, `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Rules

- Test code is the scope. When a fix seems to need a production-code change (a seam for a clock, an injectable client), list it as a proposal.
- Repo conventions and `.unslop/waivers.md` override tells. A style guide that mandates AAA comments keeps them.

## Ledger

Skip the ledger on small standalone diffs (≤5 changed files) unless another skill started one or the user asked for `.unslop/report.html`. Otherwise start with `node scripts/ledger.mjs start` (unless invoked by another skill) and record batches via `ledger.mjs import`:

```
node scripts/ledger.mjs import - --skill unslop-tests <<'EOF'
{"tell":"tests-4","action":"remove","file":"tests/UserServiceTests.cs","what":"GetsUser","why":"Asserts the value the mock was told to return","evidence":"mutation: Get returns null, test stayed green"}
{"tell":"tests-10","action":"merge","file":"tests/parse.test.ts","what":"6 date cases into one it.each","why":"Same assertion, different literal","evidence":"it.each with 6 rows; suite green"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`; the first five need `evidence`. In report-only mode, record findings as `propose` and change no file. When a ledger was used and this skill was invoked directly, finish with `node scripts/report.mjs`.

## Report

A table, one row per changed test, matching the ledger entries:

```
| Test                                  | Verdict | Tell     | Evidence                                |
| cart.test.ts › "works"                | delete  | tests-2  | no assertion                            |
| UserServiceTests.GetsUser             | delete  | tests-4  | mutation: return null, still green      |
| parse.test.ts › 6 date cases          | merge   | tests-10 | now one it.each with 6 rows             |
```

Then give counts before and after (tests, skipped, runtime, coverage), the proposals, and the questions about skipped tests.
