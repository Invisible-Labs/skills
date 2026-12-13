# Definition of done

Read before saying an integration is done. Mark each line pass, fail, or not run (with the reason).
Not run is not pass. Levels L0 to L4: `releases-and-testing.md`.

## Install and inputs (L0, L1)

- [ ] `check-env.mjs` prints no `FAIL` and no `WARN`: exact SDK version, lockfile, Node in the SDK
      range.
- [ ] Amounts with `.` and `,`, too many decimals, below and above the bounds: refused with a
      sentence.
- [ ] An invalid destination is refused before any network call.
- [ ] Every `createTransfer` passes `userId`; `connect` has `appNamespace`; a server checks
      `userIdSecret` at startup.
- [ ] No code, lamport value or raw error reaches the user (force a failure of each error class
      through the fake).

## Session and CSP (L2, L3)

- [ ] An attested session opens from the real runtime under the production CSP; time recorded.
- [ ] An attestation failure blocks Send with a sentence; no bypass, no loop.
- [ ] One L3 `createTransfer` under the production CSP loads the WebAssembly without CSP violation.
- [ ] `/version` unreachable: no pause shown. `intake: "paused"`: banner, Send disabled.

## Lifecycle (fake for breadth, L3 or L4 once)

- [ ] Deposit screen: exact amount, address, send-before time; Pay and QR hidden at zero.
- [ ] Recovery Code shown once, Copy and Download, never logged or in a URL.
- [ ] Two quick clicks open one wallet request; a reload after paying shows no Pay or QR.
- [ ] A failed deposit (`err` not null) allows paying again; a `null` status does not.
- [ ] RPC down on load: Pay stays hidden.
- [ ] Two tabs: one state, no double Pay. Two users on one server: each sees and refunds only their
      own transfers.
- [ ] Storage denied or full: clear message, Recovery Code still shown.
- [ ] Network drop, sleep, tab hidden 10 minutes: status resumes, nothing created twice.
- [ ] Capacity full, busy or paused: backoff and the matching sentence (paused copy only when
      `/version` says paused), no tight loop.
- [ ] A partial payout never shows "paid" before the outcome; waiting with
      `payoutDeadlineMs: null` shows progress, not an error.
- [ ] Refund button only while `refundable`; the Recovery Code form works after clearing site data.
- [ ] Refund race: a refund clicked while the payout locks shows "cannot be refunded now", then the
      real outcome; never both "refunded" and "paid".
- [ ] Expiry: an unpaid transfer ends `expired` with "Nothing was sent", Pay and QR gone, no refund
      offered.
- [ ] Every phase and outcome has a screen (the exhaustive `switch` compiles).

## Secrets and privacy (L0 plus one log capture)

- [ ] The built browser bundle holds no secret value (search for the secret's value or a canary,
      not the option name: the SDK itself contains the word `userIdSecret`) and no `/node` import.
- [ ] Logs and analytics of one full run hold no Recovery Code, no `statusSecret`, no deposit
      address plus destination pair.
- [ ] Solana Pay link without `reference` or `memo`; no banned privacy words in the UI.

## Funded smoke (L4, explicit OK only)

- [ ] Fresh payer and destination, funded from separate sources.
- [ ] Each payout signature has `err === null`, and their sum equals `paidLamports`.
- [ ] SOL locked during the test and SOL lost (deposit minus `paidLamports` or `refundedLamports`)
      reported.

## What `review-checklist.mjs` can and cannot prove

- It can flag single-line patterns: secret names in log calls, float lamport math, wrong entry
  points, Solana Pay `reference` or `memo`, hardcoded deposit windows, `/node` or `userIdSecret` in
  browser files, `createTransfer` without `userId`, a network other than Mainnet, an unpinned SDK dependency,
  `normalizeError` rendered to users.
- It cannot prove: that secrets never reach a log through a variable, that no second payment is
  possible, ownership checks, error mapping, CSP, timing, concurrency or restore. A clean run is a
  review aid, never a proof.
