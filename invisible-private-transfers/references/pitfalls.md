# Pitfalls: symptom, cause, fix

Traps met while building and testing integrations with SDK 0.3.0. Read when something fails, and
once before shipping. Each entry says how it is known: **observed** (it happened in a run) or
**read in code** (seen in the SDK or in an integration, not triggered). Search this file by error
text.

## Install and startup

### `EvalError` on page load, although the CSP has `'wasm-unsafe-eval'` (observed)

- Symptom: the page dies at import, before `connect` runs: `Uncaught EvalError: Evaluating a string
  as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is
  not an allowed source of script`. Your own error handler sees nothing.
- Cause: the SDK compiles its message validators at module load with `new Function`. An SDK
  message mentions only `'wasm-unsafe-eval'`, which is not enough (observed with 0.3.0 and 0.4.0).
- Fix: `script-src 'self' 'unsafe-eval'` and the `connect-src` list of `browser-lifecycle.md`.
  Prove it with L2 in the page under the production CSP.

### Importing `/transfer` cannot be resolved, or `connect` says the build targets another network (observed)

- Symptom: `@invisible-labs/sdk/transfer` is missing, or `connect({ network: "devnet" })` throws
  `This SDK build targets mainnet. Install @invisible-labs/sdk@devnet to use devnet.`
- Cause: the npm `devnet` dist-tag is another build, without the `./transfer` and `./node` exports.
  The error message points to it; do not follow it.
- Fix: the exact version of `facts.json`, `network: "mainnet"`. The environment check (`environment-check.md`) catches both.

### A fresh install stops connecting, nothing changed in the code (read in code)

- Symptom: `AttestationError` after a deploy or a clean install.
- Cause: the dependency was `"latest"` or a range, with no committed lockfile. Each SDK version
  decides which coordinator releases it accepts, so an unreviewed install changes that silently.
- Fix: `npm install --save-exact`, commit the lockfile, `npm ci` in CI and production.

### npm prints `EBADENGINE` (read in code)

- Symptom: a warning at install, easy to miss. npm does not fail unless `engine-strict` is set.
- Cause: Node outside the SDK `engines` range (`facts.json`). A range such as `>=22.21` in your app
  also admits Node 23 and 25, which the SDK does not list. Behavior outside the range is untested.
- Fix: copy the SDK range into your `engines.node`, pin the runtime (`.nvmrc`, Docker image, CI).

### The server starts, then the first transfer throws `INVALID_PAYOUT_PLAN` (observed)

- Symptom: `PolicyValidationError` `INVALID_PAYOUT_PLAN`, `secret must be at least 32 bytes`, at the
  first `createTransfer` that passes a `userId`. `connect` accepted the secret.
- Cause: `connect` checks only that `userIdSecret` is a string. Length and whitespace are checked
  when the ID is derived. A trailing newline from a secrets file fails the same way.
- Fix: the startup check of `identity.md`.

### Everything looks fine until the first transfer (observed)

- Symptom: a blocked network or a failed attestation shows only when a user creates a transfer.
- Cause: `connect` opens no socket.
- Fix: run the L2 snippet of `releases-and-testing.md` (SDK `createSession`, then `closeSession`)
  on the host before shipping. For an early alert, run it at startup and alert on
  `AttestationError`.

### A script ends but the process stays alive (read in code)

- Symptom: a CLI or test hangs after its last line, about 60 seconds.
- Cause: the client keeps its connection for `idleCloseMs` (60 000 ms by default).
- Fix: `await close(client)` in `finally`.

### A missing export at build time (read in code)

- Symptom: `fileStorage`, an error class or `normalizeError` is not found in
  `@invisible-labs/sdk/transfer`.
- Cause: error classes and helpers come from the root `@invisible-labs/sdk`; `fileStorage` from
  `@invisible-labs/sdk/node`.
- Fix: correct the import. Never import `/node` in browser code.

### Cloudflare Worker: an old WebAssembly workaround is still in the code (observed)

- Symptom: a Worker copied from an older integration patches `WebAssembly.instantiate` or extracts
  the SDK's WebAssembly with a script.
- Cause: 0.3.0 and 0.4.0 ship a `workerd` build that Wrangler selects by itself. Without the
  workaround, attestation passed 3 times out of 3 under Wrangler with 0.3.0. The workaround
  depends on SDK internals and can break the build with a later SDK.
- Fix: remove it (`cloudflare-workers.md`). The environment check reports the `workerd` condition
  (`environment-check.md`, line 7).

## Identity

### No `userId`: no error, no protection (read in code)

- Symptom: none. The transfer works.
- Cause: `userId` is optional. Without it, same-user exclusion is off for that transfer.
- Fix: required in the type of your own boundary (`releases-and-testing.md`), checked in review
  (`identity.md`). The review search (`review-checklist.md`) finds only a file that calls
  `createTransfer` and never mentions `userId`: it cannot see a wrapped call.

### A fallback value for `userId` (read in code)

- Symptom: none. A Telegram bot used the chat id when `ctx.from` was missing: in a group, every
  member then shares one ID, and one person has several. Same result when it trusts `ctx.from` for
  an anonymous group admin: Telegram fills it with a fake sender user shared by all of them
  (`identity.md`).
