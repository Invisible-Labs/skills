# Errors, refunds and recovery

Read when handling errors, writing a refund flow, or resuming after a restart.

## Error handling

```ts
import { CommandError, PolicyValidationError, isInvisibleError, normalizeError } from "@invisible-labs/sdk";

try {
  await createTransfer(client, input);
} catch (error) {
  if (error instanceof CommandError && error.code === "REJECTED_RESOURCE_CAP") retryLaterWithBackoff();
  else if (error instanceof PolicyValidationError || error instanceof TypeError) showInputError(normalizeError(error));
  else showError(normalizeError(error)); // never `${error}` or JSON.stringify(error)
}
```

Classes from the root `@invisible-labs/sdk`: `AttestationError`, `TransportError`, `CommandError`,
`PolicyValidationError`, `StorageError` (all extend `InvisibleError`). Branch on `error.code`, and on
`error.coordinatorCode` for coordinator refusals.

| Call              | Error                                                               | Meaning and action                                        |
| ----------------- | ------------------------------------------------------------------- | --------------------------------------------------------- |
| `connect`         | `TypeError`                                                         | Unknown option or bad value: fix the code                  |
| `connect`         | `Error` "This SDK build targets ..."                                | Wrong npm tag for the network: install the right one       |
| `createTransfer`  | `PolicyValidationError` `INVALID_AMOUNT`, `INVALID_DESTINATION_ADDRESS`, `INVALID_PAYOUT_PLAN` | Bad input; nothing sent  |
| `createTransfer`  | `TypeError`                                                         | Unknown `payoutWindow`, or `userId` without `appNamespace` |
| `createTransfer`  | `CommandError` `REJECTED_RESOURCE_CAP`                              | Service full; nothing started; backoff and retry later     |
| any               | `AttestationError`, `TransportError`                                | No attested connection: retry later, never bypass          |
| any               | `AttestationError` `NOISE_BINDING_MISMATCH`                         | Usually an SDK older than the coordinator: update the SDK  |
| any               | `StorageError`                                                      | Storage failed; with `fileStorage`, check the key and disk |
| `waitForTransfer` | `AttestationError`, `CommandError`, `TransportError`                | Watch stopped, transfer continues: call it again later     |
| `waitForTransfer` | `StorageError` `STORAGE_KEY_MISSING`                                | Unknown transfer and no `statusSecret` passed              |
| `refundTransfer`  | `PolicyValidationError` `INVALID_WITHDRAWAL_PLAN`                   | Malformed Recovery Code, or not the stored one; nothing sent |
| `refundTransfer`  | `StorageError` `STORAGE_KEY_MISSING`                                | Unknown `transferId`, or resumed from `statusSecret` only, and no code: pass its `recoveryCode` |
| `refundTransfer`  | `CommandError` `REJECTED_STATE` with `coordinatorCode`              | Coordinator refused (not funded, paid, or payout locked)   |
| `refundTransfer`  | `CommandError` `REJECTED_STATE` without `coordinatorCode`           | Outcome already known locally: read it with `waitForTransfer` |
| `refundTransfer`  | `TransportError`, or `REJECTED_STALE_JOB` without `coordinatorCode` | The refund may have been accepted: keep waiting or retry   |
| `removeTransfer`  | `CommandError` `REJECTED_STATE`                                     | Still active: wait for the outcome                          |

A wrong deposit amount raises no error: it is not credited, and the transfer ends `expired`.
The SDK has no way to recover such a deposit: never promise the user a refund for it (wording in
[user-copy.md](user-copy.md)).

Capacity backoff: start around 30 s, double up to a few minutes, cap the attempts, and tell the user
the service is busy. A slot frees when a transfer ends, at the latest about 15 minutes after it was
requested.

## Refunds

A refund always goes to the address the deposit came from. It is possible only while the transfer
is funded and before the payout is locked: offer the button only while the last
`TransferUpdate.refundable` is `true`.

```ts
// 1. The client knows the transfer (same process, or stored with persistence).
const accepted = await refundTransfer(client, transferId);
// 2. Restart without persistence: pass the kept code.
await refundTransfer(client, transferId, { recoveryCode });
// 3. Only the code is known (lost storage, other device).
const byCode = await refundTransfer(client, { recoveryCode }); // byCode.transferId, byCode.tracked
```

- `refundTransfer` resolves on acceptance; the outcome `refunded` comes from `waitForTransfer`. A
  wait already running resolves with `refunded`.
- `tracked: false` (form 3 without a stored record): no status secret, so the SDK cannot follow it;
  check the deposit origin on chain.
- Just after a deposit is credited, a refund by code alone can be refused for about a second:
  retry once after a short delay.
- In a multi-user app, check ownership before calling `refundTransfer`.

## Restart without persistence

The new process knows nothing; give back what your app kept:

```ts
const result = await waitForTransfer(client, saved.transferId, { statusSecret: saved.statusSecret });
```

Such a transfer lives in memory only and is not returned by `listTransfers`.

## What persistence keeps

- Records hold the transfer id, deposit data, destination, metadata, status secret, Recovery Code
  and last progress. After `paid`, `refunded` or `expired`, the secrets are deleted and the outcome
  stays. After `failed`, they are kept for manual recovery: do not `removeTransfer` it.
- If the process stops during `createTransfer`, that transfer is abandoned: nothing was shown,
  nothing can be deposited, it expires by itself.
