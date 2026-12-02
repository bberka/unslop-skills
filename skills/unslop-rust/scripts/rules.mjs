// unslop-ignore-file
// Lexical Rust tells for scan.mjs. Ids match ../TELLS.md.
// Every rule reads the file with its test code and comments blanked: `#[cfg(test)]` items,
// `#[test]` functions, and the doc examples inside `///` comments are not the shipped code these
// tells judge. Integration tests, benches, and build scripts are excluded by path, and sample
// folders are skipped where the tell needs shipped code.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const files = /\.rs$/;
const exclude = /(?:^|\/)(?:tests|benches|fuzz|target|vendor|third_party)\/|(?:^|\/)build\.rs$/;
const demo = /(?:^|\/)(?:examples?|samples?|docs?|xtask)\//i;
const notDemo = new RegExp(`${exclude.source}|${demo.source}`, "i");
const generated = (text) => /@generated|automatically generated|DO NOT EDIT/i.test(text.slice(0, 600));

// The nearest Cargo.toml above a file (cached per folder): whether the crate has a library
// target, its minimum Rust version, and whether it warns on missing docs.
const crates = new Map();
function readCrate(dir) {
  const toml = readFileSync(join(dir, "Cargo.toml"), "utf8");
  if (!/^\[package\]/m.test(toml)) return undefined;
  const root = ["src/lib.rs", "src/main.rs"].map((f) => join(dir, f)).filter(existsSync).map((f) => readFileSync(f, "utf8").slice(0, 4000)).join("\n");
  const msrv = /^rust-version\s*=\s*"1\.(\d+)/m.exec(toml);
  return {
    lib: existsSync(join(dir, "src", "lib.rs")) || /^\[lib\]/m.test(toml),
    msrv: msrv ? Number(msrv[1]) : null,
    docs: /#!\[(?:warn|deny|forbid)\([^)]*\bmissing_docs\b/.test(root) || /^missing_docs\s*=/m.test(toml),
  };
}
function crateOf(path) {
  const chain = [];
  let dir = resolve(dirname(path));
  let info = null;
  for (;;) {
    if (crates.has(dir)) { info = crates.get(dir); break; }
    chain.push(dir);
    let found;
    try { found = readdirSync(dir).includes("Cargo.toml") ? readCrate(dir) : undefined; } catch { found = undefined; }
    if (found) { info = found; break; }
    if (dirname(dir) === dir) break;
    dir = dirname(dir);
  }
  for (const d of chain) crates.set(d, info);
  return info;
}
// Code other crates link against: a crate with a library target, minus its binaries.
const BIN_FILE = /(?:^|\/)src\/(?:main\.rs$|bin\/)/;
const inLibrary = (path) => crateOf(path)?.lib === true && !BIN_FILE.test(path);
// A tell that needs a Rust release applies when the crate states no minimum version.
const rustSince = (minor) => (path) => (crateOf(path)?.msrv ?? Infinity) >= minor;

// Shipped code only: test items and comment lines become empty lines, so line numbers hold.
// rustfmt closes an item with `}` at the indent its first line has.
let lastText = null, lastCode = null;
function codeLines(text) {
  if (text === lastText) return lastCode;
  const raw = text.split("\n");
  const out = raw.slice();
  const indentOf = (l) => l.length - l.trimStart().length;
  let inBlock = false;
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i].trim();
    if (inBlock || t.startsWith("/*")) {
      inBlock = !t.includes("*/");
      out[i] = "";
      continue;
    }
    if (t.startsWith("//")) { out[i] = ""; continue; }
    if (!/^#\[(?:cfg\((?:all\()?test\b|test\]|tokio::test|rstest)/.test(t)) continue;
    const indent = indentOf(raw[i]);
    let j = i;
    while (j + 1 < raw.length && /^(?:#\[|\/\/)/.test(raw[j + 1].trim())) j++;
    j++;
    if (!/;\s*$/.test(raw[j] ?? "")) {
      while (j < raw.length && !(indentOf(raw[j]) === indent && /^\}/.test(raw[j].trim()))) j++;
    }
    for (let k = i; k <= Math.min(j, raw.length - 1); k++) out[k] = "";
    i = j;
  }
  lastText = text;
  lastCode = out;
  return out;
}

