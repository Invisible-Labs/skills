# Integrate end to end: from `npm install` to the first transfer

Read when you build a new integration or review one as a whole. It orders the work and links the
detailed references. Product background: `product-overview.md`.

## Step 0: decide four things (ask the developer if not stated)

| Question | Options | Where it matters |
| --- | --- | --- |
| Host | Node server or bot, browser page, Cloudflare Worker, serverless functions | Decision tree in `SKILL.md` |
| Users | Single user (script, own tool) or multi user (accounts, chats, API clients) | Ownership checks |
| `userId` source | Account id, Telegram user id, browser random ID | `identity.md` |
| Which action | Withdraw, deposit into the app, fund a fresh wallet, pay someone, more than 100 SOL | `recipes.md` |

## Step 1: install and check (L0, no network)

```sh
npm install --save-exact @invisible-labs/sdk@0.3.0   # the version in facts.json
npm ls @invisible-labs/sdk
node -v
```

- Commit the lockfile, install with `npm ci` in CI and production.
- Pin Node to the SDK `engines` range (`.nvmrc`, Docker image, CI).
- Run the environment check of `environment-check.md`: no `FAIL`; fix or explain every `WARN`.
  Details: `releases-and-testing.md`.

## Step 2: prove the connection from the real host (L2, no SOL, no slot)

Run once from the machine, Worker or browser page that will run transfers:

```ts
import { attestation, closeSession, createSession } from "@invisible-labs/sdk";
import { INVISIBLE_COORDINATOR_URL } from "@invisible-labs/sdk/presets";

const session = await createSession({ coordinatorUrl: INVISIBLE_COORDINATOR_URL });
try {
  console.log("attested:", attestation.current(session) !== null);
} finally {
  closeSession(session);
}
```

`attested: true` proves outbound WebSocket and attestation from that host. In a browser, also
import `@invisible-labs/sdk/transfer` on the page: that proves your CSP lets its validator load (the
WebAssembly is proven only by L3). An
`AttestationError` here means an SDK release older than the running coordinator, or a network that
blocks the coordinator: fix it before writing more code.

## Step 3: the screens every integration needs

Every host, including a bot, shows the same steps. Text for each: `user-copy.md`.

1. **Form.** Destination (with "use a fresh address" hint), payout window. No amount: the user's
   transfer sets it. Validate before calling the SDK. An amount field exists only when your app
   builds the wallet payment (1.5 to 100 SOL, parsed as text with BigInt, never sent to
   `createTransfer`: `deposit.md`).
2. **Confirm.** Shortened destination, delivery window. Create the transfer only after this
   and only when the payer is ready (a wallet connected in a browser): each transfer holds a shared
   slot.
3. **Deposit request.** Deposit address (copy button), QR code of the address only, the range
   ("Send between 1.5 and 100 SOL", from `minDepositLamports` / `maxDepositLamports`), "send before
   HH:MM", the one-transfer rule, "send from a wallet you own". Pay button in a browser (`deposit.md`).
4. **Recovery Code.** Shown once, its own panel or message, Copy and Download, what it does.
5. **Status.** Phase mapped to text, amount received (`receivedLamports`, 0 until credited), amount
   paid so far, expected time, refund button while
   `refundable` (`status-and-recovery.md`).
6. **Outcome.** `paid` with `receivedLamports` and `paidLamports`, `refunded`, `expired` "nothing was sent", `failed` with
   the transfer id and your support contact.
7. **Recovery Code form.** Reachable without any stored data: refunds with the code alone.
8. **Unavailable states.** Service busy or full, transfers paused, service could not be verified.
   Never a raw error.

## Step 4: wire the calls for your host

### Node backend (HTTP API, worker, bot)

One client for the process, created at startup, durable storage, secrets checked before serving.

```ts
import { randomUUID } from "node:crypto";
import { PolicyValidationError, StorageError, isInvisibleError } from "@invisible-labs/sdk";
import { fileStorage } from "@invisible-labs/sdk/node";
import {
  close,
  connect,
  createTransfer,
  listTransfers,
  refundTransfer,
  waitForTransfer,
  type PayoutWindow,
  type TransferClient,
  type TransferResult,
} from "@invisible-labs/sdk/transfer";

const APP_NAMESPACE = "your-app.example"; // never change it
const STORAGE_KEY_BYTES = 32;
const MIN_USER_ID_SECRET_BYTES = 32;
const DATA_DIR = process.env.DATA_DIR ?? "./data/transfers";

function requiredSecret(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set`);
  return value;
}

const storageKey = Buffer.from(requiredSecret("STORAGE_KEY"), "base64");
if (storageKey.length !== STORAGE_KEY_BYTES) throw new Error("STORAGE_KEY must be 32 bytes in base64");
const userIdSecret = requiredSecret("USER_ID_SECRET");
if (Buffer.byteLength(userIdSecret, "utf8") < MIN_USER_ID_SECRET_BYTES || userIdSecret.trim() !== userIdSecret) {
  throw new Error("USER_ID_SECRET must be at least 32 bytes, without leading or trailing whitespace");
}

const client: TransferClient = await connect({
  network: "mainnet",
  storage: fileStorage(DATA_DIR, { encryptionKey: storageKey }),
  appNamespace: APP_NAMESPACE,
  userIdSecret,
});
if (!client.durableStorage) throw new Error("Transfer records would be lost on restart");

