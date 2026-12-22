# Status screens, refunds and the Recovery Code form

Read when you show progress or an outcome, add a refund button, or build the Recovery Code form.
Error meanings: `errors-and-recovery.md`. Sentences: `user-copy.md`.

## Phase and outcome to screen

Exhaustive `switch` ending in `assertNever`: a new state in a future SDK must break your build.

| State | Text |
| --- | --- |
| `awaiting_deposit` | "Waiting for your payment of 1.5 to 100 SOL before HH:MM." (the range of the transfer) |
| `processing`, `paidLamports === 0`, `payoutDeadlineMs === null` | "Payment of X SOL received. It will be sent once matched; this can take a while when activity is low." |
| `processing`, `paidLamports === 0`, deadline set | "Payment of X SOL received. Expected by HH:MM." (a target, never "guaranteed") |
| `processing`, `paidLamports > 0` | "Y SOL sent so far." (`instant` can land in 1, 2 or 3 parts) |
| `refunding` | "Refund in progress to the wallet you paid from." |
| `paid` | Show `receivedLamports` (sent) and `paidLamports` (paid out). Never "paid" before this outcome |
| `refunded` | Show `refundedLamports` (lower than the deposit: network fees) |
| `expired` | "Nothing was sent." No deposit inside the range was credited in time. No refund promise |
| `failed` | The `transferId` and your support contact; keep the record |

```ts
import type { Transfer, TransferResult, TransferUpdate } from "@invisible-labs/sdk/transfer";

function assertNever(value: never): never {
  throw new Error(`Unhandled transfer state: ${String(value)}`);
}

type DepositRange = Pick<Transfer, "minDepositLamports" | "maxDepositLamports">;

export function progressText(update: TransferUpdate, range: DepositRange): string {
  switch (update.phase) {
    case "awaiting_deposit": // no amount yet: receivedLamports is 0 until credited
      return `Waiting for your payment of ${formatSol(range.minDepositLamports)} to ${formatSol(range.maxDepositLamports)} SOL.`;
    case "processing": {
      const received = `Payment of ${formatSol(update.receivedLamports)} SOL received.`;
      if (update.paidLamports > 0) return `${formatSol(update.paidLamports)} SOL sent so far.`;
      if (update.payoutDeadlineMs === null) return `${received} It will be sent once matched.`;
      return `${received} Expected by ${formatTime(update.payoutDeadlineMs)}.`;
    }
    case "refunding":
      return "Refund in progress to the wallet you paid from.";
    default:
      return assertNever(update.phase);
  }
}

export function outcomeText(result: TransferResult): string {
  switch (result.outcome) {
    case "paid":
      return `Done. You sent ${formatSol(result.receivedLamports)} SOL; the recipient received ${formatSol(result.paidLamports)} SOL.`;
    case "refunded":
      return `Refunded: ${formatSol(result.refundedLamports)} SOL sent back to the wallet you paid from.`;
    case "expired":
      return "This transfer expired. Nothing was sent to the recipient.";
    case "failed":
      return `Something went wrong with this transfer. Contact support with this ID: ${result.transferId}`;
    default:
      return assertNever(result);
  }
}
```

`formatSol` (lamports to a SOL string with BigInt) and `formatTime` (local time) are yours.

- Never render `phase`, `outcome` or an error string directly; never write an error into a status
  field.
- A terminal outcome wins over an older update that arrives late.

## Refund

Every app that creates transfers offers both:

1. **A refund button**, shown only while the last update has `refundable: true`:
   `refundTransfer(client, transferId)`.
2. **A Recovery Code form** that works with no stored data at all:
   `refundTransfer(client, { recoveryCode })`. Never send users to another app or website for this.

- `refundTransfer` resolves when the coordinator accepts the refund. With `tracked: true`, keep
  following `waitForTransfer` until `refunded`. With `tracked: false` (code alone, no stored record),
  tell the user to check the wallet they paid from.
- The refund goes to the address the credited deposit came from. Possible only while the transfer is
  funded and before its payout is locked; never for `expired`.
