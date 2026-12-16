# API of `@invisible-labs/sdk/transfer` and `/node`

Read when you need an exact signature, option or field. Checked against the SDK release with open-amount deposits (version set
at release); the installed
`node_modules/@invisible-labs/sdk/dist/transfer.d.ts` is authoritative.

All amounts are integer lamports as a safe-integer `number`, never `bigint`. Parse and format SOL
strings with BigInt, then convert.

## Entrypoints

| Import from                    | What                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------- |
| `@invisible-labs/sdk/transfer` | `connect`, `createTransfer`, `waitForTransfer`, `refundTransfer`, `listTransfers`, `removeTransfer`, `close`, `depositWindowRemainingMs`, constants, types |
| `@invisible-labs/sdk/node`     | `fileStorage`, `FILE_STORAGE_KEY_BYTES` (Node only: never import it in browser code)         |
| `@invisible-labs/sdk`          | Error classes and `isInvisibleError`, `normalizeError`                                       |

## Functions

```text
connect(options: ConnectOptions): Promise<TransferClient>
createTransfer(client: TransferClient, input: CreateTransferInput): Promise<Transfer>
waitForTransfer(client: TransferClient, transferId: string, options?: WaitOptions): Promise<TransferResult>
refundTransfer(client: TransferClient, transferId: string, options?: RefundOptions): Promise<RefundAccepted>
refundTransfer(client: TransferClient, target: RefundByRecoveryCode): Promise<RefundAccepted>
listTransfers(client: TransferClient, options?: ListTransfersOptions): Promise<readonly TransferRecord[]>
removeTransfer(client: TransferClient, transferId: string): Promise<void>
close(client: TransferClient): Promise<void>
depositWindowRemainingMs(depositExpiresAtMs: number | null | undefined, options?: { nowMs?: number; safetyMarginMs?: number }): number
fileStorage(directory: string, options: { encryptionKey: Uint8Array }): StorageAdapter
```

- `connect` opens no socket. Sockets open on the first call that needs one and close by themselves.
- `listTransfers` returns stored records, oldest first. `{ active: true }`: only non-terminal.
- `removeTransfer` deletes a terminal record; on an active one it throws `CommandError`
  `REJECTED_STATE`. Do not remove a `failed` record while funds may remain.
- `close` stops every wait (pending waits reject with `TransportError` `CONNECTION_LOST`) and closes
  sockets. Records stay; the next call reconnects.
- `depositWindowRemainingMs` returns 0 inside the default 5-minute margin, after expiry, or when the
  expiry is unknown.

## `ConnectOptions`

| Option               | Default        | Meaning                                                                       |
| -------------------- | -------------- | ----------------------------------------------------------------------------- |
| `network`            | required       | Always `"mainnet"`. The type also lists another value: never use it           |
| `clientPersistence`  | `false`        | `true`: `chrome.storage.local` in an extension, else `localStorage`; Node needs `storage` |
| `storage`            | none           | A `StorageAdapter` (`fileStorage` on Node); implies persistence               |
| `coordinatorUrl`     | build default  | Override; must be a non-loopback `wss://` URL                                 |
| `appNamespace`       | none           | Your app or domain name; required with `userId`; never change it              |
| `userIdSecret`       | none           | Server-only string, at least 32 bytes UTF-8; never in a browser, never rotated |
| `idleCloseMs`        | `60000`        | Close a socket this long after its last watched transfer ends (0 to 2147483647) |
| `periodicCheckMs`    | `300000`       | Status checks for long payout windows (10000 to 2147483647)                   |
| `onConnectionChange` | none           | `"idle" \| "connecting" \| "open" \| "reconnecting" \| "closed"`              |

- Unknown option, or a value out of range: `TypeError`.
- `storage` with `clientPersistence: false`: `TypeError`.
- `clientPersistence: true` on Node without `storage`: `StorageError` `STORAGE_NOT_AVAILABLE`.
- `userIdSecret: undefined` (missing env var): `TypeError`. Do not pass the key when unset.
- `TransferClient` exposes `network`, `durableStorage` (true when records survive a restart) and
  `connection`.

## `CreateTransferInput`

| Field            | Required | Meaning                                                                  |
| ---------------- | -------- | ------------------------------------------------------------------------ |
| `destination`    | yes      | Solana address that receives the payout                                   |
| `payoutWindow`   | no       | `"instant"` (default), `"1h"`, `"24h"`, `"7d"`                            |
| `userId`         | no       | Stable id of the person whose wallets must stay unlinked (`identity.md`, "Value by action"), hashed locally into the batch exclusion ID; needs `appNamespace` |
| `metadata`       | no       | `Record<string, string>` kept in the local record, never sent             |
| `signal`         | no       | `AbortSignal`; aborting after acceptance abandons the transfer            |
| `amountLamports` | no       | Deprecated and ignored: never validated, sent or stored. Do not pass it   |

