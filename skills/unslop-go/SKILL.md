---
name: unslop-go
description: "Finds and removes AI slop in Go code: an interface for every struct, forwarding service layers, getters and setters, map[string]any, log-and-return errors, errors wrapped with %v, swallowed errors, panics in libraries, dropped contexts, goroutine ceremony, hand-written helpers the standard library has, restating doc comments, dead code, god files, package-level state, layering violations, layer-first packages. Use when the user asks to unslop, de-slop, or clean up a Go codebase, module, or service, or to audit one for slop."
disable-model-invocation: true
---

# Unslop Go

Slop is code that exists because generating it was cheap, not because the program needs it. In Go it is mostly another language's habits: an interface beside every struct, a service that forwards to a repository, an error logged and returned at each layer, a goroutine and a channel around work that runs in order, a comment that repeats the function's name. Apply the **deletion test** to anything flagged: if deleting or inlining it changes no behavior and costs a reader no information, it is slop.

Each tell has a stable id (`go-9`) in [TELLS.md](TELLS.md). Every fix is a **refactor**: behavior and exported API stay identical, and the build, `go vet`, and the tests stay green. The repo's lint config (`.golangci.yml`, `staticcheck.conf`), `gofmt`, `.unslop/waivers.md`, and documented standards override any tell. `_test.go` files belong to the `unslop-tests` skill.

## Workflow

1. **Scope and waivers.** Use the paths the user named, or the scope the invoking skill passed. Otherwise ask whether to cover this branch's changes or the whole module. If the scope holds no Go source files outside tests, report "nothing in scope" and stop. Read `.unslop/waivers.md` if present (`.unslop/config.json` is applied by `scan.mjs`). When the scope is a diff, run scanners with `--diff=<base>` and fix only changed lines.
2. **Baseline.** Reuse the baseline the invoking skill passed. Otherwise, from a clean worktree, run `go build ./...`, `go vet ./...`, and `go test ./...` in each module, plus the repo's lint command when present. Note the `go` version in each `go.mod`, and whether each package is exported or under `internal/`/`cmd/`.
3. **Scan and triage first.**
   - Run `node scripts/scan.mjs --summary <paths>` (with `--diff=<base>` on a diff), then full `scan.mjs` on files with hits. It reads `go.mod` and lint configs, and skips tests, generated files, mocks, and `vendor/`.
   - Read [TELLS.md](TELLS.md) for the tell families that hit and the non-lexical tells (`go-1`, `go-2`, `go-4`, `go-14`, `go-22`, `go-26`).
   - Run `go vet ./...`, and `staticcheck ./...` if already installed (skip `go run ...@latest` cold downloads on small diffs ≤10 files unless requested; same for `deadcode@latest` and `npx jscpd`). On Go 1.26+ full passes, run `go fix -diff ./...` (`go-21`).
   - **Targeted reading:** inspect files with hits plus the largest/highest-churn files for non-lexical tells; skip zero-hit files on large scopes (>15 files) unless exhaustive audit was asked. For `go-1`, list interfaces in scope (`rg "type \w+ interface"`) and count implementations/test doubles.
   - On non-diff scopes, check architecture once: `go list ./...` for `go-19`, and `git log --stat -20` for `go-16`.
4. **Fix in batches,** with the smallest blast radius first:
   1. Residue and dead code: `go-8`, `go-23` to `go-25`.
   2. Local idioms: `go-20` to `go-22`, then `go-9` and `go-10`.
   3. Structure: `go-1` to `go-7`, `go-11` to `go-13`, `go-15`.
   4. Architecture: `go-14`, `go-16` to `go-19`. These move files or change import paths, so they are proposals (step 5) unless the user asked for the restructuring.

   On small diffs (≤5 files), run `gofmt -l .` and `go build ./... && go vet ./... && go test ./...` once after edits; on larger refactors, run them after each batch (add `-race` after concurrency changes). If a batch goes red, fix or revert it and record why. When you delete dead code, delete tests that only exercised it.
5. **Propose instead of fixing** anything that changes or removes an exported name in a package imported from outside the module, changes what an error wraps or what a caller can match with `errors.Is`, turns a panic or an exit into a returned error across a package boundary, changes how many goroutines run, raises the `go` version in `go.mod`, or reshapes the packages. List these with the reason.
6. **Verify.** Build, `go vet`, lint, and tests match the baseline, and `gofmt -l .` prints nothing. Rerun `scan.mjs`; remaining hits are justified keeps. If a ledger was used, `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Ledger

Skip the ledger on small standalone diffs (≤5 changed files) unless another skill started one or the user asked for `.unslop/report.html`. Otherwise start with `node scripts/ledger.mjs start` (unless invoked by another skill) and record batches via `ledger.mjs import`:

```
node scripts/ledger.mjs import - --skill unslop-go <<'EOF'
{"tell":"go-1","action":"remove","file":"internal/order/service.go","line":14,"what":"Service interface; NewService returns *service","why":"One implementation and no test double","evidence":"rg 'order.Service': 3 uses, all the constructor's result; go build and go test green"}
{"tell":"go-23","action":"remove","file":"internal/order/store.go","count":9,"why":"Doc comments restate the function names","evidence":"comments only; go vet green"}
{"tell":"go-9","action":"propose","file":"internal/order/store.go","line":52,"what":"Wrap with %w instead of %v","why":"Callers could then match the driver's errors, which changes what the package exposes"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`; the first five need `evidence`. In report-only mode, record findings as `propose` and change no file. When a ledger was used and this skill was invoked directly, finish with `node scripts/report.mjs`.

## Report

```
## unslop-go
Fixed:    go-23 x41, go-9 x12, go-1 x3 ...   (one line per notable fix: path:line  id  what)
Proposed: path:line  go-11  what  ->  suggested change  (why it needs a decision)
Kept:     path:line  go-18  reason
Checks:   build ok, vet 0 (baseline 2), tests 212/212 (baseline 212/212)
```
