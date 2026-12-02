import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scannerTests, scan, script, fixtures } from "./helpers.mjs";

scannerTests({ skill: "unslop-rust", fixture: "rust", slop: ["src/slop.rs", "src/utils.rs", "src/domain/order.rs"],
  clean: ["src/clean.rs", "src/main.rs", "src/lib.rs"],
  expect: ["rs-1", "rs-2", "rs-3", "rs-4", "rs-7", "rs-8", "rs-10", "rs-11", "rs-12", "rs-13", "rs-14", "rs-18", "rs-19", "rs-20", "rs-21", "rs-22", "rs-23", "rs-24", "rs-25", "rs-26"] });

const titles = (files, id) => scan("unslop-rust", "rust", files).filter((f) => !id || f.id === id).map((f) => `${f.id} ${f.title}: ${f.match}`).sort();

test("rust: test modules are not shipped code", () => {
  const testsStart = readFileSync(join(fixtures("rust"), "src", "slop.rs"), "utf8").split("\n").findIndex((l) => l.includes("#[cfg(test)]")) + 1;
  assert.ok(testsStart > 0);
  const late = scan("unslop-rust", "rust", ["src/slop.rs"]).filter((f) => f.line >= testsStart);
  assert.deepEqual(late, [], "the test module unwraps, compares with true, and builds an empty String");
});

test("rust: error and panic tells name the form they found, and density tells report once per file", () => {
  assert.deepEqual(titles(["src/slop.rs"], "rs-12").map((t) => t.split(":")[0]), [
    "rs-12 Box<dyn Error> returned from a library", "rs-12 Error flattened to a string", "rs-12 Log and return",
    "rs-12 Match arm that rethrows by hand", "rs-12 String as the error type", "rs-12 String as the error type",
  ]);
  assert.deepEqual(titles(["src/slop.rs"], "rs-11").map((t) => t.split(":")[0]), [
    "rs-11 Wildcard arm that panics", "rs-11 panic! on an error, or exit, in a library", "rs-11 unwrap in shipped code",
  ]);
  assert.deepEqual(titles(["src/slop.rs"], "rs-2"), ["rs-2 Shared-state reflex: 3 Arc<Mutex<..>> or Rc<RefCell<..>> types"]);
  assert.deepEqual(titles(["src/slop.rs"], "rs-3"), [
    "rs-3 Box<dyn Any>: Box<dyn std::any::Any", "rs-3 transmute: transmute(", "rs-3 unsafe without a SAFETY comment: 1 unsafe block with no SAFETY comment",
  ]);
});

test("rust: a crate's rust-version holds back newer idioms, and missing_docs keeps public docs", () => {
  assert.deepEqual(titles(["documented/src/lib.rs"]), ["rs-24 Restating doc comment: doc restates jitter"],
    "Rust 1.70 has no LazyLock, so once_cell stays");
  assert.deepEqual(titles(["src/slop.rs"], "rs-24").filter((t) => t.includes("Restating")), [
    "rs-24 Restating doc comment: doc restates UserManager", "rs-24 Restating doc comment: doc restates get_name",
    "rs-24 Restating doc comment: doc restates name", "rs-24 Restating doc comment: doc restates new",
  ]);
});

test("rust: generated files are skipped", () => {
  assert.deepEqual(scan("unslop-rust", "rust", ["src/generated.rs"]), []);
});

test("rust: a binary may print, panic, and box its errors, and look-alikes pass", () => {
  const dir = mkdtempSync(join(tmpdir(), "unslop-rs-"));
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "Cargo.toml"), "[package]\nname = \"tool\"\nversion = \"0.1.0\"\nedition = \"2021\"\n");
  writeFileSync(join(dir, "src", "main.rs"), [
    "use std::collections::HashMap;", "use std::sync::LazyLock;", "",
    "static WORD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r\"\\w+\").unwrap());", "",
    "fn load(path: &str) -> Result<HashMap<String, String>, Box<dyn std::error::Error>> {",
    "    let raw = std::fs::read_to_string(path)?;", "    println!(\"{} bytes\", raw.len());",
    "    Ok(raw.lines().filter_map(|l| l.split_once('=')).map(|(k, v)| (k.to_owned(), v.to_owned())).collect())", "}", "",
    "async fn hash(path: String) -> std::io::Result<Vec<u8>> {",
    "    tokio::task::spawn_blocking(move || std::fs::read(path)).await.expect(\"the blocking task does not panic\")", "}", "",
    "fn main() {", "    if let Err(err) = load(\"settings.env\") {", "        panic!(\"settings: {err}\");", "    }", "}", "",
  ].join("\n"));
  writeFileSync(join(dir, "src", "big.rs"), Array.from({ length: 620 }, (_, i) => `pub const V${i}: u32 = ${i};`).join("\n")
    + "\n\n#[cfg(test)]\nmod tests {\n" + "    // filler\n    const X: u32 = 1;\n".repeat(50) + "}\n");
  const out = JSON.parse(execFileSync("node", [script("unslop-rust", "scan.mjs"), "--json", "."], { cwd: dir, encoding: "utf8" }));
  assert.deepEqual(out.map((f) => `${f.file}:${f.line} ${f.id} ${f.match}`), ["src/big.rs:1 rs-16 620 lines of code"]);
});
