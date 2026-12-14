#!/usr/bin/env node
// Proof level L2: opens one attested session to the Invisible coordinator from this machine with the
// project's installed SDK, then closes it. No transfer, no shared slot, no funds.
// Usage: node <skill-dir>/scripts/attested-session.mjs [projectDir]
// Opens a network connection to Mainnet. Exits 1 when the session is not attested.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PACKAGE_NAME = "@invisible-labs/sdk";
const ROOT_EXPORT = ".";
const PRESETS_EXPORT = "./presets";
const SESSION_TIMEOUT_MS = 60_000;

const projectDir = resolve(process.argv[2] ?? process.cwd());

function findUp(start, relativePath) {
  for (let dir = start; ; dir = dirname(dir)) {
    const candidate = join(dir, relativePath);
    if (existsSync(candidate)) return candidate;
    if (dirname(dir) === dir) return null;
  }
}

// The package is ESM only: read its export map from the project, as check-env.mjs does.
const manifestPath = findUp(projectDir, join("node_modules", ...PACKAGE_NAME.split("/"), "package.json"));
let sdk;
let presets;
try {
  if (manifestPath === null) throw new Error("not installed");
  const exportsMap = JSON.parse(readFileSync(manifestPath, "utf8")).exports ?? {};
  const load = (entry) => {
    const target = exportsMap[entry];
    return import(pathToFileURL(join(dirname(manifestPath), typeof target === "string" ? target : target.import)).href);
  };
  sdk = await load(ROOT_EXPORT);
  presets = await load(PRESETS_EXPORT);
} catch {
  console.log(`FAIL sdk: cannot load ${PACKAGE_NAME} from ${projectDir}. Run check-env.mjs first.`);
  process.exit(1);
}

const timeout = setTimeout(() => {
  console.log(`FAIL session: no attested session after ${SESSION_TIMEOUT_MS} ms. Check outbound wss and https access.`);
  process.exit(1);
}, SESSION_TIMEOUT_MS);

const startedAtMs = Date.now();
try {
  const session = await sdk.createSession({ coordinatorUrl: presets.INVISIBLE_COORDINATOR_URL });
  const attested = sdk.attestation.current(session) !== null;
  sdk.closeSession(session);
  console.log(`${attested ? "ok  " : "FAIL"} session: attested=${attested} in ${Date.now() - startedAtMs} ms, node ${process.version}`);
  process.exitCode = attested ? 0 : 1;
} catch (error) {
  // The code only: never print the message of an unknown error.
  const code = sdk.isInvisibleError(error) ? `${error.constructor.name} ${error.code}` : "unexpected error";
  console.log(`FAIL session: ${code}. An attestation code usually means the SDK is older than the running coordinator: references/releases-and-testing.md`);
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
}
