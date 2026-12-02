---
name: unslop-rust
description: "Finds and removes AI slop in Rust code: clone and Arc<Mutex> used to quiet the borrow checker, unwrap in shipped paths, String and Box<dyn Error> errors, swallowed Results, allow(dead_code), blocking calls in async code, getters and setters, one-impl traits, utils modules, outdated idioms (lazy_static, extern crate, async_trait), restating doc comments, dead code, god files, global state, layering violations. Use when the user asks to unslop, de-slop, or clean up a Rust codebase, crate, or workspace, or to audit one for slop."
---

# Unslop Rust

Slop is code that exists because generating it was cheap, not because the program needs it. In Rust it is mostly whatever made the compiler stop complaining: a `.clone()` at every borrow error, `Arc<Mutex<T>>` around state one owner could hold, `.unwrap()` where an error should travel, `#[allow(dead_code)]` over code nothing calls, and a doc comment that repeats the function's name. Apply the **deletion test** to anything flagged: if deleting or inlining it changes no behavior and costs a reader no information, it is slop.

Each tell has a stable id (`rs-11`) in [TELLS.md](TELLS.md). Every fix is a **refactor**: behavior and public API stay identical, and the build, clippy, and the tests stay green. The repo's lint settings (`[lints]` in `Cargo.toml`, `clippy.toml`, `rustfmt.toml`) and documented standards override any tell. Test code is out of scope: the scanner skips `#[cfg(test)]` modules, `#[test]` functions, `tests/`, and `benches/`, and so do the fixes.

## Workflow

