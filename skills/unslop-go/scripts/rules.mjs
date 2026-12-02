// unslop-ignore-file
// Lexical Go tells for scan.mjs. Ids match ../TELLS.md.
// Test files are excluded: unslop-tests owns them. Generated files, mocks, and vendored code are
// skipped, and sample and tooling folders are skipped where the tell needs shipped code.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const files = /\.go$/;
const exclude = /_test\.go$|(?:^|\/)doc\.go$|(?:^|\/)(?:vendor|testdata|third_party|mocks?)\/|\.pb(?:\.gw)?\.go$|_gen(?:erated)?\.go$|(?:^|\/)zz_generated[^/]*\.go$|(?:^|\/)mock_[^/]*\.go$|_mock\.go$/;
const demo = /(?:^|\/)(?:examples?|_examples|samples?|docs?|bench(?:marks?)?|scripts|tools|hack)\//i;
const notDemo = new RegExp(`${exclude.source}|${demo.source}`, "i");

const generated = (text) => /^\/\/ Code generated .* DO NOT EDIT\.$/m.test(text.slice(0, 2000));
const isMain = (text) => /^package main\b/m.test(text);
const notLibrary = (text, path) => generated(text) || isMain(text) || /(?:^|\/)cmd\//.test(path);
const comment = (line) => /^\s*\/\//.test(line);

// The nearest go.mod above a file (cached per folder) gives the language version, and the nearest
// golangci-lint or revive config says whether the repo's lint demands a doc comment on every
// exported name.
const modules = new Map();
function nearest(path, cache, read) {
  const chain = [];
  let dir = resolve(dirname(path));
  let info = null;
  for (;;) {
    if (cache.has(dir)) { info = cache.get(dir); break; }
    chain.push(dir);
    let names;
    try { names = readdirSync(dir); } catch { names = []; }
    info = read(dir, names);
    if (info !== undefined) break;
    info = null;
    if (dirname(dir) === dir) break;
    dir = dirname(dir);
  }
  for (const d of chain) cache.set(d, info);
  return info;
}
const goMinor = (path) => nearest(path, modules, (dir, names) => {
  if (!names.includes("go.mod")) return undefined;
  const m = /^go\s+1\.(\d+)/m.exec(readFileSync(join(dir, "go.mod"), "utf8"));
  return m ? Number(m[1]) : null;
});
// A tell that depends on the language version stays quiet when no go.mod states one.
const since = (minor) => (_m, _line, path) => (goMinor(path) ?? -1) >= minor;
const before = (minor) => (_m, _line, path) => { const v = goMinor(path); return v !== null && v < minor; };

const lintConfigs = new Map();
const LINT_FILES = [".golangci.yml", ".golangci.yaml", ".golangci.toml", ".golangci.json", "revive.toml"];
const docsDemanded = (path) => nearest(path, lintConfigs, (dir, names) => {
  const found = LINT_FILES.filter((f) => names.includes(f));
  if (found.length) return found.some((f) => /\bexported\b|\bgolint\b|\bgodoclint\b|missing-doc|package-comments/.test(readFileSync(join(dir, f), "utf8")));
  return names.includes("go.mod") || existsSync(join(dir, ".git")) ? false : undefined;
}) === true;

// The signature of the function each line sits in, for tells that depend on it. gofmt puts every
// top-level `func` at column 0 and its closing brace at column 0.
function eachLineInFunc(text, visit) {
  let sig = null;
  text.split("\n").forEach((line, i) => {
    if (/^func\b/.test(line)) sig = line;
    else if (/^\}/.test(line)) { visit(line, i, sig); sig = null; return; }
    visit(line, i, sig);
  });
}
const params = (sig) => /^func (?:\([^)]*\) )?\w*(?:\[[^\]]*\])?\(([^)]*)/.exec(sig ?? "")?.[1] ?? "";
const funcName = (sig) => /^func (?:\([^)]*\) )?(\w+)/.exec(sig ?? "")?.[1] ?? "";

// go-1: a constructor that returns an interface declared in the same file as its only
// implementation. Interfaces belong to the package that consumes them.
function producerInterface(text) {
  const interfaces = new Set([...text.matchAll(/^type (\w+) interface\s*\{/gm)].map((m) => m[1]));
  const hits = [];
  text.split("\n").forEach((line, i) => {
    const m = /^func (New\w*)\([^)]*\)\s+\(?(\w+)[,)\s]/.exec(line);
    if (m && interfaces.has(m[2])) hits.push({ line: i + 1, match: `${m[1]} returns interface ${m[2]}` });
  });
  return hits;
}

