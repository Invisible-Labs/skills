# Same-user exclusion: `userId` and the batch exclusion ID

Read before writing any `connect` or `createTransfer` call. Search terms: same-user exclusion,
batch exclusion ID, `batchExclusionId`, `deriveBatchExclusionId`, `userId`, `appNamespace`,
`userIdSecret`. Public reference:
[Keep one user's deposits from paying that user](https://docs.invisible.exchange/docs/sdk/private-transfer#keep-one-users-deposits-from-paying-that-user).

## What it protects

Payouts are paid from other deposits and from liquidity providers (LPs). Without a rule, a user's
payout could be paid with that same user's own earlier deposit: their two wallets would then be
linked on chain, by the product meant to unlink them.

```text
Transfer 1: Alice deposits from wallet W.
Transfer 2, later: Alice asks for a payout to her fresh wallet D.

No ID on her transfers: the deposit of transfer 1 may pay the payout of transfer 2
  W -> deposit address -> D                      direct: W paid D
  W -> deposit address -> LP shard -> D          through an LP that her deposit reimbursed

Same ID on both transfers:
  both paths are refused for Alice; D is paid from liquidity that never held Alice's SOL,
  or the payout waits
```

## How it works

1. **`userId` -> batch exclusion ID.** On `createTransfer`, the SDK hashes `userId` with
   `appNamespace` (SHA-256, or HMAC-SHA-256 keyed by `userIdSecret` on a server) into a
   43-character opaque value: the **batch exclusion ID**. Only that ID is sent to the coordinator,
   inside the encrypted session. `userId` never leaves your app. The ID is never written on chain
   and is not proof of identity.
2. **Tag.** The coordinator tags the deposit with the ID. When that deposit reimburses an LP, the
   LP liquidity that received it keeps the tag too. A tag is never erased, and it follows the SOL
   if it moves on to other LP liquidity.
3. **Rule.** A payout carrying ID X is never paid from (a) a deposit tagged X, or (b) LP liquidity
   tagged X. Everything else stays eligible.
4. **No fallback.** If no other liquidity is available, the payout waits. It never falls back to
   the user's own SOL.

Low-level names, if you read the API or the docs: `/transfer` derives the ID for you. The
low-level API takes it directly as `payoutPolicy.batchExclusionId`, computed with
`deriveBatchExclusionId({ stableUserId, appNamespace, secret? })` from `@invisible-labs/sdk/user`.
Same hash, same rules (`secret` there is `userIdSecret` on `connect`). With `/transfer`, pass
`userId` and never build the ID yourself.

## Without `userId`

- **Nothing fails and nothing warns.** The transfer works; the protection is off for it. A missing
  `userId` is invisible in tests: check it in review (`review-checklist.md` lists the search).
- A transfer without an ID is excluded from nothing: it can be paid by anything, and its deposit
  can pay anyone, including the same person.
- Transfers made before you added `userId`, or under another ID, are never covered.
- The public quickstart may show `createTransfer` without `userId`: add it.

## Why not the wallet address, an email, or one ID for everybody

- **The value must be private to your app, or keyed by a server secret.** Without `userIdSecret`
  the hash can be recomputed by anyone who knows the input (`appNamespace` is not a secret). The
  coordinator does not check who owns an ID. So with a public value such as a wallet address,
  email or username, anyone can create transfers carrying the victim's ID: every deposit they make,
  and the LP liquidity it reimburses, can then never pay the victim, whose payouts wait longer. It
  also lets a guess be confirmed against the ID.
- **One wallet address per ID does not protect the person.** A user with two wallets gets two IDs,
  and their deposit from one can pay the other.
- **One ID for all your users puts them in one group.** An exchange or bot that passes its own
  name, or its treasury address, as `userId` for everyone stops every customer from being paid by
  any other customer's deposit: payouts wait for no reason. One ID per person.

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
| Telegram bot | `String(ctx.from.id)` of a real sender. Refuse the transfer when `ctx.from` is missing, `ctx.from.is_bot` is true or `ctx.senderChat` is set (below); never use the chat id | Yes |
| Web app with a backend (login) | Create every transfer on the server: first row. The browser never calls `createTransfer` | Yes, on the server |
| Browser-only app with your own login | An unguessable ID your backend issues once per account (random UUID). Never a sequential id, username or email | No |
| Wallet-only browser app | A random ID stored once per browser (below) | No |
| Last resort, server only | The user's wallet address, with `userIdSecret`. Covers that one wallet: a second wallet of the same person is not protected. Never from a browser | Yes, required |

Never give one person several IDs (one per wallet, session or transfer): each extra ID leaves a gap.

**Telegram: `from` is not always a person.** A channel post has no `from`. A message sent on behalf
of a chat (an anonymous group admin, a linked channel) does have one: per the Telegram Bot API,
`from` then "contains a fake sender user in non-channel chats" (`@GroupAnonymousBot` for every
anonymous admin), and the real sender is in `sender_chat`. Used as `userId`, that fake user would put every anonymous
admin of every group in one ID. Refuse all three cases:
`if (!ctx.from || ctx.from.is_bot || ctx.senderChat) return ctx.reply(NO_SENDER_TEXT);`

**One app, one derivation.** The same `userId` hashed with `userIdSecret` (server) and without it
(browser) gives two different batch exclusion IDs. If your server creates any transfer for a user,
it creates all of them. Never mix server-created and browser-created transfers for the same people.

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
- Never use a guessable or public value (email, name, wallet address) without a server
  `userIdSecret`: see "Why not the wallet address" above.
- Changing the `userId` source, `appNamespace` or `userIdSecret` starts a new batch exclusion ID:
  earlier deposits are no longer excluded.