- Guard the button and the form against double submit. In a multi-user app, check ownership before
  calling `refundTransfer`.
- Just after a deposit is credited, a refund by code alone can be refused for about a second: allow
  one retry after a short delay.

### Refund errors

| Error | Meaning | Text |
| --- | --- | --- |
| `PolicyValidationError` `INVALID_WITHDRAWAL_PLAN` from `refundTransfer` | Malformed Recovery Code, or not the one stored for this transfer. Nothing was sent | "This Recovery Code is not valid. Check it and try again." |
| `CommandError` `REJECTED_STATE` with `coordinatorCode` | The coordinator refused now: not funded, payout locked, finished, unknown code, or a temporary failure (all refusals arrive as `ERR_INTERNAL` as of SDK and coordinator 0.4.0) | "This transfer cannot be refunded now." If `refundable` is still `true`, allow one later retry |
| `CommandError` `REJECTED_STATE` without `coordinatorCode` | The client already has the outcome | Show the outcome |
| `StorageError` `STORAGE_KEY_MISSING` | Unknown `transferId` and no code | Ask for the Recovery Code |
| `CommandError` `RETRYABLE_BUSY` with `ERR_PRESEAL_ADMISSION_BUSY` | Busy or paused; nothing was refunded | Busy or paused sentence (`browser-lifecycle.md`); retry later |
| `TransportError`, or `REJECTED_STALE_JOB` without `coordinatorCode` | The refund may have been accepted | "Your refund request may have gone through. Checking..." then follow the status |

`INVALID_WITHDRAWAL_PLAN` is also thrown by `waitForTransfer` for a malformed `statusSecret`:
branch on which call threw, not on the code alone.

### Recovery Code form

```ts
import { CommandError, PolicyValidationError, TransportError } from "@invisible-labs/sdk";
import { refundTransfer, type TransferClient } from "@invisible-labs/sdk/transfer";

const RECOVERY_CODE_INVALID = "This Recovery Code is not valid. Check it and try again.";
const REFUND_REFUSED = "This transfer cannot be refunded now.";
const REFUND_UNKNOWN = "Your refund request may have gone through. Check the wallet you paid from.";
const REFUND_ACCEPTED_UNTRACKED = "Refund requested. The SOL goes back to the wallet you paid from; check it there.";
const REFUND_BUSY = "The service is busy or paused. Nothing was refunded yet. Try again later.";
const GENERIC_ERROR = "Something went wrong. Please try again.";

let submitting = false;

export async function submitRecoveryCode(client: TransferClient, input: string): Promise<string> {
  if (submitting) return "";
  submitting = true;
  try {
    const accepted = await refundTransfer(client, { recoveryCode: input.trim() });
    return accepted.tracked ? "Refund requested." : REFUND_ACCEPTED_UNTRACKED;
  } catch (error) {
    if (error instanceof PolicyValidationError) return RECOVERY_CODE_INVALID;
    if (error instanceof CommandError && error.code === "REJECTED_STATE") return REFUND_REFUSED;
    if (error instanceof CommandError && error.code === "RETRYABLE_BUSY") return REFUND_BUSY;
    if (error instanceof TransportError) return REFUND_UNKNOWN;
    if (error instanceof CommandError && error.code === "REJECTED_STALE_JOB" && error.coordinatorCode === undefined) {
      return REFUND_UNKNOWN;
    }
    return GENERIC_ERROR;
  } finally {
    submitting = false;
  }
}
```

Never log the code, never put it in a URL, clear the field after submit.

## Restart without persistence

The new process knows nothing; pass back what your app kept:

```ts
import { waitForTransfer } from "@invisible-labs/sdk/transfer";

const result = await waitForTransfer(client, saved.transferId, { statusSecret: saved.statusSecret });
```

Such a transfer lives in memory only and is not returned by `listTransfers`. Refund it with
`refundTransfer(client, saved.transferId, { recoveryCode: saved.recoveryCode })`.
