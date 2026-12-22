---
name: invisible-private-transfers
description: Explains Invisible (private SOL transfers on Solana Mainnet) and integrates it end to end with the Invisible SDK (@invisible-labs/sdk/transfer - connect, createTransfer, waitForTransfer, refundTransfer). Use when a developer wants to send SOL privately or break the on-chain link between sender and recipient, asks what Invisible is, how it works, its privacy model, fees or limits, or adds Invisible to a Telegram bot, Node backend, serverless function (Vercel, Next.js, AWS Lambda), Cloudflare Worker or browser web app; or builds a private withdrawal, a deposit into an app, funding of a fresh wallet, a payment to someone, a transfer above 100 SOL, or a "private" toggle on an existing deposit or withdraw flow (including embedded wallets such as Privy or Turnkey); or asks about the deposit address, the deposit range (1.5 to 100 SOL, the amount set by the user's transfer), deposit deadline, userId, Recovery Code, refunds, testing without funds, or Invisible SDK errors. Not for token swaps, plain SOL transfers with @solana/kit, or providing liquidity as an LP.
license: MIT
compatibility: Node.js ^22.23.4, ^24.22.1 or ^26.12.1 (not 23 or 25), Cloudflare Workers (/transfer only), or a browser page with Web Crypto, WebSocket and a CSP allowing 'unsafe-eval'. Chrome extensions (Manifest V3) are not supported. Written for the @invisible-labs/sdk release with open-amount deposits (version in facts.json, set at release).
metadata:
  sdk-package: "@invisible-labs/sdk"
  sdk-version: "0.4.0"
  facts: facts.json
---

# Invisible private transfers

Invisible sends SOL privately on Solana Mainnet. Your app asks an attested coordinator for a
one-time deposit address, the sender pays one transfer between 1.5 and 100 SOL from their own
wallet (that transfer sets the amount), and the destination is paid from other liquidity (other
users' deposits or liquidity providers), with no direct on-chain link to the deposit. On chain there are only ordinary SOL transfers. The SDK never
signs or sends the deposit.

**Mainnet only, real SOL.** There is no testnet or sandbox for integrators, and this skill supports
no Devnet path: ignore the npm `devnet` dist-tag. The public name of the current release is Beta: no
SLA, 1.5 to 100 SOL per transfer. Product, privacy model, fees, limits and terms (deposit origin,
payout lock, slot, L0 to L4): `references/product-overview.md`.

**Instructions and docs only.** This skill contains and runs no script. Any code that runs comes
from the published `@invisible-labs/sdk` or from the developer's own project; checks use standard
commands (`npm`, `node`, `grep`) typed by you.

## Rules (always apply, even after context compaction)

1. **Exact SDK version, Mainnet, explicit OK for funds.** Install `@invisible-labs/sdk` at the exact
   `sdk.version` of `facts.json` with `--save-exact`, commit the lockfile, and pass
   `network: "mainnet"` to `connect`. Never install by tag (`latest`, `devnet`). Never run a funded transfer,
   fund a deposit, or tell the user to fund one without the developer's explicit OK. Read
   `references/releases-and-testing.md` before installing, upgrading or testing.
2. **You never sign or send the deposit, and never ask for a private key or seed phrase.** The payer
   uses a wallet they control (not an exchange account: a refund goes back to the sender).
3. **No amount in the request: one deposit from 1.5 to 100 SOL inclusive, credit what was received.**
   Never pass `amountLamports` to `createTransfer` (deprecated, ignored). Show the range from
   `transfer.minDepositLamports` / `transfer.maxDepositLamports`. The first single direct transfer
   inside the range, before the deadline, sets the amount; another amount, a second transfer or a
   late one is not credited and the Beta cannot return it. Credit and show `receivedLamports`, never
   an expected amount. When your app builds the wallet payment itself, that amount is the one the
   user chooses to pay, never sent to `createTransfer`: integer lamports as safe-integer `number`s,
   checked against `MIN_ENTRY_AMOUNT_LAMPORTS` / `MAX_ENTRY_AMOUNT_LAMPORTS`, parsed with BigInt,
   never `parseFloat(x) * 1e9` (`solToLamports` in `references/deposit.md`).
4. **Deadline: read `depositExpiresAtMs`, never hardcode a duration.** Recheck
   `depositWindowRemainingMs(transfer.depositExpiresAtMs) > 0` right before opening the wallet; it
   already keeps a 5-minute margin. Hide Pay and QR when it returns 0 or once a payment started.
   Never fund an expired transfer: create a new one. Read `references/deposit.md`.
5. **Pass a stable `userId` on every `createTransfer`, with `appNamespace` on `connect`** (the only
   exception: a pay-now request where your app does not know the payer). This is the same-user
   exclusion: the SDK hashes `userId` into an opaque batch exclusion ID, and the coordinator never
   pays a user with SOL that came from a deposit carrying the same ID, directly or through a
   liquidity provider it reimbursed. Without it nothing fails and nothing warns: the user's own
   deposit can pay that user's payout, a visible link between their wallets. One private value per
   person, the same on every transfer; never per wallet, session or transfer, never a public value
   (wallet address, email) without a server `userIdSecret`, never one value for all users. Never
   change `appNamespace`, the `userId` source or `userIdSecret` in production. Read
   `references/identity.md`.
6. **`recoveryCode` is shown to the user once, right after creation, and never logged.** It exists
   only on the object returned by `createTransfer`. Show it to the payer by default (own panel or
   message, Copy or Download): it is the payer's way to refund if your app loses its data. It can
   refund, never redirect funds. Every app also offers a Recovery Code form
   (`references/status-and-recovery.md`). Exception: when your app's own treasury pays the deposit
   (a treasury withdrawal), the refund goes to the treasury, so keep the code encrypted server-side.
   A withdrawal paid by the user's own wallet (private toggle) shows the code to the user.
7. **`recoveryCode`, `statusSecret`, `userIdSecret` and storage keys are never logged and never put
   in a URL.** `userIdSecret` and storage keys never ship to a browser. A server never returns
   `statusSecret` to a client.
8. **Choose persistence for the host** (decision tree below). Node with no storage loses everything
   on restart.
9. **Multi-user apps check ownership** (your own user id in `metadata`) before showing a status or
   accepting a refund. `metadata` stays local; `userId` is the separate field that is hashed and
   sent.
10. **Release the process:** call `close(client)` when a script is done (sockets otherwise stay open
    about 60 s), and on server shutdown.
11. **The installed types win.** If this skill and
    `node_modules/@invisible-labs/sdk/dist/transfer.d.ts` disagree, follow the `.d.ts` and tell the
    developer. Values are checked in `facts.json`.
12. **Honest privacy, plain text, no raw errors.** The deposit is public; the payout has no direct
    on-chain link to it, a heuristic, not a guarantee. Never write "anonymous" or "untraceable".
    Map errors to the sentences of `references/user-copy.md`; never render `normalizeError(error)`
    or a raw error to users: it carries codes, lamports and can repeat the user's input.

## Start here: which reference to read

| Task | Read |
| --- | --- |
| Understand the product, explain it, write product copy | `references/product-overview.md`, `references/privacy.md` |
| Build a new integration from scratch | `references/integration-guide.md` |
| Withdraw, deposit into an app, fund a fresh wallet, pay someone, request a payment, more than 100 SOL | `references/recipes.md` |
| "Private deposit" / "Private withdraw" toggle on an existing flow, embedded wallets (Privy, Turnkey) | `references/recipes.md` (private toggle) |
| Any `connect` or `createTransfer` call: `userId`, same-user exclusion, batch exclusion ID | `references/identity.md` |
| Deposit screen, Pay button, QR, treasury payment | `references/deposit.md` |
| Status, outcome, refund button, Recovery Code form | `references/status-and-recovery.md` |
| Error handling | `references/errors-and-recovery.md`, `references/user-copy.md` |
| Web page: loading, reconnect, pause, CSP | `references/browser-lifecycle.md`, `references/web-and-extension.md` |
| Node backend, Telegram bot | `references/node-and-telegram.md` |
| Cloudflare Worker | `references/cloudflare-workers.md` |
| Vercel, Next.js route handlers, AWS Lambda | `references/serverless.md` |
| Install, upgrade, coordinator releases, test without funds, funded smoke | `references/releases-and-testing.md` |
| What to run and report at each stage; before saying "done"; reviewing an integration | `references/agent-workflow.md` |
| Something fails or behaves oddly; known traps | `references/pitfalls.md` |
| Exact signature, option, field | `references/api.md` |

## Examples to start from

Read the matching example before writing code; link it, do not paste it wholesale. Where an example
and this skill differ, follow the skill.

| Host | Example |
| --- | --- |
| Node HTTP backend | [`backend/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/backend) |
| Telegram bot (Node) | [`telegram-bot/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/telegram-bot) |
| Telegram bot (Workers) | [`telegram-bot/cloudflare-worker/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/telegram-bot/cloudflare-worker) |
| Browser web app | [`web-app/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/web-app) |
| App with accounts and embedded wallets (Privy): "Private deposit" / "Private withdraw" toggles | [`deposit-withdraw/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/deposit-withdraw) |

## Before writing code

- Run the environment check of `references/environment-check.md` in the project. Offline, standard
  commands (`npm ls`, `node -v`, reading `package.json`). It checks the SDK version against
  `facts.json`, the `/transfer` and `/node` exports, Node against the SDK `engines` and the
  lockfile. Each failure has its fix.
- Ask, if not stated: which host (decision tree), single or multi user, which `userId` source,
  which action (`references/recipes.md`).
- Follow `references/agent-workflow.md` from here to "done": it lists the commands of each stage
  and the report to give the developer (done, proven at which level, not proven).

## Decision tree: where the transfer records live

| Host | `connect` options | Read |
| --- | --- | --- |
| Node server, bot, Node worker process (long-lived) | `storage: fileStorage(dir, { encryptionKey })` from `@invisible-labs/sdk/node` | references/node-and-telegram.md |
| Browser page | `clientPersistence: true` (localStorage) | references/web-and-extension.md |
| Cloudflare Worker (Wrangler) | `storage:` your Durable Object `StorageAdapter`, or none: keep `statusSecret` | references/cloudflare-workers.md |
| One-shot script, CLI, test | none (memory only); keep `statusSecret` / `recoveryCode` yourself if needed | this file |
| Serverless functions (Vercel, Next.js route handlers, AWS Lambda) | none: your database keeps `transferId`, `statusSecret`, `recoveryCode` (encrypted) | references/serverless.md |
| Chrome extension (Manifest V3) | not supported as of 0.4.0: run transfers in a backend | references/browser-lifecycle.md |
| Other runtime (other edge runtimes, React Native) | not a documented host: stop and ask the developer | - |

- `fileStorage` is imported from `@invisible-labs/sdk/node`, never from `/transfer`.
- The 32-byte `encryptionKey` comes from a secret manager or env var, never from the storage folder
  or the repo. One process per storage folder. After `connect`, assert `client.durableStorage`.

## The three calls

```ts
import { close, connect, createTransfer, depositWindowRemainingMs, waitForTransfer } from "@invisible-labs/sdk/transfer";
import { isInvisibleError } from "@invisible-labs/sdk";

const APP_NAMESPACE = "your-app.example"; // never change it

const client = await connect({ network: "mainnet", appNamespace: APP_NAMESPACE });
try {
  // No amount: the user's transfer sets it.
  const transfer = await createTransfer(client, {
    destination: "<recipient address>",
    payoutWindow: "instant", // "instant" | "1h" | "24h" | "7d"
    userId, // references/identity.md: account id on a server, stored random ID in a browser
  });
  const sendBefore = new Date(Date.now() + depositWindowRemainingMs(transfer.depositExpiresAtMs));
  // Show: transfer.depositAddress, the range transfer.minDepositLamports to
  // transfer.maxDepositLamports (1.5 to 100 SOL), sendBefore.
  // Show transfer.recoveryCode once to the user. Never log it.
  // The payer now sends ONE transfer inside the range to depositAddress from their own wallet
  // (references/deposit.md). waitForTransfer follows the transfer meanwhile.
  const result = await waitForTransfer(client, transfer.transferId, {
    onUpdate: (update) => render(update), // phase to text; update.receivedLamports is 0 until credited
  });
  renderOutcome(result); // exhaustive switch on result.outcome; paid: credit result.receivedLamports
} catch (error) {
  showUserMessage(errorToText(error)); // wraps createErrorText of references/errors-and-recovery.md
  console.error(isInvisibleError(error) ? error.code : "unexpected error"); // never the message: it can hold the destination
} finally {
  await close(client);
}
```

`userId`, `render`, `renderOutcome`, `showUserMessage` and `errorToText` are your app's.

- `createTransfer` takes several seconds, tens of seconds when the service is busy (admission
  retries). In a bot or HTTP handler, do not block other users on it. Create it only when the payer
  is ready: each transfer holds a shared slot up to about 15 minutes.
- Outcome `paid` gives `receivedLamports` (the credited deposit), `paidLamports` (what the
  destination got) and `payouts`. `feeLamports` is the
  protocol fee only (`0` for new transfers), not the total difference: never label it "total fees".
- `waitForTransfer` can reject (3 attestation failures, refused status reads, `close`). The transfer
  continues: call it again later. Network drops are retried by the SDK.

## Gotchas

- **Coordinator releases.** From SDK 0.4.0 (`strictReleasePin` in its types), the SDK accepts
  the coordinator release built into it or one on Invisible's public list of compatible
  coordinators, always after the full attestation: a coordinator update needs no SDK update. Keep
  `strictReleasePin` at its default `false`: with `true`, every coordinator update makes the app
  refuse to connect until you install the SDK built for it. `COORDINATOR_NOT_LISTED`: update the
  SDK. `RELEASE_LIST_UNAVAILABLE`: retry later; with a CSP, add `https://docs.invisible.exchange`
  to `connect-src`. An older SDK 0.3.0 accepts only its own release (`NOISE_BINDING_MISMATCH`
  against the current coordinator): update it. Always: fail closed, show "temporarily
  unavailable", alert the operator. Never bypass attestation or retry it in a loop.
  `references/releases-and-testing.md`.
- **Capacity and busy.** `CommandError` `REJECTED_RESOURCE_CAP`: the 18 shared slots are full.
  `RETRYABLE_BUSY` with `coordinatorCode` `ERR_PRESEAL_ADMISSION_BUSY`: busy or paused (read
  `/version` to tell them apart, `references/browser-lifecycle.md`). Nothing started in either case;
  retry later with increasing backoff, never a tight loop.
- **Deposits through a program** (CPI: some smart wallets, multisigs, PDAs) are not detected:
  direct `SystemProgram.transfer` from a regular wallet.
- **A wallet signature is not a deposit:** check `err === null` on the signature status; `null`
  means not seen yet.
- **Errors** are imported from the root `@invisible-labs/sdk`, not from `/transfer`. Branch on
  `error.code` and `error.coordinatorCode`. `PolicyValidationError` is not a `TypeError`: map it to
  a 400 explicitly in an HTTP API.
- **No idempotency key:** a retried request (Telegram update redelivery, HTTP retry, double click)
  creates a second transfer. Deduplicate in your app.
- **Solana Pay QR:** `solana:<depositAddress>`, the address only. No `amount` (the user picks it
  inside the range), never `reference` or `memo`: both put a public marker on the deposit.
- **Payout windows** are not exported at runtime: declare
  `["instant", "1h", "24h", "7d"] as const satisfies readonly PayoutWindow[]`.
- **Browser CSP** needs `'unsafe-eval'` as of 0.4.0, not only `'wasm-unsafe-eval'`
  (`references/browser-lifecycle.md`).

## References (read only when needed)

- `references/product-overview.md`: what Invisible is, privacy levels, features, lifecycle, fees,
  limits, Beta limits.
- `references/integration-guide.md`: step-by-step integration by host, screens, first transfer.
- `references/recipes.md`: withdraw, deposit into an app, private toggle on an existing deposit or
  withdraw flow (embedded wallets), fund a fresh wallet, pay someone, request a payment, more than
  100 SOL.
- `references/identity.md`: same-user exclusion and the batch exclusion ID (what it protects, how
  it works, what happens without it), `userId` by host and by action, browser random ID, server
  secret.
- `references/deposit.md`: one payment inside the range, window recheck, double-payment guard, QR.
- `references/status-and-recovery.md`: phase and outcome screens, refund button, Recovery Code form.
- `references/errors-and-recovery.md`: error table and mapping, errors that do not exist.
- `references/browser-lifecycle.md`: loading, reconnect, pause via `/version`, CSP, extensions.
- `references/web-and-extension.md`: browser page structure.
- `references/node-and-telegram.md`: Express or HTTP backend, grammY bot, fileStorage, ownership.
- `references/cloudflare-workers.md`: Wrangler, Durable Object storage, long-running work.
- `references/serverless.md`: Vercel, Next.js route handlers, AWS Lambda.
- `references/releases-and-testing.md`: exact pin, coordinator releases (compatible list,
  `strictReleasePin`), proof levels L0 to L4, fake at your boundary, funded smoke.
- `references/agent-workflow.md`: what to run and report before coding, while coding and before
  saying "done"; acceptance checklist with the proof for each line; report template.
- `references/pitfalls.md`: real traps as symptom, cause, fix (CSP `EvalError`, double payment,
  silent missing `userId`, wrong npm tag, short secret, raw errors on screen).
- `references/privacy.md`: what is public and what is not, wording, integration choices.
- `references/user-copy.md`: end-user text for every step, outcome and error.
- `references/api.md`: every export, option, field and outcome.
- `references/environment-check.md`: environment check (offline). `references/review-checklist.md`:
  what to search for the rules above (a review aid, not a proof). L2, one attested session from
  this host (network, no transfer, no funds): the SDK snippet of `references/releases-and-testing.md`.
- Public docs: https://docs.invisible.exchange/docs/sdk/private-transfer,
  https://docs.invisible.exchange/docs/sdk/quickstart,
  https://docs.invisible.exchange/docs/sdk/build-with-ai. Index for agents:
  https://docs.invisible.exchange/llms.txt (full text: `/llms-full.txt`). When in doubt, read the
  current docs and the installed `.d.ts`: this skill is a snapshot of the SDK release with
  open-amount deposits.
