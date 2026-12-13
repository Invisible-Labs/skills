# Same-user exclusion: choosing `userId`

Read before writing any `connect` or `createTransfer` call. Public reference:
[Keep one user's deposits from paying that user](https://docs.invisible.exchange/docs/sdk/private-transfer#keep-one-users-deposits-from-paying-that-user).

## What it does

The client hashes `userId` with `appNamespace` (and `userIdSecret` on a server) into an opaque ID and
sends only that ID. The coordinator never pays a transfer with SOL from a deposit carrying the same
ID, directly or after that deposit reimbursed a liquidity provider. It is the only protection
against a user's own deposit paying their own payout: wallet A -> deposit address -> wallet B would
then be a visible on-chain link between two wallets of the same person.

- **Without `userId` nothing fails and nothing warns.** Protection is simply off for that transfer.
- Transfers made before you added `userId`, or under another ID, are never covered.
- The ID is not on chain and is not proof of identity; the coordinator sees only an opaque value.

## What the user sees when it applies

The payout waits for other liquidity; it never falls back to the user's own deposit.

- Phase stays `processing` with `payoutDeadlineMs === null` until liquidity is reserved. Show
  "Waiting for liquidity. Your deposit is held and can be refunded while the button is shown.", not
  an error.
- Offer the refund only while `refundable` is `true`. It can turn `false` while waiting (this
  deposit already paid someone else); the transfer then completes when liquidity arrives.
- Repeat users of a low-volume app wait more often.

## Value by host

| Host | `userId` | `userIdSecret` |
| --- | --- | --- |
| Server with accounts (backend, serverless, bot) | Your account or auth user id, exactly as stored | Yes: at least 32 bytes, its own secret, never rotated |
| Server for several API clients | `${clientId}:${theirUserId}` | Yes |
| Telegram bot | `String(ctx.from.id)`. If `ctx.from` is missing, refuse the transfer; never use the chat id | Yes |
| Browser app with your own login | The account id from your backend | No |
| Wallet-only browser app | A random ID stored once per browser (below) | No |
| Last resort | The connected wallet address: covers that one wallet only | Server only |

Never give one person several IDs (one per wallet, session or transfer): each extra ID leaves a gap.

## Value by action

The ID belongs to the person whose wallets must stay unlinked. Same value for every action of that
person.

| Action | Who deposits | `userId` |
| --- | --- | --- |
| Deposit into an app account | The user's wallet | The user's account id |
| Withdraw from an app treasury | The app treasury | The **receiving** user's account id, the same as on their deposits |
| Fund the user's own fresh wallet | The user's main wallet | The user's id (or browser ID) |
| Pay someone | The payer's wallet | The payer's id |
| Request a payment (pay-now flow) | The payer's wallet | The payer's id if your app knows the payer, else none |
| More than 100 SOL in several transfers | The same wallet | The same `userId` on every part |

## Browser: one random ID per browser, under a lock

```ts
const USER_ID_STORAGE_KEY = "your-app:invisible-user-id";
const USER_ID_LOCK_NAME = "your-app:invisible-user-id";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NO_LOCKS_MESSAGE = "This browser cannot keep one transfer ID across tabs. Use an up-to-date browser over HTTPS.";

export async function getBrowserUserId(): Promise<string> {
  if (!globalThis.isSecureContext || !("locks" in navigator)) throw new Error(NO_LOCKS_MESSAGE);
  return navigator.locks.request(USER_ID_LOCK_NAME, () => {
    const stored = localStorage.getItem(USER_ID_STORAGE_KEY);
    if (stored !== null && UUID_PATTERN.test(stored)) return stored;
    const fresh = crypto.randomUUID();
    localStorage.setItem(USER_ID_STORAGE_KEY, fresh);
    return fresh;
  });
}
```

- The Web Lock stops two tabs from creating two IDs. Fail closed: no ID, no transfer, show the
  message.
- Keep the key on sign-out and when your app clears its other data.
- No secret in the browser: the value is random, so its hash cannot be guessed.
- Another browser or device gets another ID: say so in your help text if users switch devices.
- Prefer this over the wallet address: one person often connects several wallets.

## Server: secret checked at startup

```ts
import { connect } from "@invisible-labs/sdk/transfer";

const APP_NAMESPACE = "your-app.example";
const MIN_USER_ID_SECRET_BYTES = 32;

const userIdSecret = process.env.USER_ID_SECRET;
if (
  userIdSecret === undefined ||
  new TextEncoder().encode(userIdSecret).byteLength < MIN_USER_ID_SECRET_BYTES ||
  userIdSecret.trim() !== userIdSecret // a trailing newline from a secrets file is refused by the SDK
) {
  throw new Error("USER_ID_SECRET must be at least 32 bytes, without leading or trailing whitespace");
}
const client = await connect({ network: "mainnet", appNamespace: APP_NAMESPACE, userIdSecret });
```

- `connect` checks only the type: a short secret fails later, at the first `createTransfer` that
  passes a `userId`. Check the length at startup.
- Keep it separate from your storage key: rotating one must never rotate the other.
- Make `userId` required in your own API: never let a caller omit it.

## Liquidity providers who also transfer

The protection covers SOL from user deposits, not a liquidity provider's own capital. A person who
provides liquidity and also sends transfers can be paid by their own provider capital. Keep the two
roles in unrelated wallets.

## Input rules

- Passed as exact text: no trimming, no case or Unicode normalization. Empty or space-padded
  values throw `PolicyValidationError` before any network call. `userId` without `appNamespace`
  throws `TypeError`.
- Never send a guessable raw value (email, name, wallet address) from a browser: without a server
  `userIdSecret`, its hash can be recomputed.
- Changing the `userId` source, `appNamespace` or `userIdSecret` starts a new ID: earlier deposits
  are no longer excluded.
