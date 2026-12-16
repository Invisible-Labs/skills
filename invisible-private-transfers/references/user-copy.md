# Text for end users

Read when writing any message, label or screen that an end user sees. Use these sentences, or
equivalents just as plain. English, short, no jargon: never show lamports, coordinator,
attestation, TEE, FROST, DKG, LP, sealed state or error codes. Amounts in SOL from
`minDepositLamports` / `maxDepositLamports`, `receivedLamports` / `paidLamports` (BigInt
formatting, no float). Times in the user's local time.

The first three feature descriptions below are the ones on the docs Examples page. Message wording used by the
example apps: [Telegram bot](https://github.com/Invisible-Labs/invisible-examples/blob/main/telegram-bot/src/bot.ts),
[web app](https://github.com/Invisible-Labs/invisible-examples/tree/main/web-app/src).

## Describe the feature

- Telegram bot: "Type /send in Telegram, pay the deposit, get notified when it lands."
- Web app: "Connect a wallet, pay once, follow your transfer until it arrives."
- Backend: "Add private transfers to your own app or website."
- Privacy, one line: "Your SOL reaches the recipient with no direct link to your wallet on Solana."
  Never "anonymous" or "untraceable" (see [privacy.md](privacy.md)).
- Withdraw from an app: "Withdraw privately: your SOL arrives with no direct link to our wallet."
- Fund a new wallet: "Fund a new wallet with no direct link to your main wallet."
- Waiting can happen: "Transfers are matched with other liquidity. When activity is low, it can take
  longer; you can refund until the payout is locked."

## Before the transfer

| Moment           | Text                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Amount field (only when your app builds the wallet payment) | "Amount: 1.5 to 100 SOL."                       |
| Recipient field  | "Recipient's Solana address. For more privacy, use one that has never received a transfer."  |
| Delivery: instant | "Instant: sent as soon as it is matched. It may arrive in 2 or 3 parts."                    |
| Delivery: 1h/24h/7d | "Within 24 hours of being matched: sent at a random time, which can make it harder to link to your deposit. It can take longer when there is little activity." |
| Confirm          | "Send SOL privately to 7xKX...AsU? Delivery: within 24 hours of being matched, no guaranteed time." |

Replace the numbers with the real values. No amount is asked before the transfer: the user's
payment sets it. Build the range from `transfer.minDepositLamports` and
`transfer.maxDepositLamports` (before a transfer exists: `MIN_ENTRY_AMOUNT_LAMPORTS` and
`MAX_ENTRY_AMOUNT_LAMPORTS`).

## Deposit request

Right after `createTransfer`; the time is `Date.now() + depositWindowRemainingMs(depositExpiresAtMs)`.

- "Send between 1.5 and 100 SOL to this address before 14:05."
- "One transfer from a wallet you own. The first one in this range sets the amount; another amount,
  a second transfer or a late one is not credited."
- "Send from a wallet you own, not an exchange: a refund goes back to the sending wallet."
- QR code: the address only, no amount (`deposit.md`).
- Once `depositWindowRemainingMs` is 0, replace the address and QR code with: "This deposit window
  has closed. Do not send anything to this address. Start a new transfer."

## Recovery Code

Shown once, in its own message or panel, with Copy and Download.

- "Your Recovery Code: `<code>`"
- "Save it now. It is shown only once."
- "If this app loses your transfer, this code can get your deposit back to the wallet you paid
  from, until its payout is locked. After that, a refund is no longer possible."
- "It cannot send your SOL anywhere else. Do not share it: anyone with it can cancel your transfer."
- Your app must offer a place to enter the code: `refundTransfer(client, { recoveryCode })`
  (`status-and-recovery.md`). Never send the user to another app for it.

## While it runs

| SDK state                           | Text                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `awaiting_deposit`                  | "Waiting for your payment of 1.5 to 100 SOL."                                    |
| Wallet signed, phase still `awaiting_deposit` | "Payment sent, waiting for confirmation."                                |
| Payment already started (reload, second tab) | "You already paid for this transfer. Do not pay again."                   |
| `processing`                        | "Payment of 2 SOL received. Your transfer will be sent once it is matched; this can take a while when activity is low." |
| `processing`, `payoutDeadlineMs` set | "Payment received. Expected by 18:30."                                          |
| `processing`, waiting for liquidity (`payoutDeadlineMs` null for long) | "Waiting for liquidity. Your deposit is held and can be refunded while the button is shown." |
| `processing`, `paidLamports > 0`    | "0.8 SOL sent so far."                                                           |
| `refundable: true` (button)         | "Cancel and refund"                                                              |
| `refunding`                         | "Refund in progress to the wallet you paid from."                                |

`payoutDeadlineMs` is a target, not a promise: say "expected by", never "guaranteed by".

## Outcomes

| `outcome`  | Text                                                                                                                  |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| `paid`     | "Done. You sent 2 SOL; the recipient received 1.99 SOL. Fees are taken from the amount sent."  |
| `refunded` | "Refunded: 1.99 SOL sent back to the wallet you paid from."                                                          |
| `expired`  | "This transfer expired: no payment of 1.5 to 100 SOL arrived in time. Nothing was sent to the recipient."              |
| `failed`   | "Something went wrong with this transfer. Contact support with this ID: `<transferId>`."                             |

- `paid` shows `receivedLamports` (sent) and `paidLamports` (what the recipient got), never
  `receivedLamports - feeLamports`. Credit from these, never from an amount your app expected.
- After a payment is credited, show the amount received (`receivedLamports`), not the range.
- `expired`: you may add "A payment of another amount, a second one or a late one is not credited
  to this transfer." Never promise that such a payment, or a second payment, will be refunded or recovered:
  the SDK has no way to do it. If you have a support contact, point to it without promising an
  outcome.

## Errors

| Case                                       | Text                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| Your own amount check (wallet payment your app builds) | "Amount must be 1.5 to 100 SOL."                                       |
| `INVALID_DESTINATION_ADDRESS`              | "This is not a valid Solana address."                                               |
| `REJECTED_RESOURCE_CAP` (capacity full)    | "Too many transfers are waiting right now. Please try again in a few minutes."     |
| `ERR_PRESEAL_ADMISSION_BUSY`, `/version` not paused | "The service is busy. Try again in a moment."                              |
| `ERR_PRESEAL_ADMISSION_BUSY` or banner, `/version` says paused | "Transfers are paused. New transfers, payouts and refunds are on hold during a safety check. Transfers in progress continue when service resumes." |
| `AttestationError` before Send (badge)     | "We could not verify the service. Nothing was sent."                                |
| Refund: `INVALID_WITHDRAWAL_PLAN`          | "This Recovery Code is not valid. Check it and try again."                          |
| `AttestationError` / `TransportError` (create) | "We could not open a secure connection. Please try again later."                    |
| Refund refused (`REJECTED_STATE`)          | "This transfer cannot be refunded now."                                             |
| Refund: `TransportError`, or `REJECTED_STALE_JOB` without `coordinatorCode` | "Your refund request may have gone through. Checking..." (then keep waiting) |
| Anything else                              | "Something went wrong. Please try again."                                           |

Map the codes listed in `errors-and-recovery.md` to these sentences; for anything else, show the
generic sentence. Never show `normalizeError(error)`, a raw error object or a stack: they carry
codes, lamports and can repeat the user's input.
