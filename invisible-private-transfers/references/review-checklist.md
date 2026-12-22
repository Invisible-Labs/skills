# Review checklist (L0, heuristic)

Read the project's source against these rules after each meaningful change and before "done".
Search with your own tools (`grep -rnE`, your editor search), skipping `node_modules`, `dist`,
`build`, `.next`, `out`, `coverage`, `.wrangler`, `.vercel` and minified or bundled files. This
skill ships no script. A pattern match is a lead: read each hit in context and drop false hits.
A clean pass is a review aid, never a proof.

`FAIL`: fix before "done". `WARN`: fix, or explain in the report why it is right.

## Line patterns

| Level | Rule | Look for | Why |
| --- | --- | --- | --- |
| FAIL | Secret logged | a log call (`console.*`, `logger.*`, `log.*`) whose line names `recoveryCode`, `statusSecret`, `userIdSecret`, `encryptionKey` or `STORAGE_KEY` | the secret ends up in log storage |
| WARN | Whole transfer logged | a log call ending with a bare `transfer`, `created` or `result` | the object holds `recoveryCode` and `statusSecret` |
| WARN | Float lamports | `* 1e9`, `* 1_000_000_000`, `parseFloat(...) *`, `Number(...) * LAMPORTS_PER_SOL`, `Math.round(... * 1e9)` | parse the SOL text with `BigInt` (`deposit.md`) |
| FAIL | `fileStorage` from the wrong entry | `fileStorage` imported from `@invisible-labs/sdk/transfer` | it comes from `@invisible-labs/sdk/node` |
| FAIL | Errors from the wrong entry | `CommandError`, `StorageError`, `TransportError`, `AttestationError`, `PolicyValidationError` or `normalizeError` imported from `@invisible-labs/sdk/transfer` | they come from the root `@invisible-labs/sdk` |
| WARN | Hardcoded deposit window | `15 * 60 * 1000`, `900000`, `10 * 60 * 1000` | read `depositExpiresAtMs`, use `depositWindowRemainingMs` |
| FAIL | Solana Pay marker | a `solana:` link with `reference=` or `memo=` | a public marker on the deposit |
| WARN | Solana Pay amount | a `solana:` deposit link with `amount=` | the request carries no amount: the QR is the address only and the user picks 1.5 to 100 SOL. Another, non-private checkout link may rightly carry an amount |
| WARN | `connect` without a network | `connect({ ... })` with no `network` key | pass `network: "mainnet"` |
| FAIL | Network other than Mainnet | `network: "<anything but mainnet>"` | Invisible runs on Mainnet only |
| WARN | `normalizeError` shown to a user | `normalizeError(` inside `alert`, `reply`, `show*`, `set*Error` / `set*Message` / `set*Status`, `toast*` or a JSX `{normalizeError(...)}` | it carries codes, lamports and user input: map `error.code` to `user-copy.md` sentences |

## File and project rules

| Level | Rule | Look for | Why |
| --- | --- | --- | --- |
| FAIL | SDK not pinned | any `package.json` declaring `@invisible-labs/sdk` with a range | pin the exact version of `facts.json`, commit the lockfile |
| FAIL | `/node` in browser code | a file importing React, using `window.`, `document.` or `import.meta.env` that also imports `@invisible-labs/sdk/node` | Node-only entry |
| FAIL | `userIdSecret` in browser code | the same browser files naming `userIdSecret` | server-only secret (`identity.md`) |
| WARN | `createTransfer` without `userId` | a file importing `@invisible-labs/sdk/transfer` and calling `createTransfer(` that never names `userId` | same-user exclusion is silently off (`identity.md`). Also read wrapped calls: the search cannot see them |
| FAIL | `/lp` in a Cloudflare Worker | a file under a directory holding `wrangler.toml`, `wrangler.json` or `wrangler.jsonc`, or importing `cloudflare:workers`, that imports `@invisible-labs/sdk/lp` | only `/transfer` is supported there |
| WARN | WebAssembly shim in a Worker | `WebAssembly.instantiate =` in Worker code | remove it when the installed SDK has the `workerd` condition (`environment-check.md`, line 7) |
| WARN | Long-lived server without storage | a Node server (`node:http`, `express`, `fastify`, `grammy`, `telegraf`, `hono`) or Worker that creates transfers, with no `storage:` option anywhere | records are lost on restart: `fileStorage` (Node) or a Durable Object `StorageAdapter` (Workers), or keep `statusSecret` and `recoveryCode` yourself |
| WARN | Recovery Code unused | the project creates transfers and never reads `recoveryCode` | show or keep it (`status-and-recovery.md`) |

## What the search cannot see

A secret reaching a log through a variable, a possible second payment, ownership checks, CSP,
timing and concurrency. Cover them with the acceptance checklist of `agent-workflow.md`.

Report line: `L0 review: <n> FAIL / <n> WARN (<each WARN explained>)`.