// A per-line rule over shipped code. `when` drops a match: (match, line, path, index, lines).
const lines = (pattern, when) => (text, path) => {
  const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  const hits = [];
  const code = codeLines(text);
  code.forEach((line, i) => {
    for (const m of line.matchAll(re)) if (!when || when(m[0], line, path, i, code)) hits.push({ line: i + 1, match: m[0] });
  });
  return hits;
};
// A rule that spans lines, over the same shipped code.
const block = (pattern) => (text) => {
  const code = codeLines(text).join("\n");
  const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  return [...code.matchAll(re)].map((m) => {
    const lead = m[0].length - m[0].trimStart().length;
    return { line: code.slice(0, m.index + lead).split("\n").length, match: m[0].trimStart().split("\n")[0] };
  });
};
// One hit per file, at the first match, once a pattern shows up often enough.
const dense = (pattern, enough, label) => (text) => {
  const code = codeLines(text);
  const re = new RegExp(pattern.source, "g");
  let first = 0, count = 0;
  code.forEach((line, i) => {
    const n = (line.match(re) ?? []).length;
    if (n && !first) first = i + 1;
    count += n;
  });
  return enough(count, code.filter((l) => l.trim()).length) ? [{ line: first, match: `${count} ${label}` }] : [];
};

// rs-3: an unsafe block or impl says why it is sound in a SAFETY comment just above it. One hit
// per file, with the count: a crate built on unsafe code would otherwise bury every other tell.
function undocumentedUnsafe(text) {
  const raw = text.split("\n");
  let first = 0, count = 0;
  codeLines(text).forEach((line, i) => {
    if (!/\bunsafe\s*\{|\bunsafe\s+impl\b/.test(line) || /SAFETY/i.test(raw.slice(Math.max(0, i - 4), i + 1).join("\n"))) return;
    if (!first) first = i + 1;
    count++;
  });
  return count ? [{ line: first, match: `${count} unsafe block${count > 1 ? "s" : ""} with no SAFETY comment` }] : [];
}

// rs-12: `Result<T, String>`. The error is the second top-level argument, so
// `Result<HashMap<String, String>, Error>` is left alone.
function stringError(text) {
  const hits = [];
  codeLines(text).forEach((line, i) => {
    for (const m of line.matchAll(/\bResult</g)) {
      const args = [""];
      let depth = 1;
      for (let k = m.index + m[0].length; k < line.length && depth > 0; k++) {
        const c = line[k];
        if (c === "<" || c === "(" || c === "[") depth++;
        else if (c === ">" && line[k - 1] !== "-") depth--;
        else if (c === ")" || c === "]") depth--;
        if (depth === 1 && c === ",") args.push("");
        else if (depth > 0) args[args.length - 1] += c;
      }
      if (depth === 0 && args.length === 2 && /^(?:String|&(?:'static\s+)?str)$/.test(args[1].trim())) hits.push({ line: i + 1, match: `Result<${args.join(",")}>` });
    }
  });
  return hits;
}

// rs-14: a call that blocks the thread, inside an `async fn` or an `async` block.
function blockingInAsync(text) {
  const code = codeLines(text);
  const indentOf = (l) => l.length - l.trimStart().length;
  const hits = [];
  for (let i = 0; i < code.length; i++) {
    if (!/\basync\s+(?:fn\b|move\b|\{)/.test(code[i]) || /;\s*$/.test(code[i])) continue;
    const indent = indentOf(code[i]);
    let end = i + 1;
    while (end < code.length && !(code[end].trim() && indentOf(code[end]) === indent && /^[})]/.test(code[end].trim()))) end++;
    for (let k = i + 1; k < end; k++) {
      const m = /\b(?:std::)?thread::sleep\(|\bstd::fs::\w+|\breqwest::blocking\b|\.block_on\(|\bstd::process::Command\b/.exec(code[k]);
      // A closure handed to the blocking pool is where blocking calls belong.
      if (m && !/spawn_blocking|block_in_place|asyncify/.test(code.slice(Math.max(i, k - 2), k + 1).join("\n"))) hits.push({ line: k + 1, match: m[0] });
    }
    i = end;
  }
  return hits;
}

// rs-23: a pattern compiled on every call. A `static` with LazyLock or OnceLock compiles it once.
function regexPerCall(text) {
  const code = codeLines(text);
  const hits = [];
  code.forEach((line, i) => {
    const m = /\bRegex(?:Builder)?::new\(/.exec(line);
    if (m && /^\s/.test(line) && !/\bstatic\b|LazyLock|OnceLock|Lazy::new|lazy_static|OnceCell/.test(code.slice(Math.max(0, i - 3), i + 1).join("\n"))) {
      hits.push({ line: i + 1, match: m[0] });
    }
  });
  return hits;
}

// rs-24: a doc comment restates the item when its words (minus ceremony) all come from the item's
// name and, for a method, the type it belongs to: `/// Creates a new Parser.` on `Parser::new`.
// A crate that warns on missing docs keeps them on public items, so only private ones are checked.
const STOP = new Set(["the", "a", "an", "of", "this", "that", "for", "to", "is", "are", "it", "its", "in", "on", "with", "and", "or", "by", "from",
  "as", "if", "new", "given", "specified", "current", "returns", "return", "gets", "get", "sets", "set", "creates", "create", "constructs",
  "construct", "initializes", "represents", "defines", "holds", "contains", "implements", "provides", "handles", "handle", "does", "performs",
  "method", "function", "fn", "struct", "enum", "trait", "type", "module", "field", "instance", "object", "value", "reference", "self",
  "error", "result", "option", "some", "none", "used", "which", "representing"]);
const stem = (w) => (w.length > 3 ? w.replace(/(?:es|s)$/, "") : w);
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase()
  .split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).map(stem);
const ITEM = /^\s*(pub(?:\([^)]*\))?\s+)?(?:(?:const|async|unsafe|extern(?:\s+"[^"]*")?)\s+)*(?:fn|struct|enum|trait|type|mod|const|static)\s+(\w+)|^\s*(pub(?:\([^)]*\))?\s+)?(\w+)\s*:/;
function restatingDocs(text, path) {
  const docsDemanded = crateOf(path)?.docs === true;
  const raw = text.split("\n");
  const shipped = codeLines(text);
  const hits = [];
  for (let i = 0; i < raw.length; i++) {
    if (!/^\s*\/\/\/(?!\/)/.test(raw[i]) || (i > 0 && /^\s*\/\/\//.test(raw[i - 1]))) continue;
    let j = i;
    while (j < raw.length && /^\s*(?:\/\/\/|#\[)/.test(raw[j])) j++;
    const item = ITEM.exec(raw[j] ?? "");
    if (!item || shipped[j] === "") continue;
    const name = item[2] ?? item[4];
    if (docsDemanded && (item[1] ?? item[3])) continue;
    const indent = raw[j].length - raw[j].trimStart().length;
    let owner = "";
    for (let k = j - 1; k >= 0 && indent > 0; k--) {
      const outer = /^(\s*)(?:(?:pub(?:\([^)]*\))?|unsafe)\s+)*(?:impl(?:<[^>]*>)?\s+(?:[\w:<>, ']+\s+for\s+)?|struct\s+|enum\s+|trait\s+)(\w+)/.exec(raw[k]);
      if (outer && outer[1].length < indent) { owner = outer[2]; break; }
    }
    const doc = raw.slice(i, j).filter((l) => /^\s*\/\/\//.test(l)).map((l) => l.replace(/^\s*\/\/\/\s?/, "")).join(" ");
    const own = new Set(words(`${name} ${owner}`));
    const rest = words(doc.replace(/[`[\]]/g, " "));
    if (rest.length && rest.every((w) => own.has(w))) hits.push({ line: i + 1, match: `doc restates ${name}` });
  }
  return hits;
}

// rs-16: lines of shipped code, with tests, blank lines, and comment lines left out.
function godFile(text) {
  const n = codeLines(text).filter((l) => l.trim()).length;
  return n >= 600 ? [{ line: 1, match: `${n} lines of code` }] : [];
}

const JUNK_FILE = /(?:^|\/)(?:utils?|helpers?|common|misc|shared)(?:\/mod)?\.rs$/;
const INNER_LAYER = /(?:^|\/)(?:domain|core|entity|entities)(?:\/|\.rs$)/;
const CONFIG_FILE = /(?:^|\/)(?:main|config|settings|cfg|env|cli|args)[^/]*\.rs$|(?:^|\/)(?:bin|config)\//;
const hasAsync = (text) => /\basync\s+(?:fn\b|move\b|\{)/.test(text);

const rules = [
  { id: "rs-1", title: "Clone reflex", check: dense(/\.clone\(\)/, (n, loc) => n >= 5 && n * 30 >= loc, ".clone() calls") },
  { id: "rs-1", title: "&String, &Vec, or &PathBuf where a slice fits", check: lines(/\b\w+:\s*&(?:'\w+\s+)?(?:String\b|Vec<|PathBuf\b)/, (_m, line) => !/\bfn (?:from|eq|ne|cmp|partial_cmp)\(/.test(line)) },
  { id: "rs-1", title: "Borrow of a fresh clone", check: lines(/&\w+(?:\.\w+)*\.clone\(\)/) },
  { id: "rs-2", title: "Shared-state reflex",
    check: dense(/\bArc<(?:\w+::)*(?:Mutex|RwLock)<|\bRc<RefCell</, (n) => n >= 3, "Arc<Mutex<..>> or Rc<RefCell<..>> types") },
  { id: "rs-3", title: "unsafe without a SAFETY comment", check: undocumentedUnsafe },
  { id: "rs-3", title: "transmute", check: lines(/\btransmute(?:::<[^>]*>)?\(/) },
  { id: "rs-3", title: "Box<dyn Any>", check: lines(/\bBox<dyn (?:\w+::)*Any\b/) },
  { id: "rs-4", title: "Silenced lint with no reason",
    check: lines(/#!?\[allow\([^)]*\b(?:dead_code|unused(?:_\w+)?|warnings|clippy::(?:all|pedantic|nursery))\b[^)]*\)\]/, (m) => !/\breason\s*=/.test(m)) },
  { id: "rs-7", title: "get_ getter that only returns a field", check: block(/\bfn get_(\w+)\(&self\)[^{\n]*\{\s*&?self\.\1(?:\.clone\(\))?\s*\}/) },
  { id: "rs-7", title: "Setter that only assigns a field", check: block(/\bfn set_(\w+)\(&mut self, \w+: [^)\n]+\)\s*\{\s*self\.\1 = \w+;\s*\}/) },
  { id: "rs-7", title: "Interface-style type name", check: lines(/\b(?:struct|enum) \w+Impl\b|\btrait (?:I[A-Z][a-z]\w*|\w+Trait)\b/) },
  { id: "rs-8", title: "Junk-drawer module", exclude: notDemo, check: (_text, path) => (JUNK_FILE.test(path) ? [{ line: 1, match: path.split("/").slice(-2).join("/") }] : []) },
  { id: "rs-8", title: "Junk-drawer type", exclude: notDemo, check: lines(/\b(?:struct|trait|enum) \w*(?:Manager|Helpers?|Utils?|Utility|Processor)\b/) },
  { id: "rs-10", title: "Commented-out code",
    multiline: /(?:^[ \t]*\/\/(?![\/!]) ?(?=\S)(?:let |return\b|if .*\{|for .*\{|while .*\{|match .*\{|\}|fn |use |pub |impl |[\w.:]+\(.*\);\s*$|[\w.]+\s=\s.+;\s*$)[^\n]*\n){2,}/m },
  { id: "rs-11", title: "unwrap in shipped code", exclude: notDemo,
    check: lines(/(?<!\.(?:lock|read|write|join|borrow|borrow_mut)\(\))\.unwrap\(\)/, (_m, line) => !/\bRegex(?:Builder)?::new\(|\bSelector::parse\(/.test(line)) },
  { id: "rs-11", title: "Wildcard arm that panics", check: lines(/\b_\s*=>\s*(?:unreachable|panic)!/) },
  // A panic with a fixed message states a broken invariant; one that prints an error is a
  // failure the caller could have handled.
  { id: "rs-11", title: "panic! on an error, or exit, in a library", exclude: notDemo,
    check: lines(/\bpanic!\([^\n]*\b(?:e|err|error)\b|\bprocess::exit\(/, (_m, _line, path) => inLibrary(path)) },
  { id: "rs-12", title: "String as the error type", check: stringError },
  { id: "rs-12", title: "Box<dyn Error> returned from a library", exclude: notDemo,
    check: lines(/->\s*(?:[\w:]+::)?Result<[^\n]*\bBox<dyn (?:\w+::)*Error\b/, (_m, _line, path) => inLibrary(path)) },
  { id: "rs-12", title: "Error flattened to a string", check: lines(/\.map_err\(\|(\w+)\|\s*(?:\1\.to_string\(\)|format!\()/) },
  { id: "rs-12", title: "Match arm that rethrows by hand", check: lines(/\bErr\((\w+)\)\s*=>\s*return\s+Err\(\1(?:\.into\(\))?\)/) },
  { id: "rs-12", title: "Log and return",
    check: block(/\.map_err\(\|(\w+)\|\s*\{\s*(?:\w+::)?(?:error|warn)!\([^;]*\);\s*\1\s*\}\)|\bErr\((\w+)\)\s*=>\s*\{\s*(?:\w+::)?(?:error|warn)!\([^;]*\);\s*(?:return\s+)?Err\(\2(?:\.into\(\))?\);?\s*\}/) },
  // Writing into a String can't fail, and a send to a receiver that has gone is often fine to drop.
  { id: "rs-13", title: "Result discarded with let _", check: lines(/^\s*let\s+_\s*=\s*[^;]*\(/, (_m, line) => !/\bwrite(?:ln)?!\(|\.send\(/.test(line)) },
  { id: "rs-13", title: "Result discarded with .ok()", check: lines(/\)\s*\.ok\(\);\s*$/, (_m, line) => !/\blet\b|\s=\s|\breturn\b/.test(line)) },
  { id: "rs-13", title: "Empty error branch", check: block(/\bif let Err\(_\w*\) = [^{\n]+\{\s*\}|\bErr\(_\w*\)\s*=>\s*(?:\{\s*\}|\(\))/) },
  { id: "rs-13", title: "Parse failure replaced by a default", check: lines(/\.parse(?:::<[^>]+>)?\(\)\s*\.unwrap_or(?:_default\(\)|\([^)]*\))/) },
  { id: "rs-14", title: "Blocking call in async code", skipFile: (text) => generated(text) || !hasAsync(text), check: blockingInAsync },
  { id: "rs-16", title: "God file", check: godFile },
  { id: "rs-18", title: "Inner layer importing infrastructure",
    check: lines(/^\s*(?:pub\s+)?use\s+(?:axum|actix_web|rocket|warp|tide|poem|tonic|hyper|reqwest|sqlx|diesel|sea_orm|rusqlite|tokio_postgres|mongodb|redis)\b/,
      (_m, _line, path) => INNER_LAYER.test(path)) },
  { id: "rs-19", title: "static mut", check: lines(/\bstatic\s+mut\s+\w+/) },
  { id: "rs-19", title: "Global mutable state", check: lines(/^\s*(?:pub(?:\([^)]*\))?\s+)?static\s+(?!mut\b)\w+\s*:\s*[^=]*\b(?:Mutex|RwLock|RefCell)\b/) },
  { id: "rs-19", title: "Environment read outside the entry point", exclude: notDemo,
    check: lines(/\benv::var(?:_os)?\(/, (_m, _line, path) => !CONFIG_FILE.test(path)) },
  { id: "rs-20", title: "Glob re-export", check: lines(/^\s*pub\s+use\s+[\w:]+::\*;/, (m, _line, path) => !/prelude/.test(m + path)) },
  { id: "rs-21", title: "Comparison with a boolean literal", check: lines(/[!=]=\s*(?:true|false)\b/) },
  { id: "rs-21", title: "len() compared with zero", check: lines(/(?<!\bself)\.len\(\)\s*(?:==\s*0|>\s*0|!=\s*0|>=\s*1)(?![\w.])/) },
  { id: "rs-21", title: "Index loop where an iterator fits", check: lines(/\bfor\s+\w+\s+in\s+0\s*\.\.\s*\w+(?:\.\w+)*\.len\(\)/) },
  { id: "rs-21", title: "format! with one bare placeholder", check: lines(/\bformat!\("\{\}",\s*[^,()]+\)/) },
  { id: "rs-21", title: "Explicit unit return type", check: lines(/\)\s*->\s*\(\)\s*(?:\{|where\b|;)/) },
  { id: "rs-21", title: "Empty string spelled the long way", check: lines(/\bString::from\(""\)|""\.to_(?:string|owned)\(\)/) },
  { id: "rs-21", title: "map over clone where cloned() fits", check: lines(/\.map\(\|(\w+)\|\s*\1\.clone\(\)\)/) },
  { id: "rs-21", title: "Collect only to iterate again", check: block(/\.collect::<Vec<[^>\n]*>>\(\)\s*\.(?:iter|into_iter|len|is_empty)\(\)/) },
  { id: "rs-21", title: "match that rebuilds Option::map", check: block(/\bSome\((\w+)\)\s*=>\s*Some\([^\n]*\),\s*None\s*=>\s*None\b/) },
  { id: "rs-22", title: "extern crate", check: lines(/^\s*extern crate (?!alloc\b|core\b|std\b|proc_macro\b|test\b)\w+/) },
  { id: "rs-22", title: "try! macro", check: lines(/(?<![\w#])try!\(/) },
  { id: "rs-22", title: "lazy_static or once_cell where std::sync::LazyLock fits",
    check: lines(/\blazy_static!\s*\{|\bonce_cell::(?:sync|unsync)::(?:Lazy|OnceCell)\b/, (_m, _line, path) => rustSince(80)(path)) },
  { id: "rs-22", title: "async_trait where a native async fn fits",
    check: lines(/#\[(?:async_trait::)?async_trait(?:\([^)]*\))?\]/, (_m, _line, path) => rustSince(75)(path)) },
  { id: "rs-22", title: "mem::replace with a default where mem::take fits", check: lines(/\bmem::replace\(&mut [\w.]+,\s*(?:\w+::)*(?:default|new)\(\)\)/) },
  { id: "rs-23", title: "Regex compiled on every call", check: regexPerCall },
  { id: "rs-23", title: "HTTP client built per call", check: dense(/\breqwest::(?:blocking::)?Client::new\(\)/, (n) => n >= 2, "reqwest clients built in this file") },
  { id: "rs-23", title: "Box around a collection", check: lines(/\bBox<(?:Vec|String|HashMap|BTreeMap|HashSet)\b/) },
  { id: "rs-24", title: "Restating doc comment", check: restatingDocs },
  { id: "rs-24", title: "Narrating comment",
    pattern: /^\s*\/\/\s*(?:Imports?|Define|Defining|Create|Creating|Initiali[sz]e|Initiali[sz]ing|Set ?up|Return|Returning|Call|Calling|Check if|Check for errors?|Loop (?:through|over)|Iterate (?:through|over)|Handle (?:the )?errors?|Declare|Fetch|Fetching)\b[^.,]{0,40}$/ },
  { id: "rs-24", title: "Section banner", exclude: notDemo, pattern: /^\s*\/\/ ?(?:[=\-*#]{4,}|[─━═]{2,})/ },
  { id: "rs-25", title: "Trace log noise", check: lines(/\b(?:trace|debug|info|warn|error)!\(\s*"(?:Entering|Exiting|Entered|Exited|Inside|Leaving)\b/i) },
  { id: "rs-26", title: "dbg! left in", check: lines(/\bdbg!\(/) },
  { id: "rs-26", title: "Print in a library", exclude: notDemo, check: lines(/\be?print(?:ln)?!\(/, (_m, _line, path) => inLibrary(path)) },
  { id: "rs-26", title: "Not implemented", exclude: notDemo, check: lines(/\b(?:todo|unimplemented)!\(/) },
  { id: "rs-26", title: "Demo residue",
    pattern: /\/\/.*(?:\bIn a real (?:app|application|implementation|project|system|world)|for demonstration purposes|simplified (?:version|example|implementation)|placeholder implementation)/i },
  { id: "rs-26", title: "TODO without owner or issue",
    pattern: /\/\/\s*(?:TODO|FIXME|XXX|HACK)\b(?!\s*(?:\([\w.@ -]+\)|@\w+))(?!.*(?:#\d+|https?:\/\/|\b[A-Z][A-Z0-9]+-\d+))/ },
];

export default rules.map((rule) => ({ files, exclude, skipFile: generated, ...rule }));