1. **Scope.** Use the paths the user named, or the scope the invoking skill passed. Otherwise ask whether to cover this branch's changes or the whole workspace. If the scope holds no Rust source files outside tests, report "nothing in scope" and stop. When the scope is a diff (a PR, a branch, or uncommitted work), run the scanners with `--diff=<base>` and fix only the lines the diff changed, as `unslop-diff` describes.
2. **Baseline.** Reuse the baseline the invoking skill passed. Otherwise, from a clean worktree, run `cargo build --all-targets`, `cargo clippy --all-targets`, and `cargo test` on the workspace, adding `--all-features` when the crate's CI does, and record warnings, errors, and test counts. Note each crate's `edition` and `rust-version`, whether it has a library target (its `pub` items are a contract) or only binaries, and whether it is published. Done when all of that is written down, including failures that already existed. Those are reported, not fixed.
3. **Load the tells.** Read [TELLS.md](TELLS.md) in full.
4. **Scan.**
   - Run `node scripts/scan.mjs <paths>` for lexical tells, with `--exclude <path>` for each excluded area. It reads the nearest `Cargo.toml`, so it tells library code from binaries (`rs-11`, `rs-12`, `rs-26`), holds the version-bound tells to the crate's `rust-version` (`rs-22`), and checks only private items for restating docs where the crate warns on `missing_docs` (`rs-24`). It skips test code, generated files, `target/`, and build scripts.
   - Run `cargo clippy --all-targets -- -W clippy::redundant_clone -W clippy::needless_pass_by_value -W clippy::unused_async -W clippy::undocumented_unsafe_blocks -W clippy::cast_possible_truncation` for what the default lints leave off (`rs-1`, `rs-3`, `rs-14`). The default set already covers most of `rs-6` and `rs-21`, and the `await_holding_lock` half of `rs-14`. Flags on the command line change nothing in the repo.
   - Read the `cargo check` warnings for dead code (`rs-10`). Search for `#[allow(` first (`rs-4`): an allowed warning is one the compiler no longer prints.
   - Run `cargo machete` when it is installed for dependencies nothing imports (`rs-10`). Its list is a candidate list: a crate used only through a macro or a feature can look unused.
   - Run `npx jscpd --min-tokens 60 --format rust <paths>` for clones (`rs-9`).
   - Then read every file in scope for the tells no tool sees: `rs-5`, `rs-6`, `rs-15`, `rs-27`, which clones in `rs-1` and locks in `rs-2` are needed, and the awaits in a loop of `rs-14`. Start with the files that have the most hits.
   - For the architecture tells, look at the shape once: `ls src` (or each crate's) for `rs-20`, and `git log --stat -20` for `rs-17`.

   For `rs-6`, list every trait and count its implementations and test doubles across the workspace (`rg "^\s*(pub )?trait "` and `rg "impl .* for "`). Done when every file is read and every hit is judged.
5. **Fix in batches,** with the smallest blast radius first:
   1. Residue and dead code: `rs-4`, `rs-10`, `rs-24` to `rs-26`.
   2. Local idioms: `rs-21` to `rs-23`, then `rs-1`, `rs-12`, and `rs-13`.
   3. Structure: `rs-2`, `rs-3`, `rs-5` to `rs-9`, `rs-11`, `rs-14`, `rs-16`.
   4. Architecture: `rs-15`, `rs-17` to `rs-20`. These move modules or change paths, so they are proposals (step 6) unless the user asked for the restructuring.

   After each batch, run `cargo fmt --check`, `cargo clippy --all-targets`, and `cargo test`. If a batch goes red, fix it or revert it and record why. Removing an `#[allow]` shows the warnings it hid: fix those in the same batch. When you delete dead code, delete the tests that only exercised it.
6. **Propose instead of fixing** anything that changes or removes a `pub` item in a library, changes an error type callers match on, turns a panic into a returned error across a crate boundary (the signature changes), changes what is `Send` or `Sync`, adds or drops a dependency or a feature, raises `rust-version` or the edition, or reshapes the modules. List these with the reason.
7. **Verify.** Build, clippy, and tests match the baseline with no new warnings, and `cargo fmt --check` passes. Rerun the scanners; every remaining hit is a keep you can justify. `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Ledger

Unless another skill invoked this one, run `node scripts/ledger.mjs start` before the first change. It records the starting commit, which the report diffs against, and archives any earlier run. Record every change, keep, and proposal in batches: after each fix batch (and once for the keeps and proposals), write all its entries in one call, one JSON line per entry (`--help` lists the fields):

```
node scripts/ledger.mjs import - --skill unslop-rust <<'EOF'
{"tell":"rs-1","action":"rewrite","file":"src/order/store.rs","line":31,"what":"find takes &str instead of &String; two callers lose a clone","why":"The function only reads the id","evidence":"cargo clippy clean; cargo test 88/88"}
{"tell":"rs-4","action":"remove","file":"src/order/mod.rs","count":3,"why":"allow(dead_code) hid three functions nothing calls","evidence":"rg -w for each name: 0 callers; cargo check: no new warnings"}
{"tell":"rs-12","action":"propose","file":"src/lib.rs","line":12,"what":"Return OrderError instead of Box<dyn Error> from load","why":"Changes the public signature of a published crate"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`. The first five need `evidence`: the command or check that showed the change was safe. One mechanical fix repeated in one file shares an entry with `count`. An invalid entry rejects the whole batch with its number, so fix it and resend the batch. Unless another skill invoked this one, finish with `node scripts/report.mjs` and give the user the path to `.unslop/report.html`. It shows every change with its reason, evidence, and diff, and lists any changed file that has no entry. When the user or the invoking skill asks for a report only, record each finding as `propose` with its fix in `what`, change no file, skip the fix and verify steps, and pass the same instruction to any skill this one invokes.

## Report

```
## unslop-rust
Fixed:    rs-24 x37, rs-1 x14, rs-4 x3 ...   (one line per notable fix: path:line  id  what)
Proposed: path:line  rs-12  what  ->  suggested change  (why it needs a decision)
Kept:     path:line  rs-11  reason
Checks:   build ok, clippy 0 warnings (baseline 6), tests 88/88 (baseline 88/88)
```
