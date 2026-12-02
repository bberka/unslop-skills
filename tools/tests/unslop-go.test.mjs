import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scannerTests, scan, script } from "./helpers.mjs";

scannerTests({ skill: "unslop-go", fixture: "go", slop: ["user/slop.go", "utils/strings.go", "domain/order.go"],
  clean: ["store/clean.go", "cmd/shop/main.go", "user/user.go"],
  expect: ["go-1", "go-3", "go-5", "go-6", "go-7", "go-8", "go-9", "go-10", "go-11", "go-12", "go-13", "go-17", "go-18", "go-20", "go-21", "go-22", "go-23", "go-24", "go-25", "go-26"] });

const titles = (files, id) => scan("unslop-go", "go", files).filter((f) => !id || f.id === id).map((f) => `${f.id} ${f.title}: ${f.match}`).sort();

test("go: version-bound tells follow the go line of the nearest go.mod", () => {
  assert.deepEqual(titles(["old/legacy.go"]), [
    "go-21 interface{} where any reads better: interface{}",
    "go-21 io/ioutil, deprecated since Go 1.16: ioutil.ReadFile(",
    "go-22 time.Tick leaks its ticker before Go 1.23: time.Tick(",
  ], "Go 1.20 has no min builtin and still shares the loop variable");
  const modern = titles(["user/slop.go"]);
  assert.ok(modern.includes("go-21 Loop variable copy, unneeded since Go 1.22: u := u"));
  assert.ok(modern.includes("go-7 Helper the standard library has: func contains("));
});

test("go: restating comments are judged by words, and a repo whose lint demands exported docs keeps them", () => {
  assert.deepEqual(titles(["user/slop.go"], "go-23").filter((t) => t.includes("Restating")), [
    "go-23 Restating doc comment: comment restates GetUser",
    "go-23 Restating doc comment: comment restates IUserRepository",
    "go-23 Restating doc comment: comment restates NewUserService",
    "go-23 Restating doc comment: comment restates UserService",
  ]);
  assert.deepEqual(titles(["lib/retry.go"]), ["go-23 Restating doc comment: comment restates jitter"]);
});

test("go: error, context, and coupling tells name the form they found", () => {
  assert.deepEqual(titles(["user/slop.go"], "go-9").map((t) => t.split(":")[0]), [
    "go-9 Error matched by its text", "go-9 Error wrapped with %v or %s, so errors.Is can't see it", "go-9 Log and return",
    "go-9 Sentinel error compared with ==", "go-9 errors.New around fmt.Sprintf",
  ]);
  assert.deepEqual(titles(["user/slop.go"], "go-12").map((t) => t.split(":")[0]), [
    "go-12 Context stored in a struct", "go-12 New context where one was passed", "go-12 context.TODO()",
  ]);
  assert.deepEqual(titles(["user/slop.go"], "go-18").map((t) => t.split(":")[0]), [
    "go-18 Environment read outside the entry point", "go-18 Exported mutable package variable", "go-18 init() with hidden setup",
  ]);
  assert.deepEqual(titles(["domain/order.go"], "go-17").length, 3);
});

test("go: generated files are skipped", () => {
  assert.deepEqual(scan("unslop-go", "go", ["user/kind_string.go"]), []);
});

test("go: look-alikes pass, and a god file is judged by lines of code", () => {
  const dir = mkdtempSync(join(tmpdir(), "unslop-go-"));
  writeFileSync(join(dir, "go.mod"), "module example.org/cache\n\ngo 1.23\n");
  writeFileSync(join(dir, "cache.go"), [
    "package cache", "",
    "// MustSize panics on a size the config loader should have rejected.",
    "func MustSize(raw string) int {", "\tn, err := strconv.Atoi(raw)", "\tif err != nil {", "\t\tpanic(err)", "\t}", "\treturn n", "}", "",
    "func (c *Cache) grow(n int) {", "\tif n < 0 {", "\t\tpanic(\"cache: negative size\")", "\t}", "\tdir, _ := path.Split(c.path)", "\tc.dir = dir", "}", "",
    "func (c *Cache) cookies() {", "\tif c.Jar != nil {", "\t\tfor _, cookie := range c.Jar.Cookies(c.url) {", "\t\t\tc.add(cookie)", "\t\t}", "\t}", "}", "",
    "func (c *Cache) each(hook func()) {", "\thook := hook", "\tgo hook()", "}", "",
    "func Request(u string) (*http.Request, error) {", "\treturn http.NewRequestWithContext(context.Background(), http.MethodGet, u, nil)", "}", "",
  ].join("\n"));
  writeFileSync(join(dir, "big.go"), "package cache\n\n" + Array.from({ length: 620 }, (_, i) => `const v${i} = ${i}`).join("\n") + "\n");
  const out = JSON.parse(execFileSync("node", [script("unslop-go", "scan.mjs"), "--json", "."], { cwd: dir, encoding: "utf8" }));
  assert.deepEqual(out.map((f) => `${f.file}:${f.line} ${f.id} ${f.match}`), ["big.go:1 go-15 621 lines of code"]);
});
