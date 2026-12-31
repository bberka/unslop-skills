---
name: unslop-rust
description: "Finds and removes AI slop in Rust code: clone and Arc<Mutex> used to quiet the borrow checker, unwrap in shipped paths, String and Box<dyn Error> errors, swallowed Results, allow(dead_code), blocking calls in async code, getters and setters, one-impl traits, utils modules, outdated idioms (lazy_static, extern crate, async_trait), restating doc comments, dead code, god files, global state, layering violations. Use when the user asks to unslop, de-slop, or clean up a Rust codebase, crate, or workspace, or to audit one for slop."
disable-model-invocation: true
---

# Unslop Rust

Slop is code that exists because generating it was cheap, not because the program needs it. In Rust it is mostly whatever made the compiler stop complaining: a `.clone()` at every borrow error, `Arc<Mutex<T>>` around state one owner could hold, `.unwrap()` where an error should travel, `#[allow(dead_code)]` over code nothing calls, and a doc comment that repeats the function's name. Apply the **deletion test** to anything flagged: if deleting or inlining it changes no behavior and costs a reader no information, it is slop.

Each tell has a stable id (`rs-11`) in [TELLS.md](TELLS.md). Every fix is a **refactor**: behavior and public API stay identical, and the build, clippy, and the tests stay green. The repo's lint settings (`[lints]` in `Cargo.toml`, `clippy.toml`, `rustfmt.toml`), `.unslop/waivers.md`, and documented standards override any tell. Test code is out of scope: the scanner skips `#[cfg(test)]` modules, `#[test]` functions, `tests/`, and `benches/`, and so do the fixes.

## Workflow

1. **Scope and waivers.** Use the paths the user named, or the scope the invoking skill passed. Otherwise ask whether to cover this branch's changes or the whole workspace. If the scope holds no Rust source files outside tests, report "nothing in scope" and stop. Read `.unslop/waivers.md` if present (`.unslop/config.json` is applied by `scan.mjs`). When the scope is a diff, run scanners with `--diff=<base>` and fix only changed lines.
2. **Baseline.** Reuse the baseline the invoking skill passed. Otherwise, from a clean worktree, run `cargo build --all-targets`, `cargo clippy --all-targets`, and `cargo test` on the workspace (adding `--all-features` when CI does). Note each crate's `edition`, `rust-version`, and whether it is a published library or binary.
3. **Scan and triage first.**
   - Run `node scripts/scan.mjs --summary <paths>` (with `--diff=<base>` on a diff), then full `scan.mjs` on files with hits. It reads `Cargo.toml` and skips test code, generated files, `target/`, and build scripts.
   - Read [TELLS.md](TELLS.md) for the tell families that hit and the non-lexical tells (`rs-1`, `rs-2`, `rs-5`, `rs-6`, `rs-14`, `rs-15`, `rs-27`).
   - Run `cargo clippy --all-targets -- -W clippy::redundant_clone -W clippy::needless_pass_by_value -W clippy::unused_async -W clippy::undocumented_unsafe_blocks -W clippy::cast_possible_truncation` (`rs-1`, `rs-3`, `rs-14`), and inspect `cargo check` dead-code warnings + `#[allow(` (`rs-4`, `rs-10`).
   - Run `cargo machete` (if installed) and `npx jscpd --min-tokens 60 --format rust <paths>` (skip cold `npx` downloads on small diffs ≤10 files unless requested).
   - **Targeted reading:** inspect files with hits plus the largest/highest-churn files for non-lexical tells; skip zero-hit files on large scopes (>15 files) unless exhaustive audit was asked. For `rs-6`, count trait implementations in scope.
   - On non-diff scopes, check architecture once: `ls src` for `rs-20`, and `git log --stat -20` for `rs-17`.
4. **Fix in batches,** with the smallest blast radius first:
   1. Residue and dead code: `rs-4`, `rs-10`, `rs-24` to `rs-26`.
   2. Local idioms: `rs-21` to `rs-23`, then `rs-1`, `rs-12`, and `rs-13`.
   3. Structure: `rs-2`, `rs-3`, `rs-5` to `rs-9`, `rs-11`, `rs-14`, `rs-16`.
   4. Architecture: `rs-15`, `rs-17` to `rs-20`. These move modules or change paths, so they are proposals (step 5) unless the user asked for the restructuring.

   On small diffs (≤5 files), run `cargo fmt --check`, `cargo clippy --all-targets`, and `cargo test` once after edits; on larger refactors, run them after each batch. If a batch goes red, fix or revert it and record why. Removing an `#[allow]` shows hidden warnings: fix those in the same batch.
5. **Propose instead of fixing** anything that changes or removes a `pub` item in a library, changes an error type callers match on, turns a panic into a returned error across a crate boundary, changes what is `Send` or `Sync`, adds or drops a dependency or feature, raises `rust-version` or edition, or reshapes modules. List these with the reason.
6. **Verify.** Build, clippy, and tests match the baseline with no new warnings, and `cargo fmt --check` passes. Rerun `scan.mjs`; remaining hits are justified keeps. If a ledger was used, `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Ledger

Skip the ledger on small standalone diffs (≤5 changed files) unless another skill started one or the user asked for `.unslop/report.html`. Otherwise start with `node scripts/ledger.mjs start` (unless invoked by another skill) and record batches via `ledger.mjs import`:

```
node scripts/ledger.mjs import - --skill unslop-rust <<'EOF'
{"tell":"rs-1","action":"rewrite","file":"src/order/store.rs","line":31,"what":"find takes &str instead of &String; two callers lose a clone","why":"The function only reads the id","evidence":"cargo clippy clean; cargo test 88/88"}
{"tell":"rs-4","action":"remove","file":"src/order/mod.rs","count":3,"why":"allow(dead_code) hid three functions nothing calls","evidence":"rg -w for each name: 0 callers; cargo check: no new warnings"}
{"tell":"rs-12","action":"propose","file":"src/lib.rs","line":12,"what":"Return OrderError instead of Box<dyn Error> from load","why":"Changes the public signature of a published crate"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`; the first five need `evidence`. In report-only mode, record findings as `propose` and change no file. When a ledger was used and this skill was invoked directly, finish with `node scripts/report.mjs`.

## Report

```
## unslop-rust
Fixed:    rs-24 x37, rs-1 x14, rs-4 x3 ...   (one line per notable fix: path:line  id  what)
Proposed: path:line  rs-12  what  ->  suggested change  (why it needs a decision)
Kept:     path:line  rs-11  reason
Checks:   build ok, clippy 0 warnings (baseline 6), tests 88/88 (baseline 88/88)
```