- Cause: any fallback (`chat.id`, a session id, `"anonymous"`, the wallet address in a browser).
- Fix: no user, no transfer. Refuse with a sentence.

## Deposit

### The user pays twice (read in code)

- Symptom: after a reload, a double click, a second tab, or the QR plus the button, the same
  deposit is paid again. The second payment is not credited.
- Cause: "already paid" was kept in memory only, so Pay came back while the phase was still
  `awaiting_deposit`.
- Fix: the guard of `deposit.md`: a stored mark per `transferId` written before the wallet opens,
  Pay and QR hidden while a mark exists, fail closed when the chain cannot be read.

### "Deposit sent" shown for a transaction that failed (read in code)

- Symptom: the user sees success, the transfer stays `awaiting_deposit` and expires.
- Cause: the wallet returned a signature and the app took it as a deposit.
- Fix: success only when the signature status has `err === null`; `null` means not seen yet.

### The deposit is on chain but never credited (read in code)

- Symptom: no error; the phase stays `awaiting_deposit`.
- Cause, one of: the amount was outside the range (1.5 to 100 SOL); it was a second transfer; it
  arrived after the deadline; it was sent through a
  program (smart wallet, multisig, PDA) instead of a direct system transfer; the wallet was opened
  without rechecking `depositWindowRemainingMs`.
- Fix: `deposit.md`. Show the range from `transfer.minDepositLamports` /
  `transfer.maxDepositLamports`, ask for one transfer, recheck the window right before opening the
  wallet, pay from a regular wallet. Not credited funds stay on the deposit address: the Beta cannot
  return them.

### The app credits an amount the user did not send (read in code)

- Symptom: the account balance differs from what the user deposited.
- Cause: the app credited an amount it expected or typed in a form; the request carries no amount
  and the user's transfer sets it.
- Fix: credit from `receivedLamports` or `paidLamports` of the `paid` result, found by
  `transferId`.

## Status, errors, refunds

### The user sees `[INVALID_DESTINATION_ADDRESS] destination address must be ...` (observed)

- Symptom: codes in brackets, lamport bounds, or the user's own input on screen.
- Cause: `normalizeError(error)` or `error.message` rendered to the user. It returns
  `[CODE] message`, and the message can repeat the destination.
- Fix: `createErrorText` of `errors-and-recovery.md`; sentences from `user-copy.md`. Log
  `error.code` only.

### "Paid" shown too early (read in code)

- Symptom: the screen says paid while only part of the amount arrived.
- Cause: an instant payout can arrive in 1 to 3 parts, the later ones up to about a minute after
  the first. `paidLamports` grows during `processing`.
- Fix: "paid" only on the `paid` outcome.

### Every refund refusal looks the same (read in code)

- Symptom: `CommandError` `REJECTED_STATE` for a refund that is too late and for a transient
  failure alike.
- Fix: "cannot be refunded now", keep the button while `refundable` is `true`, allow one later
  retry. Never show "refund failed, funds lost".

### `INVALID_WITHDRAWAL_PLAN` for two different mistakes (observed)

- Symptom: `PolicyValidationError` `INVALID_WITHDRAWAL_PLAN`, for example `recoveryCode must be 64
  hex characters`.
- Cause: the same code covers a malformed Recovery Code and a bad `statusSecret`.
- Fix: choose the sentence from the call you made, not from the code alone.

## Capacity and releases

### `REJECTED_RESOURCE_CAP` during tests (read in code)

- Symptom: `CommandError` `REJECTED_RESOURCE_CAP`, `coordinatorCode` `ERR_ADMISSION_CAPACITY_FULL`.
- Cause: each created transfer holds one of the slots shared by every integrator until it ends, up
  to about 15 minutes when unpaid. A test loop, a CI job, or a page that creates a transfer before
  the wallet is connected uses them up, for you and for everyone else.
- Fix: create only when the payer is ready; never `createTransfer` in CI or a loop; back off.

### `RETRYABLE_BUSY` shown as "paused" (read in code)

- Symptom: `CommandError` `RETRYABLE_BUSY`, `coordinatorCode` `ERR_PRESEAL_ADMISSION_BUSY`, after
  about 20 seconds of internal retries.
- Cause: one code for three cases: busy, intake closed, safety pause.
- Fix: say "busy" unless `/version` reports `intake: "paused"` (`browser-lifecycle.md`). A failed
  `/version` read never shows a pause.

### `AttestationError` on every connection, suddenly (read in code)

- Symptom: `NOISE_BINDING_MISMATCH` (sometimes `MRTD_MISMATCH`, `RUNTIME_MEASUREMENTS_MISMATCH`),
  or, from SDK 0.4.0, `COORDINATOR_NOT_LISTED` or `RELEASE_LIST_UNAVAILABLE`.
- Cause: usually a coordinator release that the installed SDK does not accept (SDK 0.3.0, or
  `strictReleasePin: true`), or, in a browser, a CSP without `https://docs.invisible.exchange` in
  `connect-src`. The same codes also cover a real verification failure: never assume it is
  harmless.
- Fix: fail closed, alert the operator, update the SDK, keep `strictReleasePin` at `false`, fix the
  CSP (`releases-and-testing.md`). Browsers: make sure clients do not keep a cached old bundle.
