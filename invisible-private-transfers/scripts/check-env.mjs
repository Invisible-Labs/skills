#!/usr/bin/env node
// Checks the current project for the Invisible SDK, offline.
// Usage: node <skill-dir>/scripts/check-env.mjs [projectDir]
// Prints one line per check and exits 1 when a check fails. Opens no network connection:
// `connect` validates the network against the installed build without opening a socket.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PACKAGE_NAME = "@invisible-labs/sdk";
const TRANSFER_EXPORT = "./transfer";
const NODE_EXPORT = "./node";
const WORKERD_CONDITION = "workerd";
const NETWORKS = ["mainnet", "devnet"];
const NPM_TAG = { mainnet: "latest", devnet: "devnet" };
const BUILD_MISMATCH = /This SDK build targets (\w+)/;

const projectDir = resolve(process.argv[2] ?? process.cwd());
let failed = false;
const report = (ok, label, detail) => {
  if (!ok) failed = true;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${detail}`);
};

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

function findPackageDir(start) {
  for (let dir = start; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", ...PACKAGE_NAME.split("/"));
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dirname(dir) === dir) return null;
  }
}

const packageDir = findPackageDir(projectDir);
if (!packageDir) {
  report(false, "sdk", `${PACKAGE_NAME} not installed. npm install ${PACKAGE_NAME}@latest (Mainnet) or @devnet (Devnet)`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
report(true, "sdk", `${PACKAGE_NAME}@${manifest.version} at ${packageDir}`);

const engines = manifest.engines?.node;
report(!engines || satisfies(process.version, engines), "node", `${process.version}, SDK requires ${engines ?? "any"}`);

const exportsMap = manifest.exports ?? {};
const transferEntry = exportsMap[TRANSFER_EXPORT];
report(Boolean(transferEntry), "transfer export", transferEntry
  ? `${PACKAGE_NAME}/transfer available`
  : "missing: install a release whose changelog lists @invisible-labs/sdk/transfer");
report(Boolean(exportsMap[NODE_EXPORT]), "node export", exportsMap[NODE_EXPORT]
  ? `${PACKAGE_NAME}/node available (fileStorage)`
  : "missing: no fileStorage in this release");

const hasWorkerd = typeof transferEntry === "object" && transferEntry !== null && WORKERD_CONDITION in transferEntry;
// Informational: only Cloudflare Workers projects need it, so it never fails the run.
console.log(`note cloudflare workers: ${hasWorkerd
  ? `"${WORKERD_CONDITION}" export condition present (deploy with Wrangler, no WASM workaround)`
  : `no "${WORKERD_CONDITION}" export condition: no built-in Cloudflare Workers support in this release`}`);

if (transferEntry) {
  const file = join(packageDir, typeof transferEntry === "string" ? transferEntry : transferEntry.import);
  try {
    const sdk = await import(pathToFileURL(file).href);
    let network = null;
    for (const candidate of NETWORKS) {
      try {
        const client = await sdk.connect({ network: candidate });
        await sdk.close(client);
        network = candidate;
        break;
      } catch (error) {
        const match = BUILD_MISMATCH.exec(String(error?.message));
        if (match) { network = match[1]; break; }
        throw error;
      }
    }
    report(true, "network", `this build targets ${network} (npm tag @${NPM_TAG[network]}); pass network: "${network}" to connect`);
    if (network === "mainnet") console.log("note Mainnet moves real SOL: get the developer's explicit OK before any real transfer.");
  } catch (error) {
    report(false, "network", `could not load the transfer entrypoint: ${error?.message ?? error}`);
  }
}
process.exit(failed ? 1 : 0);