/** Called by your authenticated route. `accountId` comes from your session, never from the body. */
export async function startTransfer(
  accountId: string,
  destination: string,
  payoutWindow: PayoutWindow,
) {
  const transfer = await createTransfer(client, {
    destination, // no amount: the user's transfer sets it
    payoutWindow,
    userId: accountId, // same-user exclusion, see identity.md
    metadata: { ownerId: accountId, requestId: randomUUID() }, // stays local
  });
  void watch(transfer.transferId);
  // What the client needs. Never return statusSecret; recoveryCode is shown once, never logged.
  return {
    transferId: transfer.transferId,
    depositAddress: transfer.depositAddress,
    minDepositLamports: transfer.minDepositLamports,
    maxDepositLamports: transfer.maxDepositLamports,
    depositExpiresAtMs: transfer.depositExpiresAtMs,
    recoveryCode: transfer.recoveryCode,
  };
}

/** Ownership check before any status or refund. Answer "not found" for another owner. */
export async function findOwned(accountId: string, transferId: string) {
  const records = await listTransfers(client);
  return records.find((r) => r.transfer.transferId === transferId && r.transfer.metadata.ownerId === accountId) ?? null;
}

export async function refundOwned(accountId: string, transferId: string) {
  const record = await findOwned(accountId, transferId);
  if (record === null) return null;
  return refundTransfer(client, transferId);
}

const RETRY_WATCH_MS = 30_000;
let shuttingDown = false;

async function watch(transferId: string): Promise<void> {
  while (!shuttingDown) {
    try {
      const result: TransferResult = await waitForTransfer(client, transferId);
      await onOutcome(result); // your code: credit, notify, store. Must be idempotent: it can run again
      return;
    } catch (error) {
      if (shuttingDown) return;
      console.error("watch", isInvisibleError(error) ? error.code : "unexpected error");
      // Permanent: unknown record or bad secret. Alert the operator instead of looping.
      if (error instanceof StorageError || error instanceof PolicyValidationError) return;
      // Otherwise the transfer continues on the coordinator: wait and watch again.
      await new Promise((resolve) => setTimeout(resolve, RETRY_WATCH_MS));
    }
  }
}

// On startup: resume every transfer that has no outcome yet.
for (const record of await listTransfers(client, { active: true })) void watch(record.transfer.transferId);

process.once("SIGTERM", () => {
  shuttingDown = true; // stops the watchers: close() rejects their waits
  void close(client);
});
```

`onOutcome` is your code. HTTP routes (create, status from the `last` and `result` of
`listTransfers`, refund, Recovery Code form) wrap these functions; the
[`backend/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/backend) example shows
routes. Details: `node-and-telegram.md` (HTTP status mapping, Telegram), `status-and-recovery.md`
(what to show).

### Browser page

- One client per page, created outside render, with `clientPersistence: true` and `appNamespace`.
- `userId` = an unguessable ID issued by your backend, or the browser random ID (`identity.md`).
  If your server creates transfers too, create them all on the server.
- Paying from the user's wallet, double-payment guard: `deposit.md`. Wallet code (Wallet Standard,
  QR): the [`web-app/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/web-app)
  example, plus the checks of `deposit.md`.
- Loading, reconnect, pause, CSP: `browser-lifecycle.md`. Page structure: `web-and-extension.md`.
- Chrome extensions (Manifest V3) are not supported as of 0.3.0: run transfers in a backend.

### Telegram bot

Node backend pattern plus: `userId = String(ctx.from.id)`; refuse when `ctx.from` is missing, is a
bot, or `ctx.senderChat` is set (a fake sender, `identity.md`); never
block the update handler on `createTransfer`; Recovery Code in its own message. `node-and-telegram.md`.

### Cloudflare Worker

`/transfer` only, a Durable Object `StorageAdapter`, long work in the Durable Object, never in a
stateless `fetch`. `cloudflare-workers.md`.

### Serverless functions (Vercel, Next.js route handlers, AWS Lambda)

`connect` and `close` in every call, your database keeps `transferId`, encrypted `statusSecret` and
`recoveryCode`. `serverless.md`.

## Step 5: errors and copy

Map every error to a sentence before shipping: `errors-and-recovery.md` (what each error means) and
`user-copy.md` (what the user reads). Never render `normalizeError(error)` or a raw error.

## Step 6: test without funds, then decide on a funded smoke

1. L0 static and L1 offline (fake at your boundary) in CI.
2. L2 from the real host (Step 2 above), with the production CSP in a browser.
3. L3 once, by hand, with the developer's go: one unfunded `createTransfer`, never paid, ends
   `expired`. Holds a shared slot up to about 15 minutes: never in CI or a loop.
4. L4 funded smoke only with the developer's explicit OK, at least 1.5 SOL, from fresh wallets.

Levels, fake interface, costs: `releases-and-testing.md`. Commands, checklist and report:
`agent-workflow.md`.

## Step 7: keep it running

- SDK 0.3.0 accepts one coordinator release: after each coordinator release, bump the exact
  version, rerun L0 to L2, redeploy. Follow the
  [SDK changelog](https://docs.invisible.exchange/docs/sdk/changelog). From SDK 0.4.0, listed
  coordinator releases keep working with no update as long as `strictReleasePin` stays `false`
  (`releases-and-testing.md`). Until updated, `AttestationError` means "temporarily unavailable".
- Alert on repeated `AttestationError`, `StorageError` and transfers stuck in `failed`.
- Keep `appNamespace`, the `userId` source and `userIdSecret` unchanged forever.
- Delete terminal records you no longer need with `removeTransfer` (never a `failed` one).
