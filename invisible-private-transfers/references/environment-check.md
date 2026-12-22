# Environment check (L0, offline)

Run before writing code and again before "done", in every package that imports the SDK (a monorepo
with a web app and a server: both). Standard commands only: this skill ships no script. Compare each
result with `facts.json`. Report each line as ok, `FAIL` (fix it first) or `WARN` (fix or explain).

| # | Check | Command | ok when | Fix on `FAIL` |
| --- | --- | --- | --- | --- |
| 1 | SDK declared with an exact version | read `dependencies` (or `devDependencies`) in the app's `package.json` | `"@invisible-labs/sdk": "<x.y.z>"`, no `^`, `~`, range or `latest` | `npm install --save-exact @invisible-labs/sdk@<facts.json sdk.version>` |
| 2 | Lockfile committed | `ls package-lock.json npm-shrinkwrap.json pnpm-lock.yaml yarn.lock bun.lock bun.lockb` (here or in a parent workspace) | one exists and is tracked by git | `npm install`, commit the lockfile, install with `npm ci` |
| 3 | Installed version | `npm ls @invisible-labs/sdk` | equals `facts.json` `sdk.version` | same as line 1. A plain `x.y.z` release newer than `facts.json` is a `WARN`, not a `FAIL`: update this skill (`npx skills add Invisible-Labs/skills`); until then the installed `.d.ts` wins |
| 4 | Installed package manifest | `cat node_modules/@invisible-labs/sdk/package.json` (in a workspace, the hoisted copy `npm ls` points to) | `version` as line 3; `exports` has `./transfer` and `./node` (`facts.json` `sdk.requiredExports`) | same as line 1. A missing `./transfer` usually means the npm `devnet` build: never use it (`pitfalls.md`) |
| 5 | Node version | `node -v` | inside the SDK `engines.node` range (same file, or `facts.json` `sdk.engines.node`) | install a Node in the range; pin it (`.nvmrc`, Docker image, CI) |
| 6 | App `engines` | read `engines.node` in the app's `package.json` | equals the SDK range | `WARN` only: copy the SDK range |
| 7 | Cloudflare Workers support (note) | in the manifest of line 4, `exports["./transfer"]` | has a `workerd` key: deploy with Wrangler, no WebAssembly workaround (`cloudflare-workers.md`) | informational, never a `FAIL` |
| 8 | Coordinator releases (note) | `grep -l strictReleasePin node_modules/@invisible-labs/sdk/dist/*.d.ts` | a file listed: SDK 0.4.0 or later, accepts coordinator releases on the public compatible list; keep `strictReleasePin` at `false`. None: SDK 0.3.0, every coordinator release needs an SDK update (`releases-and-testing.md`) | informational, never a `FAIL` |

- The network: Invisible runs on Mainnet only and the release named in `facts.json` is a Mainnet
  build. Pass `network: "mainnet"` to `connect`: it validates the network against the installed
  build and opens no socket, so your app's first `connect` proves it offline (a wrong build throws
  there, `pitfalls.md`).
- Mainnet moves real SOL: get the developer's explicit OK before any funded transfer.
- This check reads files only. It proves the right SDK build, not that the host reaches the
  coordinator: that is L2 (`releases-and-testing.md`, "L2: attested session").

Report line: `L0 environment: <n> ok / <n> FAIL / <n> WARN (<each WARN explained>)`.