// go-11: a panic on a runtime error, or a process exit, in a package other programs import. A
// panic with a fixed message states a broken invariant and is left alone, and so are Must*
// helpers and init, the two places a library panics on an error by convention.
function libraryExits(text) {
  const hits = [];
  eachLineInFunc(text, (line, i, sig) => {
    if (comment(line)) return;
    const m = /\bpanic\(\w*[eE]rr\w*\)|\bpanic\(fmt\.(?:Errorf|Sprintf)\([^\n]*\berr\b|\blog\.Fatal(?:f|ln)?\(|\bos\.Exit\(/.exec(line);
    if (m && !/^(?:Must|must|init$)/.test(funcName(sig))) hits.push({ line: i + 1, match: m[0] });
  });
  return hits;
}

// go-12: a function that was handed a context, or a request that carries one, and starts a new one.
function freshContext(text) {
  const hits = [];
  eachLineInFunc(text, (line, i, sig) => {
    if (comment(line) || !/\bcontext\.Background\(\)/.test(line) || !sig) return;
    if (/context\.Context/.test(params(sig))) hits.push({ line: i + 1, match: "context.Background() beside a ctx parameter" });
    else if (/\*http\.Request/.test(params(sig))) hits.push({ line: i + 1, match: "context.Background() in a handler; use r.Context()" });
  });
  return hits;
}

// go-21: `tt := tt` as the first statement of a loop body. Go 1.22 gives each iteration its own
// variable, so the copy does nothing.
function loopVarCopy(text, path) {
  if ((goMinor(path) ?? -1) < 22) return [];
  const hits = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    const m = /^\s*(\w+)\s*:=\s*\1\s*(?:\/\/.*)?$/.exec(line);
    if (m && /^\s*for\b.*\{\s*$/.test(lines[i - 1] ?? "")) hits.push({ line: i + 1, match: line.trim() });
  });
  return hits;
}

// go-22: `defer` runs when the function returns, so in a loop every iteration's resource stays
// open until then. A deferred call inside a closure the loop invokes is the fix, not the tell.
function deferInLoop(text) {
  const hits = [];
  const open = [];
  text.split("\n").forEach((line, i) => {
    if (!line.trim() || comment(line)) return;
    const indent = line.length - line.trimStart().length;
    while (open.length && open[open.length - 1].indent >= indent) open.pop();
    const loop = open.findLastIndex((b) => b.kind === "for");
    if (/^\s*defer\b/.test(line) && loop !== -1 && !open.slice(loop).some((b) => b.kind === "func")) hits.push({ line: i + 1, match: line.trim() });
    if (/^\s*for\b.*\{\s*$/.test(line)) open.push({ indent, kind: "for" });
    else if (/\bfunc\s*\(.*\{\s*$/.test(line)) open.push({ indent, kind: "func" });
  });
  return hits;
}

// go-23: a doc comment restates the name when its words (minus ceremony) all come from the
// declaration it sits on: `// NewServer creates a new Server.` Where the repo's lint demands a
// comment on every exported name, only unexported names are checked.
const STOP = new Set(["the", "a", "an", "of", "this", "that", "for", "to", "is", "are", "it", "its", "in", "on", "with", "and", "or", "by", "from",
  "as", "if", "new", "given", "specified", "current", "returns", "return", "gets", "get", "sets", "set", "creates", "create", "constructs",
  "initializes", "represents", "defines", "holds", "contains", "implements", "provides", "handles", "handle", "does", "performs", "runs", "calls",
  "method", "function", "func", "struct", "type", "interface", "instance", "object", "value", "pointer", "error", "any", "nil", "used", "which"]);
const stem = (w) => (w.length > 3 ? w.replace(/(?:es|s)$/, "") : w);
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase()
  .split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).map(stem);
function restatingDocs(text, path) {
  const demanded = docsDemanded(path);
  const hits = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const decl = /^(?:func (?:\(\w+ \*?(\w+)[^)]*\) )?(\w+)|type (\w+))/.exec(lines[i]);
    if (!decl || i === 0 || !/^\/\/ ?\S/.test(lines[i - 1])) continue;
    const name = decl[2] ?? decl[3];
    if (demanded && /^[A-Z]/.test(name)) continue;
    let start = i - 1;
    while (start > 0 && /^\/\//.test(lines[start - 1])) start--;
    const doc = lines.slice(start, i).map((l) => l.replace(/^\/\/\s?/, "")).join(" ");
    if (/^(?:go:|nolint|lint:|Deprecated)/.test(doc)) continue;
    const own = new Set(words(`${name} ${decl[1] ?? ""}`));
    const rest = words(doc);
    if (rest.length && rest.every((w) => own.has(w))) hits.push({ line: start + 1, match: `comment restates ${name}` });
  }
  return hits;
}

// go-26: `user.UserService` reads as "user user service" at every call site.
function stutter(text) {
  const pkg = /^package (\w+)/m.exec(text)?.[1];
  if (!pkg || pkg === "main" || pkg.length < 3) return [];
  const hits = [];
  text.split("\n").forEach((line, i) => {
    const name = /^(?:type|func) ([A-Z]\w*)/.exec(line)?.[1];
    if (name && name.length > pkg.length && name.toLowerCase().startsWith(pkg.toLowerCase()) && /[A-Z]/.test(name[pkg.length])) {
      hits.push({ line: i + 1, match: `${pkg}.${name}` });
    }
  });
  return hits;
}

// go-15: lines of code, with blank lines and comment lines left out.
function godFile(text) {
  const n = text.split("\n").filter((l) => l.trim() && !comment(l)).length;
  return n >= 600 ? [{ line: 1, match: `${n} lines of code` }] : [];
}

const INNER_LAYER = /(?:^|\/)(?:domain|core|entity|entities)\//;
const CONFIG_FILE = /(?:^|\/)(?:config|cfg|conf|env|settings|flags)[^/]*(?:\/|\.go$)/i;
const code = (extra) => (m, line, path) => !comment(line) && (!extra || extra(m, line, path));

const rules = [
  { id: "go-1", title: "Interface beside its only implementation", check: producerInterface },
  { id: "go-3", title: "Receiver named this or self", pattern: /^func \((?:this|self) \*?\w+/ },
  { id: "go-3", title: "Java-style type name", pattern: /^type (?:I[A-Z][a-z]\w* interface|\w+Impl struct)\b/ },
  { id: "go-3", title: "Getter or setter that only forwards a field",
    multiline: /^func \((\w+) \*?\w+\) Get\w+\(\) [^\n{]+\{\s*return \1\.\w+\s*\}|^func \((\w+) \*\w+\) Set\w+\(\w+ [^)\n]+\) \{\s*\2\.\w+ = \w+\s*\}/m },
  { id: "go-5", title: "Untyped map", pattern: /map\[string\](?:interface\{\}|any\b)/, filter: code() },
  { id: "go-6", title: "Junk-drawer package", pattern: /^package (?:utils?|helpers?|common|misc|shared|base|lib)\s*$/ },
  { id: "go-7", title: "Helper the standard library has",
    pattern: /^func (?:[Cc]ontains(?:String|Str|Int)?|[Ss]tringInSlice|[Ii]nSlice|[Ii]nArray|[Ii]ndexOf|[Mm]in(?:Int)?|[Mm]ax(?:Int)?|[Rr]everse(?:Slice)?|(?:[Mm]ap)?[Kk]eys)\s*(?:\[[^\]]*\])?\(/,
    filter: since(21) },
  { id: "go-8", title: "Commented-out code",
    multiline: /(?:^[ \t]*\/\/ ?(?=\S)(?:return\b|if .*\{|for .*\{|\}|defer |go |var |func |[\w.]+\(.*\)\s*$|[\w., ]+ := .+$|[\w.\[\]]+ = [\w.&*"(\[{].*$)[^\n]*\n){2,}/m },
  { id: "go-9", title: "Error wrapped with %v or %s, so errors.Is can't see it", pattern: /fmt\.Errorf\("[^"]*%[vs]"\s*,\s*\w*[eE]rr\w*\)/, filter: code() },
  { id: "go-9", title: "errors.New around fmt.Sprintf", pattern: /errors\.New\(fmt\.Sprintf\(/, filter: code() },
  { id: "go-9", title: "Error matched by its text",
    pattern: /\b\w*[eE]rr\w*\.Error\(\)\s*[!=]=\s*"|strings\.(?:Contains|HasPrefix|HasSuffix|EqualFold)\(\s*\w*[eE]rr\w*\.Error\(\)/, filter: code() },
  { id: "go-9", title: "Sentinel error compared with ==", pattern: /\berr\s*[!=]=\s*(?:\w+\.)?Err[A-Z]\w*/, filter: code() },
  { id: "go-9", title: "Log and return",
    multiline: /if err != nil \{\s*(?:\w+\.)*\w*(?:[lL]og|slog|zap|logrus)\w*\.\w+\([^\n]*\)\s*return [^\n]*\berr\b[^\n]*\s*\}/ },
  // Only calls whose name says they can fail: a second result is as often a bool or a remainder.
  { id: "go-10", title: "Error discarded with _",
    pattern: /^\s*[\w.\[\]]+,\s*_\s*:?=\s*(?:[\w.]+\.)?(?:Atoi|Parse\w*|Read\w*|Open\w*|Create\w*|Marshal\w*|Unmarshal\w*|Decode\w*|Encode\w*|Write\w*|Query\w*|Exec\w*|Do|Get|Post|Dial\w*|Listen\w*|Stat|Lstat|Getwd|Abs|Glob|Compile|New\w*|Scan\w*|Fetch\w*|Find\w*|Save\w*|Send\w*)\(/,
    filter: code() },
  { id: "go-10", title: "Empty or swallowing error branch", multiline: /if err != nil \{\s*(?:return(?: nil(?:, nil)?)?\s*)?\}/ },
  { id: "go-11", title: "Panic or exit in a library package", exclude: notDemo, skipFile: notLibrary, check: libraryExits },
  { id: "go-12", title: "context.TODO()", pattern: /\bcontext\.TODO\(\)/, filter: code() },
  { id: "go-12", title: "New context where one was passed", check: freshContext },
  { id: "go-12", title: "Context stored in a struct", pattern: /^\s+ctx\s+context\.Context\s*(?:\/\/.*)?$/ },
  { id: "go-13", title: "WaitGroup.Add inside the goroutine", multiline: /go func\([^)]*\)\s*\{\s*(?:defer \w+\.Done\(\)\s*)?\w+\.Add\(1\)/ },
  { id: "go-15", title: "God file", check: godFile },
  { id: "go-17", title: "Inner layer importing infrastructure",
    pattern: /^\s*(?:import\s+)?(?:[\w.]+\s+)?"(?:net\/http|database\/sql|github\.com\/(?:gin-gonic\/gin|labstack\/echo|gofiber\/fiber|go-chi\/chi|gorilla\/mux|jackc\/pgx|jmoiron\/sqlx|lib\/pq|go-sql-driver\/mysql|redis\/go-redis|go-redis\/redis|aws\/aws-sdk-go(?:-v2)?)|gorm\.io\/gorm|go\.mongodb\.org\/mongo-driver|google\.golang\.org\/grpc)(?:\/[^"]*)?"/,
    filter: (_m, _line, path) => INNER_LAYER.test(path) },
  { id: "go-18", title: "Exported mutable package variable", pattern: /^var [A-Z]\w*\b(?!.*(?:errors\.New|fmt\.Errorf|regexp\.MustCompile|template\.Must|\bflag\.|\bembed\.|\bsync\.))/,
    filter: (m) => !/^var Err[A-Z]/.test(m) },
  { id: "go-18", title: "init() with hidden setup", exclude: notDemo, skipFile: notLibrary, pattern: /^func init\(\)/ },
  { id: "go-18", title: "Environment read outside the entry point", exclude: notDemo, skipFile: notLibrary,
    pattern: /\bos\.(?:Getenv|LookupEnv)\(/, filter: code((_m, _line, path) => !CONFIG_FILE.test(path)) },
  { id: "go-20", title: "Comparison with a boolean literal", pattern: /[!=]=\s*(?:true|false)\b/, filter: code() },
  { id: "go-20", title: "else after return", multiline: /^[ \t]*return\b[^\n]*\n[ \t]*\} else \{/m },
  { id: "go-20", title: "if that returns its own condition", multiline: /if [^\n{]+\{\s*return true\s*\}\s*(?:else \{\s*)?return false/ },
  { id: "go-20", title: "Sprintf with one bare verb", pattern: /fmt\.Sprintf\("%[sdv]",\s*[^,()]+\)/, filter: code() },
  { id: "go-20", title: "Nil or length check before range",
    multiline: /if (?:(\w+(?:\.\w+)*) != nil|len\((\w+(?:\.\w+)*)\) (?:>|!=) 0) \{\s*for [^\n]*\brange (?:\1|\2) \{|\b(\w+(?:\.\w+)*) != nil && len\(\3\) (?:>|!=) 0/ },
  { id: "go-21", title: "io/ioutil, deprecated since Go 1.16", pattern: /\bioutil\.\w+\(/, filter: code(since(16)) },
  { id: "go-21", title: "interface{} where any reads better", pattern: /(?<!map\[string\])interface\{\}/, filter: code(since(18)) },
  { id: "go-21", title: "rand.Seed, a no-op since Go 1.20", pattern: /\brand\.Seed\(/, filter: code(since(20)) },
  { id: "go-21", title: "strings.Title, deprecated since Go 1.18", pattern: /\bstrings\.Title\(/, filter: code(since(18)) },
  { id: "go-21", title: "Loop variable copy, unneeded since Go 1.22", check: loopVarCopy },
  { id: "go-22", title: "HTTP call with no timeout", exclude: notDemo, pattern: /\bhttp\.(?:Get|Post|PostForm|Head)\(|\bhttp\.DefaultClient\b|&http\.Client\{\}/, filter: code() },
  { id: "go-22", title: "defer inside a loop", check: deferInLoop },
  { id: "go-22", title: "time.Tick leaks its ticker before Go 1.23", pattern: /\btime\.Tick\(/, filter: code(before(23)) },
  { id: "go-22", title: "Forced garbage collection", pattern: /\bruntime\.GC\(\)/, filter: code() },
  { id: "go-23", title: "Restating doc comment", check: restatingDocs },
  { id: "go-23", title: "Narrating comment",
    pattern: /^\s*\/\/\s*(?:Imports?|Define|Defining|Create|Creating|Initiali[sz]e|Initiali[sz]ing|Set ?up|Return|Returning|Call|Calling|Check if|Check for errors?|Loop (?:through|over)|Iterate (?:through|over)|Handle (?:the )?errors?|Declare|Fetch|Fetching)\b[^.,]{0,40}$/ },
  { id: "go-23", title: "Section banner", exclude: notDemo, pattern: /^\s*\/\/ ?(?:[=\-*#]{4,}|[─━═]{2,})/ },
  { id: "go-24", title: "Trace log noise", pattern: /\.\w+\(\s*(?:ctx,\s*)?"(?:Entering|Exiting|Entered|Exited|Inside|Leaving)\b/i, filter: code() },
  { id: "go-25", title: "Print in a library package", exclude: notDemo, skipFile: notLibrary, pattern: /\bfmt\.Print(?:ln|f)?\(/, filter: code() },
  { id: "go-25", title: "Debug residue", exclude: notDemo, pattern: /(?<![\w.])println\(|\bspew\.Dump\(|\bpretty\.Println\(/, filter: code() },
  { id: "go-25", title: "Not implemented", exclude: notDemo, pattern: /panic\("(?:not implemented|unimplemented|todo)\b|errors\.New\("not implemented/i, filter: code() },
  { id: "go-25", title: "Demo residue",
    pattern: /\/\/.*(?:\bIn a real (?:app|application|implementation|project|system|world)|for demonstration purposes|simplified (?:version|example|implementation)|placeholder implementation)/i },
  { id: "go-25", title: "TODO without owner or issue",
    pattern: /\/\/\s*(?:TODO|FIXME|XXX|HACK)\b(?!\s*(?:\([\w.@ -]+\)|@\w+))(?!.*(?:#\d+|https?:\/\/|\b[A-Z][A-Z0-9]+-\d+))/ },
  { id: "go-26", title: "Name repeats its package", exclude: notDemo, check: stutter },
];

export default rules.map((rule) => ({ files, exclude, ...rule, skipFile: rule.skipFile ?? generated }));
