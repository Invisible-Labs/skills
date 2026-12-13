# Engineering rules before shipping

Engineering rules for integrators. Read before shipping and when reviewing an integration. Checklist
form: `acceptance.md`.

## 1. Privacy claims: three levels, never merged

- **Visible entry.** The deposit (sender, amount, time) is public. A refund is public too and is
  linked to the deposit.
- **Exit without a direct link.** A heuristic, not proof. Amount, timing, destination reuse, pool
  size and your own data can still link a deposit to a payout.
- **Cryptographic guarantees.** Only that the SDK verifies the coordinator attestation and binds an
  encrypted session to it, and that a Recovery Code can only refund to the deposit origin. No
  cryptographic guarantee covers unlinkability.
- Operational privacy (your logs, database, analytics) is yours. Banned words and wording:
  `privacy.md`.

## 2. Reading the chain

- A transaction succeeded only when `err` (`getSignatureStatuses`, `getSignaturesForAddress`) or
  `meta.err` (`getTransaction`) is `null`.
- `getTransaction` returning `null`, or a `null` signature status, means "not seen yet": retry
  later. Never "failed", never "processed".
- Pass `maxSupportedTransactionVersion: 0` to `getTransaction`.
- The SDK reports the transfer state: prefer `waitForTransfer` over your own chain parsing for the
  transfer itself.

## 3. Unknown is not failed

- A timeout, lost response or closed tab during `createTransfer`, a wallet send or `refundTransfer`
  is an unknown outcome. Never answer it with a new transfer or a new payment: read the state first
  (`listTransfers`, the phase, the signature status).
- The SDK has no idempotency key: deduplicate retried requests yourself (webhook redelivery, HTTP
  retry, double click).

## 4. Errors

- Branch on `error.code` and `error.coordinatorCode`, map them to the sentences of `user-copy.md`,
  and use one generic sentence for anything else.
- Never render a raw error (`[object Object]`, `${error}`, `JSON.stringify(error)`, a stack) or
  `normalizeError(error)`: it carries codes and lamports and can repeat the user's input, such as
  the destination address.
- For logs, prefer `error.code`; `normalizeError` only in logs you control.

## 5. Secrets and logs

- Never log, put in a URL, or send to analytics: `recoveryCode`, `statusSecret`, `userIdSecret`, the
  storage `encryptionKey`, or a whole `Transfer` object.
- Never log a record joining the user, the `depositAddress` and the `destination`. Log the
  `transferId` and error codes.
- `userIdSecret`, storage keys and `@invisible-labs/sdk/node` never ship in a browser bundle: scan
  the built bundle for the secret values (or a canary), not for the option names.
- Never ask for a private key or seed phrase. Serve pages over HTTPS.

## 6. Amounts

- SDK amounts are integer lamports as a safe-integer `number`, not `bigint`. Parse and format SOL
  strings with BigInt; never floats (`parseFloat(x) * 1e9`).
- Bounds from `MIN_ENTRY_AMOUNT_LAMPORTS` and `MAX_ENTRY_AMOUNT_LAMPORTS`, never hardcoded.

## 7. States in types

- Treat `phase` and `outcome` as discriminated unions with an exhaustive `switch` and `assertNever`.
- A terminal outcome wins over an older phase.
- Domain values (network, RPC URL, payout windows, storage keys, app namespace) are named constants
  in one config, never repeated literals.

## 8. Dependencies

- Exact SDK version, committed lockfile, `npm ci` in CI and production. See
  `releases-and-testing.md`.

## 9. Proof before "done"

- State the claim: what must happen and what must not.
- Prove it on the real path (real host, real SDK build, Mainnet) at the levels of
  `releases-and-testing.md`.
- Try to break it: reload, second tab, network drop, expired window, storage denied, two users.
- One cold-start pass: clean profile, real wallet, no fakes. A spinner that never ends is a bug.
- A regex, a source-text check or a mock call count does not prove behavior.
- Anything not run is reported as not run, never as verified.
