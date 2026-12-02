---
name: unslop-go
description: "Finds and removes AI slop in Go code: an interface for every struct, forwarding service layers, getters and setters, map[string]any, log-and-return errors, errors wrapped with %v, swallowed errors, panics in libraries, dropped contexts, goroutine ceremony, hand-written helpers the standard library has, restating doc comments, dead code, god files, package-level state, layering violations, layer-first packages. Use when the user asks to unslop, de-slop, or clean up a Go codebase, module, or service, or to audit one for slop."
---

# Unslop Go

Slop is code that exists because generating it was cheap, not because the program needs it. In Go it is mostly another language's habits: an interface beside every struct, a service that forwards to a repository, an error logged and returned at each layer, a goroutine and a channel around work that runs in order, a comment that repeats the function's name. Apply the **deletion test** to anything flagged: if deleting or inlining it changes no behavior and costs a reader no information, it is slop.

Each tell has a stable id (`go-9`) in [TELLS.md](TELLS.md). Every fix is a **refactor**: behavior and exported API stay identical, and the build, `go vet`, and the tests stay green. The repo's lint config (`.golangci.yml`, `staticcheck.conf`), `gofmt`, and documented standards override any tell. `_test.go` files belong to the `unslop-tests` skill.

## Workflow

1. **Scope.** Use the paths the user named, or the scope the invoking skill passed. Otherwise ask whether to cover this branch's changes or the whole module. If the scope holds no Go source files outside tests, report "nothing in scope" and stop. When the scope is a diff (a PR, a branch, or uncommitted work), run the scanners with `--diff=<base>` and fix only the lines the diff changed, as `unslop-diff` describes.
2. **Baseline.** Reuse the baseline the invoking skill passed. Otherwise, from a clean worktree, run `go build ./...`, `go vet ./...`, and `go test ./...` in each module, plus the repo's own lint command when it has one, and record the results. Note the `go` version in each `go.mod`, and whether each package is imported from outside the module (exported names are a contract) or lives under `internal/` or `cmd/`. Done when all of that is written down, including failures that already existed. Those are reported, not fixed.
3. **Load the tells.** Read [TELLS.md](TELLS.md) in full.
4. **Scan.**
   - Run `node scripts/scan.mjs <paths>` for lexical tells, with `--exclude <path>` for each excluded area. It reads the nearest `go.mod`, so the version-bound tells (`go-7`, `go-21`, `go-22`) fire only where the module's Go version has the replacement, and it reads the lint config for `go-23`. It skips tests, generated files, mocks, and `vendor/`.
   - Run `go vet ./...`, and `staticcheck ./...` when it is installed (`go run honnef.co/go/tools/cmd/staticcheck@latest ./...` otherwise, which downloads it), for `go-8`, `go-13`, and `go-20`.
   - Run `go run golang.org/x/tools/cmd/deadcode@latest ./...` for functions no `main` reaches (`go-8`). It needs a `main` package to start from; in a library its list is a candidate list, since callers outside the module are invisible to it.
   - On Go 1.26 or later, run `go fix -diff ./...` for outdated idioms (`go-21`). It prints the changes and writes nothing.
   - Run `npx jscpd --min-tokens 60 --format go <paths>` for clones (`go-7`).
   - Then read every file in scope for the tells no tool sees: `go-2`, `go-4`, `go-14`, the consumer side of `go-1`, the missing-`Close` half of `go-22`, and the names in `go-26`. Start with the files that have the most hits.
   - For the architecture tells, look at the shape once: `go list ./...` for `go-19`, and `git log --stat -20` for `go-16`.

   For `go-1`, list every interface and count its implementations and test doubles across the module (`rg "type \w+ interface"`). Done when every file is read and every hit is judged.
5. **Fix in batches,** with the smallest blast radius first:
   1. Residue and dead code: `go-8`, `go-23` to `go-25`.
   2. Local idioms: `go-20` to `go-22`, then `go-9` and `go-10`.
   3. Structure: `go-1` to `go-7`, `go-11` to `go-13`, `go-15`.
   4. Architecture: `go-14`, `go-16` to `go-19`. These move files or change import paths, so they are proposals (step 6) unless the user asked for the restructuring.

   Run `gofmt -l .` and `go build ./... && go vet ./... && go test ./...` after each batch, with `-race` on the test run after a concurrency change. If a batch goes red, fix it or revert it and record why. When you delete dead code, delete the tests that only exercised it.
6. **Propose instead of fixing** anything that changes or removes an exported name in a package imported from outside the module, changes what an error wraps or what a caller can match with `errors.Is`, turns a panic or an exit into a returned error across a package boundary, changes how many goroutines run, raises the `go` version in `go.mod`, or reshapes the packages. List these with the reason.
7. **Verify.** Build, `go vet`, lint, and tests match the baseline, and `gofmt -l .` prints nothing. Rerun the scanners; every remaining hit is a keep you can justify. `node scripts/report.mjs` lists no file under "Changed with no ledger entry".

## Ledger

Unless another skill invoked this one, run `node scripts/ledger.mjs start` before the first change. It records the starting commit, which the report diffs against, and archives any earlier run. Record every change, keep, and proposal in batches: after each fix batch (and once for the keeps and proposals), write all its entries in one call, one JSON line per entry (`--help` lists the fields):

```
node scripts/ledger.mjs import - --skill unslop-go <<'EOF'
{"tell":"go-1","action":"remove","file":"internal/order/service.go","line":14,"what":"Service interface; NewService returns *service","why":"One implementation and no test double","evidence":"rg 'order.Service': 3 uses, all the constructor's result; go build and go test green"}
{"tell":"go-23","action":"remove","file":"internal/order/store.go","count":9,"why":"Doc comments restate the function names","evidence":"comments only; go vet green"}
{"tell":"go-9","action":"propose","file":"internal/order/store.go","line":52,"what":"Wrap with %w instead of %v","why":"Callers could then match the driver's errors, which changes what the package exposes"}
EOF
```

Actions are `remove`, `delete-file`, `rewrite`, `merge`, `move`, `keep`, and `propose`. The first five need `evidence`: the command or check that showed the change was safe. One mechanical fix repeated in one file shares an entry with `count`. An invalid entry rejects the whole batch with its number, so fix it and resend the batch. Unless another skill invoked this one, finish with `node scripts/report.mjs` and give the user the path to `.unslop/report.html`. It shows every change with its reason, evidence, and diff, and lists any changed file that has no entry. When the user or the invoking skill asks for a report only, record each finding as `propose` with its fix in `what`, change no file, skip the fix and verify steps, and pass the same instruction to any skill this one invokes.

## Report

```
## unslop-go
Fixed:    go-23 x41, go-9 x12, go-1 x3 ...   (one line per notable fix: path:line  id  what)
Proposed: path:line  go-11  what  ->  suggested change  (why it needs a decision)
Kept:     path:line  go-18  reason
Checks:   build ok, vet 0 (baseline 2), tests 212/212 (baseline 212/212)
```
