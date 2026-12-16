# Node server, backend and Telegram bot

Read when the transfer runs in a long-lived Node process: HTTP API, Express, worker, grammY bot.

Complete examples (read them, do not copy them wholesale): [`backend/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/backend) (HTTP API,
ownership per API key, webhook) and [`telegram-bot/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/telegram-bot) (grammY, Recovery Code
message, resume on start).

## Setup

```ts
import { connect } from "@invisible-labs/sdk/transfer";
import { fileStorage } from "@invisible-labs/sdk/node";

const STORAGE_KEY_BYTES = 32;
const storageKey = Buffer.from(process.env.STORAGE_KEY ?? "", "base64"); // openssl rand -base64 32
if (storageKey.length !== STORAGE_KEY_BYTES) throw new Error("STORAGE_KEY must be 32 bytes in base64");

const MIN_USER_ID_SECRET_BYTES = 32;
const userIdSecret = process.env.USER_ID_SECRET ?? ""; // its own secret, not derived from STORAGE_KEY
if (Buffer.byteLength(userIdSecret, "utf8") < MIN_USER_ID_SECRET_BYTES || userIdSecret.trim() !== userIdSecret) {
  throw new Error("USER_ID_SECRET must be at least 32 bytes, without leading or trailing whitespace");
}

const client = await connect({
  network: "mainnet",
  storage: fileStorage(process.env.DATA_DIR ?? "./data/transfers", { encryptionKey: storageKey }),
  appNamespace: "your-app.example", // never change it
  userIdSecret, // server only, never rotated
});
if (!client.durableStorage) throw new Error("Transfer records would be lost on restart");
```

- `fileStorage` encrypts each record (AES-256-GCM), names files with HMAC values, writes atomically
  with `0600` files. A wrong key throws `StorageError` `STORAGE_DECRYPT_FAILED`; files without the
  key-check file throw `STORAGE_KEY_MISSING`; a full disk throws `STORAGE_QUOTA_EXCEEDED`.
- Losing the key loses every Recovery Code and status secret still stored. Keep the key in a
  secret manager, outside the storage folder and the repo. Use one process per folder, on a local
  disk (Docker: a volume).
- A demo mode that generates the key into the data folder is fine for a local test only: say so
  in a startup warning, and refuse to start without real secrets otherwise.
- Never pass `userIdSecret: process.env.X` when `X` may be unset: `connect` throws `TypeError`. A
  short secret is only caught at the first `createTransfer` with a `userId`: check it at startup.

## Resume on start

```ts
import { listTransfers } from "@invisible-labs/sdk/transfer";

for (const { transfer } of await listTransfers(client, { active: true })) {
  void watch(transfer.transferId, transfer.metadata.ownerId);
}
```

`watch` (yours) loops: `waitForTransfer` can reject (attestation failures, refused status reads)
while the transfer continues. Log `error.code`, wait (for example 30 s), call it again. Stop on
shutdown (`close` rejects every wait) and on permanent errors (`StorageError`,
`PolicyValidationError`). Never throw out of a background watcher. Full version, with shutdown:
`integration-guide.md`.

## Ownership (multi-user)

- Store your user or API-key id in `metadata` (`{ ownerId }`), it never leaves the process.
- Before a status read or refund, load the record with `listTransfers` and check
  `record.transfer.metadata.ownerId`. There is no `getTransfer`; filtering the list is O(n).
- Answer "not found" for another owner's transfer, never "forbidden" (no existence oracle).
- Return `recoveryCode` once, in the creation response, so the user can keep it; never in list or
  status routes.
- Same-user exclusion: pass `userId` = your stable user id on every `createTransfer`, with
  `appNamespace` and a server `userIdSecret`. Make it required in your API. See `identity.md`.

## HTTP API mapping

| Thrown                                         | HTTP |
| ---------------------------------------------- | ---- |
| `PolicyValidationError`, `TypeError` from input | 400  |
| `CommandError` `REJECTED_RESOURCE_CAP`          | 503 with `Retry-After` |
| `CommandError` `RETRYABLE_BUSY`                 | 503 with `Retry-After` |
| `CommandError` `REJECTED_STATE` on refund       | 409  |
| `AttestationError`, `TransportError`            | 503  |
| `StorageError`                                  | 500, alert the operator |

`createTransfer` takes no amount. When your server builds the wallet payment itself (an embedded
wallet), validate that amount yourself (BigInt parsing, `MIN_ENTRY_AMOUNT_LAMPORTS` /
`MAX_ENTRY_AMOUNT_LAMPORTS`) and answer in SOL; never pass it to `createTransfer`.

## Telegram bot (grammY)

- `userId = String(ctx.from.id)`, only for a real sender. Refuse the transfer when
  `!ctx.from || ctx.from.is_bot || ctx.senderChat`: a channel post has no `from`, and a message sent
  on behalf of a chat (anonymous group admin, linked channel) carries a fake sender user in `from`,
  shared by every such sender, with the real sender in `sender_chat` (`identity.md`). Never fall
  back to the chat id, which is shared in groups.
- grammY handles updates in sequence: do not `await createTransfer` inside the handler (tens of
  seconds when busy). Start it in a detached async task, reply when it resolves.
- Telegram delivers updates at least once: a redelivered `/send` creates a second transfer. Keep
  the handler fast so the update is acknowledged; deduplicate by `update_id` if it matters.
- Put the chat id in `metadata` and filter `listTransfers` by it for `/status` and `/refund`.
- Message 1: `depositAddress`, the range ("Send between 1.5 and 100 SOL", from
  `minDepositLamports` / `maxDepositLamports`, no float), deadline, the one-transfer rule, "send
  from a wallet you control". `/send` asks no amount.
- On `paid`: the amount received (`receivedLamports`) and paid out (`paidLamports`).
- Message 2, right after: the Recovery Code alone, shown once. Say what it does (refunds the deposit
  to the sending wallet if the bot loses its data, until its payout is locked), that anyone holding it
  can cancel the transfer, and that Telegram keeps chat history. Send it by default; never log it.
- Use HTML parse mode with `<code>` for addresses; never Markdown with raw base58.
- Shutdown: set a `shuttingDown` flag your watchers check, then
  `process.once("SIGTERM", () => bot.stop().then(() => close(client)))`.

## Scripts and CLIs

A one-shot script can use the default memory client. Print the Recovery Code to the terminal only
if the developer asks for it, never into a log file. Always `await close(client)` in `finally`,
otherwise the process lingers about 60 s.
