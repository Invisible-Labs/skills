#!/usr/bin/env node
// Checks the current project for the Invisible SDK, offline.
// Usage: node <skill-dir>/scripts/check-env.mjs [projectDir]
// Prints one line per check and exits 1 when a check fails. Opens no network connection:
// `connect` validates the network against the installed build without opening a socket.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FACTS_FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "facts.json");
const facts = JSON.parse(readFileSync(FACTS_FILE, "utf8"));
const PACKAGE_NAME = facts.sdk.package;
const EXPECTED_VERSION = facts.sdk.version;
const EXPECTED_NETWORK = facts.sdk.network;
const REQUIRED_EXPORTS = facts.sdk.requiredExports;
const TRANSFER_EXPORT = "./transfer";
const WORKERD_CONDITION = "workerd";
const LOCKFILES = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"];
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SIGNED_RELEASES_OPTION = facts.signedCoordinatorReleases.detectOption;
const TYPES_DIR = "dist";
const TYPES_SUFFIX = ".d.ts";
const PLAIN_RELEASE = /^\d+\.\d+\.\d+$/;
const INSTALL_FIX = `npm install --save-exact ${PACKAGE_NAME}@${EXPECTED_VERSION}`;

const projectDir = resolve(process.argv[2] ?? process.cwd());
let failed = false;
const report = (ok, label, detail) => {
  if (!ok) failed = true;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${detail}`);
};
const warn = (label, detail) => console.log(`WARN ${label}: ${detail}`);

/** Satisfies a range like "^22.23.4 || ^24.22.1 || >=22.21". Only ^ and >= are supported. */
function satisfies(version, range) {
  const parse = (text) => text.replace(/^v/, "").split(".").map(Number);
  const [major, minor, patch] = parse(version);
  const atLeast = (a, b) => a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] >= b[2];
  return range.split("||").some((part) => {
    const clause = part.trim();
    if (clause.startsWith("^")) {
      const want = parse(clause.slice(1));
      return major === want[0] && atLeast([major, minor, patch], want);
    }
    if (clause.startsWith(">=")) return atLeast([major, minor, patch], parse(clause.slice(2)));
    return false;
  });
}

/** True for a plain x.y.z release above `expected`. A prerelease or tagged build is never "newer". */
function isNewerRelease(version, expected) {
  if (!PLAIN_RELEASE.test(version)) return false;
  const [a, b] = [version, expected].map((text) => text.split(".").map(Number));
  return a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];
}

function findUp(start, relativePath) {
  for (let dir = start; ; dir = dirname(dir)) {
    const candidate = join(dir, relativePath);
    if (existsSync(candidate)) return candidate;
    if (dirname(dir) === dir) return null;
  }
}

// 1. The app's own dependency declaration and lockfile.
const appManifestPath = findUp(projectDir, "package.json");
if (appManifestPath) {
  const app = JSON.parse(readFileSync(appManifestPath, "utf8"));
  const declared = app.dependencies?.[PACKAGE_NAME] ?? app.devDependencies?.[PACKAGE_NAME];
  if (declared === undefined) {
    report(false, "dependency", `${PACKAGE_NAME} is not declared in ${appManifestPath}. Fix: ${INSTALL_FIX}`);
  } else if (!EXACT_VERSION.test(declared)) {
    report(false, "dependency", `"${declared}" is not an exact version. Fix: ${INSTALL_FIX}`);
  } else {
    report(true, "dependency", `${PACKAGE_NAME}@${declared} pinned`);
  }
  const appDir = dirname(appManifestPath);
  const lockfile = LOCKFILES.map((name) => findUp(appDir, name)).find((path) => path !== null);
  if (lockfile) report(true, "lockfile", lockfile);
  else report(false, "lockfile", "no lockfile found. Fix: run npm install, commit package-lock.json, install with npm ci");
  if (app.engines?.node === undefined) warn("app engines", `no engines.node in ${appManifestPath}: copy the SDK range "${facts.sdk.engines.node}"`);
  else if (app.engines.node !== facts.sdk.engines.node) warn("app engines", `"${app.engines.node}" differs from the SDK range "${facts.sdk.engines.node}"`);
} else {
  warn("dependency", `no package.json found above ${projectDir}`);
}

// 2. The installed package.
const packageDir = findUp(projectDir, join("node_modules", ...PACKAGE_NAME.split("/"), "package.json"));
if (!packageDir) {
  report(false, "sdk", `${PACKAGE_NAME} not installed. Fix: ${INSTALL_FIX}`);
  process.exit(1);
}
const installedDir = dirname(packageDir);
const manifest = JSON.parse(readFileSync(packageDir, "utf8"));
if (manifest.version === EXPECTED_VERSION) {
  report(true, "sdk", `${PACKAGE_NAME}@${manifest.version} at ${installedDir}`);
} else if (isNewerRelease(manifest.version, EXPECTED_VERSION)) {
  // A required SDK upgrade must not be blocked by an older copy of this skill.
  warn("sdk", `${PACKAGE_NAME}@${manifest.version} installed is newer than this skill (${EXPECTED_VERSION}). ` +
    `Update the skill (npx skills add Invisible-Labs/skills); until then the installed .d.ts wins over the skill text`);
} else {
  report(false, "sdk", `${PACKAGE_NAME}@${manifest.version} installed, this skill is written for ${EXPECTED_VERSION}. ` +
    `Fix: ${INSTALL_FIX}`);
}

const engines = manifest.engines?.node;
report(!engines || satisfies(process.version, engines), "node", `${process.version}, SDK requires ${engines ?? "any"}`);

const exportsMap = manifest.exports ?? {};
for (const entry of REQUIRED_EXPORTS) {
  report(Boolean(exportsMap[entry]), `export ${entry}`, exportsMap[entry]
    ? `${PACKAGE_NAME}${entry.slice(1)} available`
    : `missing in this release. Fix: ${INSTALL_FIX}`);
}

const transferEntry = exportsMap[TRANSFER_EXPORT];
const hasWorkerd = typeof transferEntry === "object" && transferEntry !== null && WORKERD_CONDITION in transferEntry;
// Informational: only Cloudflare Workers projects need it, so it never fails the run.
console.log(`note cloudflare workers: ${hasWorkerd
  ? `"${WORKERD_CONDITION}" export condition present (deploy with Wrangler, no WASM workaround)`
  : `no "${WORKERD_CONDITION}" export condition: no built-in Cloudflare Workers support in this release`}`);

// Informational: which coordinator releases this SDK accepts (references/releases-and-testing.md).
const typesDir = join(installedDir, TYPES_DIR);
const acceptsSignedReleases = existsSync(typesDir) && readdirSync(typesDir)
  .filter((name) => name.endsWith(TYPES_SUFFIX))
  .some((name) => readFileSync(join(typesDir, name), "utf8").includes(SIGNED_RELEASES_OPTION));
console.log(`note coordinator releases: ${acceptsSignedReleases
  ? `signed coordinator releases supported (${SIGNED_RELEASES_OPTION} found in the installed types): a coordinator release needs no SDK update unless it is an announced breaking change`
  : `pinned SDK (no ${SIGNED_RELEASES_OPTION} in the installed types): every coordinator release needs an SDK update`}`);

// 3. The build targets Mainnet: connect validates the network offline and opens no socket.
if (transferEntry) {
  const file = join(installedDir, typeof transferEntry === "string" ? transferEntry : transferEntry.import);
  try {
    const sdk = await import(pathToFileURL(file).href);
    const client = await sdk.connect({ network: EXPECTED_NETWORK });
    await sdk.close(client);
    report(true, "network", `this build targets ${EXPECTED_NETWORK}; pass network: "${EXPECTED_NETWORK}" to connect`);
    console.log("note Mainnet moves real SOL: get the developer's explicit OK before any funded transfer.");
  } catch (error) {
    report(false, "network", `this build does not accept network "${EXPECTED_NETWORK}" (${error?.message ?? "unknown error"}). Fix: ${INSTALL_FIX}`);
  }
}
process.exit(failed ? 1 : 0);
