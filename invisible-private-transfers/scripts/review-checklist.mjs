#!/usr/bin/env node
// Heuristic review of a project against the invisible-private-transfers rules.
// Usage: node <skill-dir>/scripts/review-checklist.mjs [projectDir]
// Regex checks only: a clean run is a review aid, not a proof. Read every finding in context.
// Exits 1 when a FAIL finding is reported.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"]);
const SKIPPED_DIRS = new Set(["node_modules", "dist", "build", ".git", ".next", "out", "coverage", ".agents", ".claude", ".wrangler", ".vercel"]);
/** Bundled or minified output: it contains the SDK's own option names and would flag itself. */
const BUNDLED_FILE = /(?:\.min\.[cm]?js|(?:^|[./-])bundle[^/]*\.[cm]?js)$/;
const MAX_SOURCE_LINE = 2000;
const SECRET_NAMES = "recoveryCode|statusSecret|userIdSecret|encryptionKey|STORAGE_KEY";
const LOG_CALL = String.raw`(?:console\.(?:log|info|warn|error|debug|trace)|logger\.\w+|\blog\.\w+)\s*\(`;

/** Line rules: [level, id, regex, message]. */
const LINE_RULES = [
  ["FAIL", "secret-logged", new RegExp(`${LOG_CALL}[^\\n]*\\b(?:${SECRET_NAMES})\\b`), "a secret appears in a log call"],
  ["WARN", "object-logged", new RegExp(`${LOG_CALL}[^\\n]*\\b(?:transfer|created|result)\\b\\s*\\)`), "a whole transfer object may be logged (it holds recoveryCode and statusSecret)"],
  ["WARN", "float-lamports", /\*\s*1e9\b|\b1e9\s*\*|\*\s*1_?000_?000_?000\b|parseFloat\([^)]*\)\s*\*|\*\s*parseFloat\(|Number\([^()]*\)\s*\*\s*(?:1e9|LAMPORTS_PER_SOL)|LAMPORTS_PER_SOL\s*\*\s*(?:parseFloat|Number)\(|Math\.round\([^)]*\*\s*(?:1e9|LAMPORTS_PER_SOL)/, "SOL to lamports with floating point: parse the text with BigInt"],
  ["FAIL", "filestorage-wrong-entry", /import\s*\{[^}]*\bfileStorage\b[^}]*\}\s*from\s*["']@invisible-labs\/sdk\/transfer["']/, "fileStorage comes from @invisible-labs/sdk/node"],
  ["FAIL", "errors-wrong-entry", /import\s*\{[^}]*\b(?:CommandError|StorageError|TransportError|AttestationError|PolicyValidationError|normalizeError)\b[^}]*\}\s*from\s*["']@invisible-labs\/sdk\/transfer["']/, "error classes and normalizeError come from the root @invisible-labs/sdk"],
  ["WARN", "hardcoded-window", /\b15\s*\*\s*60\s*\*\s*1_?000\b|\b900_?000\b|\b10\s*\*\s*60\s*\*\s*1_?000\b/, "a hardcoded 15 or 10 minute duration: read depositExpiresAtMs and use depositWindowRemainingMs"],
  ["FAIL", "solana-pay-marker", /solana:[^"'`\s]*[?&](?:reference|memo)=/, "Solana Pay reference or memo puts a public marker on the deposit"],
  // WARN, not FAIL: an app can hold other Solana Pay links (a non-private checkout) that rightly carry an amount.
  ["WARN", "solana-pay-amount", /solana:[^"'`\s]*[?&]amount=/, "Solana Pay amount on a deposit QR: the request carries no amount, the QR is the address only and the user picks 1.5 to 100 SOL"],
  ["WARN", "connect-without-network", /\bconnect\(\s*\{(?![^}]*\bnetwork\b)[^}]*\}/, "connect without an explicit network"],
  ["FAIL", "network-not-mainnet", /\bnetwork\s*:\s*["'`](?!mainnet["'`])\w+["'`]/, "Invisible runs on Mainnet only: pass network: \"mainnet\""],
  ["WARN", "normalize-error-shown", /(?:\{\s*normalizeError\(|\b(?:alert|reply|show\w*|set\w*(?:Error|Message|Status)\w*|toast\w*)\(\s*normalizeError\()/, "normalizeError output shown to a user: it carries codes, lamports and user input; map error.code to user-copy.md sentences"],
];

const BROWSER_FILE = /from\s*["']react(?:-dom)?["']|\bwindow\.|\bdocument\.|import\.meta\.env/;
const NODE_SERVER_FILE = /from\s*["'](?:node:http|express|fastify|grammy|telegraf|hono)["']/;
const TRANSFER_IMPORT = /from\s*["']@invisible-labs\/sdk\/transfer["']/;
const LP_IMPORT = /from\s*["']@invisible-labs\/sdk\/lp["']/;
const WORKER_FILE = /from\s*["']cloudflare:workers["']/;
const WRANGLER_CONFIGS = new Set(["wrangler.toml", "wrangler.json", "wrangler.jsonc"]);
const WASM_SHIM = /\bWebAssembly\.instantiate\s*=(?!=)/;

const PACKAGE_NAME = "@invisible-labs/sdk";
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const CREATE_CALL = /\bcreateTransfer\s*\(/;
const USER_ID_FIELD = /\buserId\b/;

const root = resolve(process.argv[2] ?? process.cwd());
const findings = [];
/** Project-wide facts: a rule may be satisfied in another file than the one that triggers it. */
const project = { server: null, creates: null, storage: false, recoveryCode: false };
/** Cloudflare Worker project roots (directories holding a Wrangler config). */
const workerRoots = [];
const inWorkerProject = (file) => workerRoots.some((dir) => file.startsWith(dir + "/"));
const workerFiles = [];
const add = (level, id, file, line, message) => findings.push({ level, id, file: relative(root, file), line, message });

function walk(dir) {
  const names = readdirSync(dir);
  if (names.some((name) => WRANGLER_CONFIGS.has(name))) workerRoots.push(dir);
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIPPED_DIRS.has(name)) walk(path);
    } else if (name === "package.json") {
      scanManifest(path);
    } else if (SOURCE_EXTENSIONS.has(extname(name)) && !BUNDLED_FILE.test(name)) {
      scan(path);
    }
  }
}

function scanManifest(file) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return;
  }
  const declared = manifest.dependencies?.[PACKAGE_NAME] ?? manifest.devDependencies?.[PACKAGE_NAME];
  if (declared !== undefined && !EXACT_VERSION.test(declared)) {
    add("FAIL", "sdk-not-pinned", file, 1, `${PACKAGE_NAME} "${declared}": pin the exact version of the skill's facts.json and commit the lockfile`);
  }
}

// Removes line and block comments, keeping line breaks, so a comment cannot satisfy a rule.
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

function scan(file) {
  const raw = readFileSync(file, "utf8");
  if (raw.split("\n").some((line) => line.length > MAX_SOURCE_LINE)) return; // generated or minified
  const text = stripComments(raw);
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    for (const [level, id, regex, message] of LINE_RULES) if (regex.test(line)) add(level, id, file, index + 1, message);
  });
  const browser = BROWSER_FILE.test(text);
  if (browser && /@invisible-labs\/sdk\/node/.test(text)) add("FAIL", "node-in-browser", file, 1, "@invisible-labs/sdk/node imported in browser code");
  if (browser && /\buserIdSecret\b/.test(text)) add("FAIL", "secret-in-browser", file, 1, "userIdSecret is server-only");
  if (NODE_SERVER_FILE.test(text)) project.server = project.server ?? file;
  if (WORKER_FILE.test(text) || inWorkerProject(file)) workerFiles.push({ file, text });
  if (TRANSFER_IMPORT.test(text) && CREATE_CALL.test(text)) {
    project.creates = project.creates ?? file;
    if (!USER_ID_FIELD.test(text)) {
      const line = lines.findIndex((l) => CREATE_CALL.test(l));
      add("WARN", "create-without-userid", file, line + 1, "createTransfer without userId: same-user exclusion is silently off (see references/identity.md)");
    }
  }
  if (/\bstorage\s*:/.test(text)) project.storage = true;
  if (/\.recoveryCode\b|\brecoveryCode\s*[,}:]/.test(text)) project.recoveryCode = true;
}

walk(root);
for (const { file, text } of workerFiles) {
  project.server = project.server ?? file;
  if (LP_IMPORT.test(text)) add("FAIL", "lp-in-worker", file, 1, "@invisible-labs/sdk/lp in a Cloudflare Worker: only /transfer is supported there");
  const shimLine = text.split("\n").findIndex((line) => WASM_SHIM.test(line));
  if (shimLine >= 0) add("WARN", "wasm-shim-in-worker", file, shimLine + 1, "WebAssembly.instantiate patched in a Worker: remove it when the installed SDK has the workerd condition (check-env.mjs reports it)");
}
if (project.server && project.creates && !project.storage) {
  add("WARN", "server-without-storage", project.server, 1, "long-lived server without storage: records are lost on restart; use fileStorage (Node) or a Durable Object StorageAdapter (Workers), or keep statusSecret and recoveryCode yourself");
}
if (project.creates && !project.recoveryCode) {
  add("WARN", "recovery-code-unused", project.creates, 1, "createTransfer without showing or keeping recoveryCode");
}
for (const f of findings) console.log(`${f.level} ${f.id} ${f.file}:${f.line} ${f.message}`);
const failures = findings.filter((f) => f.level === "FAIL").length;
console.log(`${findings.length} finding(s), ${failures} FAIL. Heuristic only: review the code too.`);
process.exit(failures > 0 ? 1 : 0);
