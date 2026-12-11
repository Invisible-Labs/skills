# Text for end users

Read when writing any message, label or screen that an end user sees. Use these sentences, or
equivalents just as plain. English, short, no jargon: never show lamports, coordinator,
attestation, TEE, FROST, DKG, LP, sealed state or error codes. Amounts in SOL from
`amountLamports` / `paidLamports` (BigInt formatting, no float). Times in the user's local time.

The feature descriptions below are the ones on the docs Examples page. Message wording used by the
example apps: [Telegram bot](https://github.com/Invisible-Labs/invisible-examples/blob/main/telegram-bot/src/bot.ts),
[web app](https://github.com/Invisible-Labs/invisible-examples/tree/main/web-app/src).

## Describe the feature

- Telegram bot: "Type /send in Telegram, pay the deposit, get notified when it lands."
- Web app: "Connect a wallet, pay once, follow your transfer until it arrives."
- Backend: "Add private transfers to your own app or website."
- Privacy, one line: "Your SOL reaches the recipient with no direct link to your wallet on Solana."
  Never "anonymous" or "untraceable" (see [privacy.md](privacy.md)).

## Before the transfer

| Moment           | Text                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Amount field     | "Amount: 1.5 to 100 SOL."                                                                     |
| Recipient field  | "Recipient's Solana address. For more privacy, use one that has never received a transfer."  |
| Delivery: instant | "Instant: sent as soon as possible. It may arrive in 2 or 3 parts."                         |
| Delivery: 1h/24h/7d | "Within 24 hours of being matched: sent at a random time, which can make it harder to link to your deposit. It can take longer when there is little activity." |
| Confirm          | "Send 2 SOL privately to 7xKX...AsU? Delivery: within 24 hours of being matched, no guaranteed time." |

Replace the numbers with the real values. Build the range from `MIN_ENTRY_AMOUNT_LAMPORTS` and
`MAX_ENTRY_AMOUNT_LAMPORTS`.

## Deposit request

Right after `createTransfer`; the time is `Date.now() + depositWindowRemainingMs(depositExpiresAtMs)`.

- "Send exactly 2 SOL to this address before 14:05."
- "Any other amount, or a late payment, will not be credited."
- "Send from a wallet you own, not an exchange: a refund goes back to the sending wallet."
- Once `depositWindowRemainingMs` is 0, replace the address and QR code with: "This deposit window
  has closed. Do not send anything to this address. Start a new transfer."

## Recovery Code

Shown once, in its own message or panel, with Copy and Download.

- "Your Recovery Code: `<code>`"
- "Save it now. It is shown only once."
- "If this app loses your transfer, this code can get your deposit back to the wallet you paid
  from, until your transfer is matched for payment. After that, a refund is no longer possible."
- "It cannot send your SOL anywhere else. Do not share it: anyone with it can cancel your transfer."
- Your app must offer a place to enter the code: `refundTransfer(client, { recoveryCode })`.

## While it runs

| SDK state                           | Text                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `awaiting_deposit`                  | "Waiting for your payment of exactly 2 SOL."                                     |
| `processing`                        | "Payment received. Your transfer will be sent once it is matched; this can take a while when activity is low." |
| `processing`, `payoutDeadlineMs` set | "Payment received. Expected by 18:30."                                          |
| `refundable: true` (button)         | "Cancel and refund"                                                              |
| `refunding`                         | "Refund in progress to the wallet you paid from."                                |

`payoutDeadlineMs` is a target, not a promise: say "expected by", never "guaranteed by".

## Outcomes

| `outcome`  | Text                                                                                                                  |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| `paid`     | "Done. The recipient received 1.99 SOL. Fees are taken from the amount sent."                  |
| `refunded` | "Refunded: 1.99 SOL sent back to the wallet you paid from."                                                          |
| `expired`  | "This transfer expired: no payment of exactly 2 SOL arrived in time. Nothing was sent to the recipient."              |
| `failed`   | "Something went wrong with this transfer. Contact support with this ID: `<transferId>`."                             |

- `paid` shows `paidLamports`, never `amountLamports - feeLamports`.
- `expired`: you may add "A payment of another amount, or a late one, is not credited to this
  transfer." Never promise that such a payment will be refunded or recovered: the SDK has no way to
  do it today. If you have a support contact, point to it without promising an outcome.

## Errors

| Case                                       | Text                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| `INVALID_AMOUNT`                           | "Amount must be 1.5 to 100 SOL."                                                   |
| `INVALID_DESTINATION_ADDRESS`              | "This is not a valid Solana address."                                               |
| `REJECTED_RESOURCE_CAP` (capacity full)    | "Too many transfers are waiting right now. Please try again in a few minutes."     |
| `AttestationError` / `TransportError` (create) | "We could not open a secure connection. Please try again later."                    |
| Refund refused (`REJECTED_STATE`)          | "This transfer cannot be refunded now."                                             |
| Refund: `TransportError`, or `REJECTED_STALE_JOB` without `coordinatorCode` | "Your refund request may have gone through. Checking..." (then keep waiting) |
| Anything else                              | "Something went wrong. Please try again."                                           |

Map the codes listed in references/errors-and-recovery.md to these sentences; for anything else,
show the generic sentence or `normalizeError(error)`, never a raw error object or stack.
