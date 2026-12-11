---
name: invisible-private-transfers
description: Builds private SOL transfers on Solana with the Invisible SDK (@invisible-labs/sdk/transfer - connect, createTransfer, waitForTransfer, refundTransfer). Use when a developer wants to send SOL privately or break the on-chain link between sender and recipient, or adds Invisible to a Telegram bot, Node backend, serverless function (Vercel, Next.js, AWS Lambda), Cloudflare Worker, React or browser web app, or Chrome extension, or asks about the deposit address, exact amount, deposit deadline, Recovery Code, refunds, fileStorage, or Invisible SDK errors. Not for token swaps, plain SOL transfers with @solana/kit, or providing liquidity as an LP.
license: MIT
compatibility: Node.js 22.23.4+, 24.22.1+ or 26.12.1+, Cloudflare Workers (/transfer only), or a browser with Web Crypto and WebSocket. Needs an @invisible-labs/sdk release that exports /transfer.
metadata:
  sdk-package: "@invisible-labs/sdk"
  facts: facts.json
---

# Invisible private transfers

A private transfer: your app asks the coordinator for a one-time deposit address, the user sends the
exact amount from their own wallet, and the destination is paid from other liquidity, with no direct
on-chain link to the sender. The SDK never signs or sends the deposit.

## Rules (always apply, even after context compaction)

1. **Mainnet moves real SOL.** `@invisible-labs/sdk@latest` is Mainnet, `@invisible-labs/sdk@devnet`
   is Devnet. Each build serves one network; pass the same `network` to `connect`. Never run a real
   transfer, fund a deposit, or tell the user to fund one without the developer's explicit OK.
   There is no public sandbox.
2. **You never sign or send the deposit, and never ask for a private key or seed phrase.** The user
   pays from a wallet they control (not an exchange account: a refund goes back to the sender).
3. **Exact amount, integer lamports, 1.5 to 100 SOL inclusive** (`MIN_ENTRY_AMOUNT_LAMPORTS`,
   `MAX_ENTRY_AMOUNT_LAMPORTS`). Parse SOL strings with BigInt, never `parseFloat(x) * 1e9`. Show
   `transfer.amountLamports` exactly. Any other amount, or a late deposit, is not credited.
4. **Deadline: read `depositExpiresAtMs`, never hardcode a duration.** Keep a 5-minute margin:
   `depositWindowRemainingMs(transfer.depositExpiresAtMs)` already applies it. Hide the pay button
   and QR code when it returns 0, and never fund an expired transfer: create a new one.
5. **`recoveryCode` is shown to the user once, right after creation, and never logged.** It exists
   only on the object returned by `createTransfer` (`listTransfers` omits it). Show it by default
   (own message or panel, copy or download), even when your storage also keeps it: it is the user's
   way to refund if your app loses its data. It can cancel (refund) a transfer, never redirect funds.
6. **`statusSecret` is never logged, never put in a URL.** Without persistence, keep it with the
   `transferId` to follow the transfer after a restart.
7. **Choose persistence for the host** (decision tree below). Node with no storage loses everything
   on restart.
8. **Multi-user apps check ownership** (your own user id in `metadata`) before showing a status or
   accepting a refund. `userIdSecret` is server-only.
9. **Release the process:** call `close(client)` when a script is done (sockets otherwise stay open
   about 60 s), and on server shutdown.
10. **The installed types win.** If this skill and
    `node_modules/@invisible-labs/sdk/dist/transfer.d.ts` disagree, follow the `.d.ts` and tell the
    developer. Values below are checked in `facts.json`.
11. **Privacy claims and user text stay honest and plain.** The deposit is public; the payout has
    no direct on-chain link to it, a heuristic, not a guarantee. Never write "anonymous" or
    "untraceable". Read `references/privacy.md` before a privacy claim, a `payoutWindow` choice or a
    logging decision, and use the sentences of `references/user-copy.md` (or equally plain ones) for
    every message the end user sees.

## Examples to start from

Read the matching example before writing code; link it, do not paste it wholesale.

| Host                       | Example                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| Node HTTP backend          | [`backend/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/backend)                                    |
| Telegram bot (Node)        | [`telegram-bot/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/telegram-bot)                          |
| Telegram bot (Workers)     | [`telegram-bot/cloudflare-worker/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/telegram-bot/cloudflare-worker) |
| Browser web app            | [`web-app/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/web-app)                                    |

## Before writing code

- Run `node <skill-dir>/scripts/check-env.mjs` in the project: Node version, SDK version, `/transfer`
  export, and the network of the installed build. No network call.
- Ask, if not stated: which network, which host (decision tree), single or multi user.

## Decision tree: where the transfer records live

| Host                                  | `connect` options                                                            | Read                              |
| ------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------- |
| Node server, bot, Node worker process (long-lived) | `storage: fileStorage(dir, { encryptionKey })` from `@invisible-labs/sdk/node` | references/node-and-telegram.md   |
| Browser page or Chrome extension      | `clientPersistence: true` (localStorage / chrome.storage.local)              | references/web-and-extension.md   |
| Cloudflare Worker (Wrangler)          | `storage:` your Durable Object `StorageAdapter`, or none: keep `statusSecret` | references/cloudflare-workers.md  |
| One-shot script, CLI, test            | none (memory only); keep `statusSecret` / `recoveryCode` yourself if needed  | this file                         |
| Serverless functions (Vercel, Next.js route handlers, AWS Lambda) | none: your database keeps `transferId`, `statusSecret`, `recoveryCode` (encrypted) | references/serverless.md |
| Other runtime (other edge runtimes, React Native) | not a documented host: stop and ask the developer                | -                                 |

