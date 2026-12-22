# Serverless functions

Read when the transfer runs in short-lived functions that share no memory between calls: Vercel
Functions, Next.js route handlers, AWS Lambda.

Status: this pattern was run with every call as a fresh Node.js process against a local
coordinator: paid, refunded, expired, waits stopped by a timeout, a function killed during
`createTransfer`. It was not run on Vercel or Lambda themselves, nor against a production
coordinator. Platform settings named below were not checked on those platforms.

## Rules for every function

- Node.js runtime only (Next.js: `export const runtime = "nodejs"`). The Edge runtime is not tested.
- `connect` inside the handler and `close(client)` in `finally`, before returning. Do not keep a
  client in module scope between calls. In a plain Node process, an unclosed client stayed alive
  more than 90 s on an active transfer, and about 60 s after a finished one.
- No SDK storage: `fileStorage` needs a persistent disk, `clientPersistence` a browser. Your own
  database keeps, per transfer: owner id, `transferId`, `statusSecret` and `recoveryCode` (both
  encrypted with a key from your secret manager), and the outcome once known.
- Each call opens a new attested session: every function pays that setup again.

## Create

```ts
import { close, connect, createTransfer } from "@invisible-labs/sdk/transfer";

/** `userId` comes from your authenticated session; APP_NAMESPACE and userIdSecret from your config. */
export async function createHandler(userId: string, destination: string) {
  const client = await connect({ network: "mainnet", appNamespace: APP_NAMESPACE, userIdSecret });
  try {
    const t = await createTransfer(client, { destination, userId }); // no amount: the user's transfer sets it
    await db.insert({ ownerId: userId, transferId: t.transferId,
      statusSecret: encrypt(t.statusSecret), recoveryCode: encrypt(t.recoveryCode) });
    return { transferId: t.transferId, depositAddress: t.depositAddress,
      minDepositLamports: t.minDepositLamports, maxDepositLamports: t.maxDepositLamports,
      depositExpiresAtMs: t.depositExpiresAtMs,
      recoveryCode: t.recoveryCode }; // shown once to the user (Rule 6); never log this response
  } finally {
    await close(client);
  }
}
```

- `userId` is your authenticated user id, required by your API (`identity.md`); `userIdSecret` is
  checked at cold start (at least 32 bytes).
- `createTransfer` can take tens of seconds when the service is busy (about 20 s of admission retries,
  then key setup). Give the function, and any gateway
  in front of it, a longer limit (Vercel `maxDuration`, Lambda timeout).
- Store the row before returning. If the platform kills the function before that, the transfer is
  abandoned: no row, no deposit address shown, nothing to fund. It still holds one of the 18 shared
  admission slots, at most about 15 minutes after it was created.
- Invoke create synchronously, never as a retried background job, and deduplicate per user or order
  before `createTransfer`: a platform retry creates a second transfer. On `REJECTED_RESOURCE_CAP`,
  use the capacity backoff of [errors-and-recovery.md](errors-and-recovery.md); same for
  `RETRYABLE_BUSY` with `ERR_PRESEAL_ADMISSION_BUSY` (busy or paused, `browser-lifecycle.md`).

## Status (page polling or cron)

```ts
import { close, connect, waitForTransfer, type TransferUpdate } from "@invisible-labs/sdk/transfer";

const STATUS_WAIT_MS = 10_000; // well below the function's limit

export async function statusHandler(userId: string, transferId: string) {
  const row = await db.get(transferId);
  if (!row || row.ownerId !== userId) return notFound();
  if (row.outcome) return { outcome: row.outcome };
  const client = await connect({ network: "mainnet" });
  const seen: { last?: TransferUpdate } = {};
  try {
    const result = await waitForTransfer(client, transferId, {
      statusSecret: decrypt(row.statusSecret),
      onUpdate: (update) => { seen.last = update; },
      signal: AbortSignal.timeout(STATUS_WAIT_MS),
    });
    // Keep the amounts: a deposit-into-app flow credits receivedLamports or paidLamports.
    await db.update(transferId, result.outcome === "paid"
      ? { outcome: result.outcome, receivedLamports: result.receivedLamports, paidLamports: result.paidLamports }
      : result.outcome === "refunded"
        ? { outcome: result.outcome, refundedLamports: result.refundedLamports }
        : { outcome: result.outcome });
    return { outcome: result.outcome };
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "TimeoutError") throw error;
    return { phase: seen.last?.phase ?? null, refundable: seen.last?.refundable ?? false };
  } finally {
    await close(client);
  }
}
```

- The abort rejects with the signal's reason (`TimeoutError` for `AbortSignal.timeout`) and never
  changes the transfer: the next call sees it further along.
- Stop polling once the outcome is stored. A cron over rows without an outcome covers transfers
  nobody is watching.

## Refund

```ts
import { close, connect, refundTransfer } from "@invisible-labs/sdk/transfer";

export async function refundHandler(userId: string, transferId: string) {
  const row = await db.get(transferId);
  if (!row || row.ownerId !== userId) return notFound();
  const client = await connect({ network: "mainnet" });
  try {
    return await refundTransfer(client, transferId, { recoveryCode: decrypt(row.recoveryCode) });
  } finally {
    await close(client);
  }
}
```

- A fresh client has no record, so this is a refund by code: the result has `tracked: false`. The
  status function, with the `statusSecret`, still reports `refunded`.
- Offer Refund while the last status had `refundable: true`. In the local test (`24h` window), a
  funded transfer was locked for payout about 5 s after its deposit, so a poll every few seconds can
  miss that window; Mainnet timing was not measured.
- Errors, as in [errors-and-recovery.md](errors-and-recovery.md): `CommandError` `REJECTED_STATE`
  with `coordinatorCode` means not refundable now (not funded yet, payout locked, or finished):
  show "This transfer cannot be refunded now." ([user-copy.md](user-copy.md)). Just after a deposit
  is credited, retry once after a short delay. `TransportError`, or `REJECTED_STALE_JOB` without
  `coordinatorCode`: the refund may have been accepted, keep polling the status.
