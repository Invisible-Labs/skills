# Errors: what each one means and what to do

Read when handling errors from any SDK call. Screens and the refund flow:
`status-and-recovery.md`. User sentences: `user-copy.md`.

## Handling pattern

```ts
import { AttestationError, CommandError, PolicyValidationError, TransportError } from "@invisible-labs/sdk";

const TEXT = {
  invalidDestination: "This is not a valid Solana address.",
  full: "Too many transfers are waiting right now. Please try again in a few minutes.",
  busy: "The service is busy. Try again in a moment.",
  paused: "Transfers are paused. New transfers, payouts and refunds are on hold during a safety check. Transfers in progress continue when service resumes.",
  unavailable: "We could not open a secure connection. Nothing was sent. Please try again later.",
  generic: "Something went wrong. Please try again.",
} as const;

/** Maps a createTransfer error to user text. `intakePaused` comes from your /version read. */
export function createErrorText(error: unknown, intakePaused: boolean): string {
  if (error instanceof PolicyValidationError) {
    if (error.code === "INVALID_DESTINATION_ADDRESS") return TEXT.invalidDestination;
    return TEXT.generic;
  }
  if (error instanceof CommandError) {
    if (error.code === "REJECTED_RESOURCE_CAP") return TEXT.full;
    if (error.code === "RETRYABLE_BUSY" && error.coordinatorCode === "ERR_PRESEAL_ADMISSION_BUSY") {
      return intakePaused ? TEXT.paused : TEXT.busy;
    }
    return TEXT.generic;
  }
  if (error instanceof AttestationError || error instanceof TransportError) return TEXT.unavailable;
  return TEXT.generic;
}
```

- Classes come from the root `@invisible-labs/sdk`, never from `/transfer`: `AttestationError`,
  `TransportError`, `CommandError`, `PolicyValidationError`, `StorageError`, all extending
  `InvisibleError`.
- Log `error.code` (and `coordinatorCode`), not `normalizeError(error)`: its message can contain the
  destination address and lamport values. Never show either to the user.
- `PolicyValidationError` is not a `TypeError`: in an HTTP API map both to 400 explicitly.

## Error table

| Call | Error | Meaning and action |
| --- | --- | --- |
| `connect` | `TypeError` | Unknown option or bad value: fix the code |
| `connect` | `Error` "This SDK build targets ..." | Wrong `network`: pass `"mainnet"` |
| `createTransfer` | `PolicyValidationError` `INVALID_DESTINATION_ADDRESS` | Bad input; nothing sent. `createTransfer` takes no amount and never throws `INVALID_AMOUNT` (`amountLamports` is ignored) |
| `createTransfer` | `PolicyValidationError` `INVALID_PAYOUT_PLAN` | Bad payout input, or an empty or space-padded `userId` or `appNamespace`, or a `userIdSecret` under 32 bytes or with surrounding whitespace: fix the input or the configuration; nothing sent |
| `createTransfer` | `TypeError` | Unknown `payoutWindow`, or `userId` without `appNamespace` |
| `createTransfer` | `CoordinatorReleaseMismatchError` (a `CommandError` `REJECTED_GUARD`) | The coordinator runs a release that cannot read this SDK's transfer request; no transfer was created. "Temporarily unavailable", alert the operator: use the SDK version the [SDK changelog](https://docs.invisible.exchange/docs/sdk/changelog) names for the running coordinator. Check it before the generic `REJECTED_GUARD` handling |
| `createTransfer` | `CommandError` `REJECTED_RESOURCE_CAP` | All shared slots taken; nothing started; back off and retry later |
| `createTransfer` | `CommandError` `RETRYABLE_BUSY`, `coordinatorCode` `ERR_PRESEAL_ADMISSION_BUSY` | Busy, intake closed, or safety pause, after about 20 s of internal retries; nothing started. Read `/version` to tell a pause apart (`browser-lifecycle.md`) |
| any | `AttestationError`, `TransportError` | No attested connection: "temporarily unavailable", retry later, never bypass |
| any | `AttestationError` `NOISE_BINDING_MISMATCH`, `MRTD_MISMATCH`, `RUNTIME_MEASUREMENTS_MISMATCH` | Usually SDK 0.3.0, or `strictReleasePin: true`, older than the running coordinator: update the SDK (`releases-and-testing.md`) |
| any, from SDK 0.4.0 | `AttestationError` `COORDINATOR_NOT_LISTED` | The coordinator is neither the built-in release nor on the compatible list: same sentence, alert the operator, update the SDK (`releases-and-testing.md`) |
| any, from SDK 0.4.0 | `AttestationError` `RELEASE_LIST_UNAVAILABLE` | The compatible list could not be read: same sentence, retry later; in a browser, check `connect-src` has `https://docs.invisible.exchange` (`browser-lifecycle.md`) |
| any | `StorageError` | Storage failed; with `fileStorage`, check the key and the disk |
| `waitForTransfer` | `AttestationError`, `CommandError`, `TransportError` | The watch stopped, the transfer continues: call it again later |
| `waitForTransfer` | `StorageError` `STORAGE_KEY_MISSING` | Unknown transfer and no `statusSecret` passed |
| `waitForTransfer` | `PolicyValidationError` `INVALID_WITHDRAWAL_PLAN` | Malformed `statusSecret`, or not the stored one |
| `refundTransfer` | see `status-and-recovery.md` | Refund-specific errors |
| `removeTransfer` | `CommandError` `REJECTED_STATE` | Still active: wait for the outcome |

## Errors that do not exist

- **A deposit outside the range (1.5 to 100 SOL) raises no error.** It is not credited; the
  transfer ends `expired` if no transfer inside the range lands before the deadline. The SDK cannot
  recover the payment: it stays on the deposit address, never promise it back.
- **A late deposit raises no error** either: not credited, not refundable with the SDK.
- **A second payment** to the same deposit address is not credited: treat it as lost
  (`deposit.md`).

## Capacity and busy backoff

Start around 30 s, double up to a few minutes, cap the attempts, and tell the user the service is
busy. Never a tight loop. A slot frees when a transfer ends, at the latest about 15 minutes after it
was created.

## What persistence keeps

- Records hold the transfer id, deposit data, destination, metadata, status secret, Recovery Code
  and last progress. After `paid`, `refunded` or `expired`, the secrets are deleted and the outcome
  stays. After `failed`, they are kept for manual recovery: do not `removeTransfer` it.
- If the process stops during `createTransfer`, that transfer is abandoned: nothing was shown,
  nothing can be deposited, it expires by itself and holds its slot until then.