- `fileStorage` is imported from `@invisible-labs/sdk/node`, never from `/transfer`.
- The 32-byte `encryptionKey` comes from a secret manager or env var, never from the storage folder
  or the repo. One process per storage folder. After `connect`, assert `client.durableStorage`.

## The three calls

```ts
import { close, connect, createTransfer, depositWindowRemainingMs, waitForTransfer } from "@invisible-labs/sdk/transfer";
import { normalizeError } from "@invisible-labs/sdk";

const LAMPORTS_PER_SOL = 1_000_000_000n;
/** "1.5" -> 1500000000, exact. Null for anything else. */
function solToLamports(text: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(text.trim());
  if (!match) return null;
  return Number(BigInt(match[1]!) * LAMPORTS_PER_SOL + BigInt((match[2] ?? "").padEnd(9, "0")));
}

const client = await connect({ network: "devnet" }); // must match the installed build
try {
  const amountLamports = solToLamports("2");
  if (amountLamports === null) throw new Error("Invalid SOL amount");
  const transfer = await createTransfer(client, {
    amountLamports, // validated by the SDK: 1.5 to 100 SOL
    destination: "<recipient address>",
    payoutWindow: "instant", // "instant" | "1h" | "24h" | "7d"
  });
  const sendBefore = new Date(Date.now() + depositWindowRemainingMs(transfer.depositExpiresAtMs));
  // Show: exact transfer.amountLamports, transfer.depositAddress, sendBefore.
  // Show transfer.recoveryCode once to the user. Never log it.
  const result = await waitForTransfer(client, transfer.transferId, {
    onUpdate: (update) => console.log(update.phase, update.refundable),
  });
  console.log(result.outcome); // "paid" | "refunded" | "expired" | "failed"
} catch (error) {
  console.error(normalizeError(error)); // human-readable, no secrets
} finally {
  await close(client);
}
```

- `createTransfer` may take up to ~30 s (admission retry). In a bot or HTTP handler, do not block
  other users on it.
- Outcome `paid` gives `paidLamports` (what the destination got) and `payouts`. `feeLamports` is the
  protocol fee only, not the total difference: never label it "total fees".
- `waitForTransfer` can reject (3 attestation failures, 5 refused status reads, `close`). The
  transfer continues: call it again later. Network drops are retried by the SDK.

## Gotchas

- Wrong network: `connect` throws `This SDK build targets devnet. Install @invisible-labs/sdk@latest to use mainnet.`
  Install the matching tag; do not catch and continue.
- `AttestationError` `NOISE_BINDING_MISMATCH` usually means the SDK is older than the running
  coordinator release: update the SDK. Never bypass attestation.
- Capacity: `CommandError` `REJECTED_RESOURCE_CAP` (at most 18 transfers awaiting deposit, shared by
  every integrator). Nothing started; retry later with increasing backoff, never a tight loop.
- A deposit made through another program (CPI) is not detected: direct `SystemProgram.transfer` from
  a regular wallet.
- Errors are imported from the root `@invisible-labs/sdk`, not from `/transfer`. Branch on
  `error.code` and `error.coordinatorCode`; render `normalizeError(error)` to users.
- `PolicyValidationError` (bad amount, destination, `userId`) is not a `TypeError`: map it to a 400
  explicitly in an HTTP API.
- No idempotency key: a retried request (Telegram update redelivery, HTTP retry) creates a second
  transfer. Deduplicate in your app.
- Solana Pay QR: `solana:<depositAddress>?amount=<exact SOL, max 9 decimals>`. Never add
  `reference` or `memo`: both put a public marker on the deposit.
- Payout windows are not exported at runtime: declare
  `["instant", "1h", "24h", "7d"] as const satisfies readonly PayoutWindow[]`.

## References (read only when needed)

- `references/api.md`: every export, option, field and outcome of `/transfer` and `/node`.
- `references/node-and-telegram.md`: Express or HTTP backend, grammY bot, fileStorage, resume on
  start, ownership, shutdown.
- `references/web-and-extension.md`: React or plain page, Chrome extension, wallet deposit, QR,
  Recovery Code UI, CSP.
- `references/cloudflare-workers.md`: install and deploy with Wrangler (no WASM workaround), Durable
  Object storage, long-running work. `/transfer` only, no LP.
- `references/serverless.md`: Vercel, Next.js route handlers, AWS Lambda: one session per call,
  `close` in `finally`, status with `AbortSignal.timeout`, refund with the stored code.
- `references/errors-and-recovery.md`: error table, refunds (3 forms), restart without persistence,
  capacity backoff.
- `references/privacy.md`: what is public, what has no direct link, what the TEE covers, Beta limits,
  integration and logging choices that keep transfers private.
- `references/user-copy.md`: ready-to-use end-user text for every step, outcome and error.
- `scripts/check-env.mjs`: environment check. `scripts/review-checklist.mjs`: heuristic scan for
  the rules above (a review aid, not a guarantee).
- Public docs: https://docs.invisible.exchange/docs/sdk/quickstart. Index for agents:
  https://docs.invisible.exchange/llms.txt (full text: `/llms-full.txt`). When in doubt, read the
  current docs: they follow the deployed release, this skill is a snapshot.
