import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, repo } from "./helpers.mjs";

test("vendored scanners match shared/scan.mjs", () => {
  const r = spawnSync("node", [join(root, "tools", "sync.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("scan.mjs writes a complete --json report through a pipe, past the 64 KB pipe buffer", () => {
  const dir = mkdtempSync(join(tmpdir(), "unslop-pipe-"));
  writeFileSync(join(dir, "noisy.ts"), "export const f = (x: any) => x;\n".repeat(3000));
  const out = execFileSync("node", [join(root, "skills", "unslop-typescript", "scripts", "scan.mjs"), "--json", "noisy.ts"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 26 });
  assert.ok(out.length > 65536);
  const hits = JSON.parse(out);
  assert.equal(hits.filter((f) => f.id === "ts-1").length, 3000);
  assert.equal(hits.filter((f) => f.id === "ts-23").length, 1, "3000 lines is also a god file");
});

test("scan.mjs --summary ranks hotspots and honors .unslop/config.json waivers", () => {
  const { dir, git } = repo();
  mkdirSync(join(dir, "src", "legacy"), { recursive: true });
  mkdirSync(join(dir, ".unslop"), { recursive: true });
  writeFileSync(join(dir, "src", "hot.ts"), "export const a = (x: any) => x as any;\nexport const b = (y: any) => y;\n");
  writeFileSync(join(dir, "src", "mild.ts"), "export const c = (x: any) => x;\n");
  writeFileSync(join(dir, "src", "legacy", "old.ts"), "export const old = (x: any) => x;\n");
  git("add", "src");
  git("commit", "-q", "-m", "Add files");

  const scan = (...args) => execFileSync("node", [join(root, "skills", "unslop-typescript", "scripts", "scan.mjs"), ...args], { cwd: dir, encoding: "utf8" });
  const summary = scan("--summary");
  const lines = summary.trim().split("\n");
  assert.match(lines[0], /^\s*3\s+src\/hot\.ts\s+\(ts-1 x3\)$/);
  assert.match(lines[1], /^\s*1\s+src\/legacy\/old\.ts\s+\(ts-1 x1\)$/);

  writeFileSync(join(dir, ".unslop", "config.json"), JSON.stringify({ ignorePaths: ["src/legacy"], ignoreRules: [] }));
  const withoutLegacy = JSON.parse(scan("--json"));
  assert.ok(!withoutLegacy.some((f) => f.file.startsWith("src/legacy")));
  assert.equal(withoutLegacy.length, 4);

  writeFileSync(join(dir, ".unslop", "config.json"), JSON.stringify({ ignorePaths: ["src/legacy"], ignoreRules: ["ts-1"] }));
  assert.deepEqual(JSON.parse(scan("--json")), []);
  assert.equal(JSON.parse(scan("--no-config", "--json")).length, 5);
});