The request carries no amount: the user's first transfer inside the range sets it.

`userId` keeps one user's own deposits from paying that same user. Pass it on every transfer: without
it nothing fails and the protection is off. One value per person, never per wallet or session,
passed exactly as stored. Changing it, `appNamespace` or `userIdSecret` starts a new id. Which value
to use: `identity.md`.

## `Transfer` (returned by `createTransfer`)

`transferId`, `depositAddress`, `minDepositLamports`, `maxDepositLamports`, `depositExpiresAtMs`
(epoch ms), `destination`, `payoutWindow`, `recoveryCode` (hex), `statusSecret` (hex), `metadata`,
`createdAtMs`. There is no `amountLamports`.

`minDepositLamports` and `maxDepositLamports` are the inclusive deposit range (1.5 and 100 SOL in
Beta): show them next to the address. The first single transfer inside the range, before
`depositExpiresAtMs`, sets the amount; anything else is not credited.

`TransferRecord` (from `listTransfers`): `{ transfer: Transfer without recoveryCode and statusSecret,
last: TransferUpdate | null, result: TransferResult | null }`. A record stored before open-amount
deposits reads as `minDepositLamports = maxDepositLamports =` its old amount.

## Progress and outcome

`TransferUpdate`: `{ transferId, phase: "awaiting_deposit" | "processing" | "refunding",
refundable: boolean, receivedLamports: number, paidLamports: number, payoutDeadlineMs: number |
null }`. `receivedLamports` is the gross credited deposit, `0` until a deposit is credited.
`refundable` is true only while a refund can be requested now. Instant payouts land in 1, 2 or 3 parts, so
`paidLamports` can grow before the outcome. `payoutDeadlineMs` stays `null` until liquidity is
reserved. A throwing `onUpdate` is ignored. Screens for each state: `status-and-recovery.md`.

`TransferResult`:

| `outcome`  | Fields                                                     | Meaning                                          |
| ---------- | ---------------------------------------------------------- | ------------------------------------------------ |
| `paid`     | `payouts: { signature, lamports }[]`, `receivedLamports`, `paidLamports`, `feeLamports` | Payout landed at the destination. `receivedLamports` is the gross credited deposit: credit your user from it or from `paidLamports`, never from an expected amount. `feeLamports` is the protocol fee only (`0` for new transfers), never the total cost |
| `refunded` | `signature: string \| null`, `refundedLamports`             | Returned to the deposit origin                   |
| `expired`  | none                                                       | No deposit inside the range credited before the deadline |
| `failed`   | none                                                       | Ended without payout or refund; keep the record  |

`WaitOptions`: `{ statusSecret?, onUpdate?, signal? }`. Aborting `signal` stops waiting, never the
transfer. Several waits on one transfer share one watcher.

## Refund types

`RefundOptions`: `{ recoveryCode? }`. `RefundByRecoveryCode`: `{ recoveryCode }`.
`RefundAccepted`: `{ transferId, amountLamports, tracked }`. `tracked: false` means the client has
no record: the outcome can only be checked on chain at the deposit origin.

## Constants

| Name                        | Value                     |
| --------------------------- | ------------------------- |
| `MIN_ENTRY_AMOUNT_LAMPORTS` | `1500000000` (1.5 SOL), inclusive deposit range |
| `MAX_ENTRY_AMOUNT_LAMPORTS` | `100000000000` (100 SOL), inclusive deposit range |
| `DEFAULT_IDLE_CLOSE_MS`     | `60000`                   |
| `DEFAULT_PERIODIC_CHECK_MS` | `300000`                  |
| `MAX_TRANSFERS_PER_SOCKET`  | `64`                      |
| `FILE_STORAGE_KEY_BYTES`    | `32` (from `/node`)       |

Types exported by `/transfer`: `ConnectOptions`, `ConnectionStatus`, `CreateTransferInput`,
`ListTransfersOptions`, `Network`, `Payout`, `PayoutWindow`, `RefundAccepted`,
`RefundByRecoveryCode`, `RefundOptions`, `Transfer`, `TransferClient`, `TransferOutcome`,
`TransferPhase`, `TransferRecord`, `TransferResult`, `TransferUpdate`, `WaitOptions`.

## Root helpers used by this skill

| Import from | What |
| --- | --- |
| `@invisible-labs/sdk` | `createSession`, `closeSession`, `attestation.current(session)`: the L2 attested-session check, no transfer |
| `@invisible-labs/sdk/presets` | `INVISIBLE_COORDINATOR_URL`: the coordinator URL of this build |

The root package also exports a low-level API (`/user`, `/lp`, `/events`, `/stats`, `/storage`). This
skill uses `/transfer`, `/node`, the error classes and the L2 helpers only. The low-level names of
same-user exclusion (`payoutPolicy.batchExclusionId`, `deriveBatchExclusionId`) are explained in
`identity.md`.
