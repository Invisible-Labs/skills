# Agent workflow: from first command to "done"

For a coding agent integrating Invisible in a developer's project. Three stages, each with the
commands to run and what to tell the developer. This skill ships no script: every command is a
standard tool or the project's own. Proof levels
L0 to L4 are defined in `releases-and-testing.md`; known traps in `pitfalls.md`.

Why a workflow: an Invisible integration moves real SOL on Mainnet, cannot be tested on a test
network, and its worst bugs are silent (a missing `userId`, a second payment, a logged Recovery
Code). A green typecheck proves none of them. So every claim you report carries the level at which
it was proven, and anything not run is reported as not run.

## Stage 1: before writing code

1. Install the exact SDK version of `facts.json` and run the environment check of
   `environment-check.md` (offline, no socket), in every package that imports the SDK (a monorepo
   with a web app and a server: both).

   ```bash
   npm install --save-exact @invisible-labs/sdk@<facts.json sdk.version>
   npm ls @invisible-labs/sdk
   node -v
   ```

   Fix every `FAIL` first (the table gives the fix); fix or explain every `WARN`. Note line 8,
   coordinator releases: it says whether a coordinator release will force an SDK update
   (`releases-and-testing.md`).
2. Ask the developer what is not stated. Do not guess any of these:
   - host (decision tree in `SKILL.md`), and single or multi user. A web app with a backend
     creates every transfer on the server (`identity.md`, "One app, one derivation");
   - the action (`recipes.md`) and who pays the deposit: the user's wallet or the app's treasury;
   - the `userId` source (`identity.md`). It can never change after the first production transfer;
   - where secrets live (`userIdSecret`, storage key).
3. Read the matching example and the references for the host and the action.
4. Tell the developer the plan in five lines: host, persistence, `userId` source, screens, and what
   you will and will not be able to prove without funds.

## Stage 2: while coding

Put the three SDK calls behind your own interface from the first commit
(`releases-and-testing.md`, "Fake at your boundary"): every lifecycle check below depends on it.

Rules to keep in mind while coding, each with its reason:

- **Unknown is not failed.** A timeout, a lost response or a closed tab during `createTransfer`, a
  wallet send or `refundTransfer` has an unknown outcome. Read the state first (`listTransfers`,
  the phase, the signature status), then decide. Reason: answering an unknown outcome with a new
  transfer or a new payment is how funds are sent twice.
- **A transaction succeeded only when `err` is `null`** (`getSignatureStatuses`,
  `getSignaturesForAddress`) or `meta.err` is `null` (`getTransaction`, with
  `maxSupportedTransactionVersion: 0`). A `null` status or a `null` transaction means "not seen
  yet": retry later, never "failed", never "done". Reason: a wallet returns a signature for
  transactions that later fail.
- **`phase` and `outcome` are closed unions:** exhaustive `switch` ending in `assertNever`
  (`status-and-recovery.md`). A terminal outcome wins over an older phase. Reason: a state without
  a screen is a spinner that never ends.
- **Domain values are named constants in one config** (network, RPC URL, payout windows, storage
  keys, `appNamespace`). Reason: a second copy of `appNamespace` that drifts starts new user IDs.
- **Never log a record joining the user, the `depositAddress` and the `destination`.** Log the
  `transferId` and error codes. Reason: that one log line is the link the product removes.

After each meaningful change:

```bash
npx tsc --noEmit                                   # the project's own strict typecheck
```

Then go through `review-checklist.md` with your own search: a secret name in a log call, float
lamport math, wrong entry points, a Solana Pay `reference`, `memo` or `amount`, a hardcoded deposit
window, `/node` or `userIdSecret` in browser files, `createTransfer` without `userId`, a network
other than Mainnet, an unpinned SDK, `normalizeError` shown to users. A search cannot see a secret
reaching a log through a variable, a possible second payment, ownership checks, CSP, timing or
concurrency. A clean pass is a review aid, never a proof.

## Stage 3: before saying "done"

Run in this order. Stop and report at the first level you cannot run.

| Level | Command or action | Passes when |
| --- | --- | --- |
| L0 | Environment check, `environment-check.md` | 0 `FAIL`; every `WARN` fixed or explained |
| L0 | `npx tsc --noEmit` | exit 0 |
| L0 | Review checklist, `review-checklist.md` | 0 `FAIL`; every `WARN` read and explained |
| L0 | Browser app: build it with `USER_ID_SECRET` and the storage key set to recognizable canary values, then `grep -rlE "<canary 1>\|<canary 2>\|fileStorage" <build dir>` | no file listed |
| L1 | The project's test runner (`npm test`) against the fake of your boundary | the checklist below, column L1; the core lines at least |
| L2 | The L2 snippet of `releases-and-testing.md` (SDK `createSession`, `attestation.current`, `closeSession`), run with the project's installed SDK from the real host (server, CI runner, container) | prints `attested: true`, no `AttestationError` or `TransportError` |
| L2 | Only if the browser imports the SDK: the L2 snippet in a temporary page or route served with the production CSP headers, removed afterwards | attested, and no CSP violation in the console |
| L3 | One unfunded transfer, by hand, only with the developer's go | `releases-and-testing.md`, "L3" |
| L4 | One funded transfer, only with the developer's explicit OK and funds | `releases-and-testing.md`, "L4" |

L2 opens a connection to the Mainnet coordinator: no transfer, no slot, no funds. Never run L3 or
L4 in CI or in a loop.

### Acceptance checklist

Each line names how to prove it. Mark every line pass, fail, not run or not applicable, one by
one, in the report. "Fake" means your own boundary fake, scripted to that state. A line marked L3
can also be checked during L4.

- **Core, never skipped:** 3, 4, 5, 7, 8, 13, 21. They cover the silent failures: missing
  `userId`, raw errors, double payment, another user's transfer, leaked secrets.
- Lines 19 and 23 apply only when the browser imports the SDK. When the server creates the
  transfers, keep the SDK out of the browser bundle and mark them not applicable.
- "By hand" lines need a person: report them as not run and ask the developer to do them.

| # | What must be true | How to prove it | Level |
| --- | --- | --- | --- |
| 1 | No amount is asked before `createTransfer` and none is passed to it. Where your app builds the wallet payment: amounts with `,`, too many decimals, below 1.5 or above 100 SOL are refused with a sentence | Assert the fake's `create` input has no `amountLamports`; unit test of your SOL parser and pay form | L1 |
| 2 | An invalid destination is refused with a sentence, before any transfer is created | Call the real `createTransfer` with it: it rejects offline with `PolicyValidationError` `INVALID_DESTINATION_ADDRESS`, and `client.connection` is still `"idle"` | L1 |
| 3 | Every `createTransfer` passes the user's `userId`; a server refuses to start with a short `userIdSecret` | Test that your create function throws without a user; start the server with a 10-byte secret | L1 |
| 4 | Two users never get the same `userId`, one user never gets two | Test your `userId` source with two accounts, two sessions of one account, a sign-out and back | L1 |
| 5 | No code, lamport value or raw error reaches the user | Throw each `FAKE_ERRORS` entry from the fake; assert the rendered text is one of your text-table sentences and contains no `[` and no error code | L1 |
| 6 | Deposit screen shows the range (from `minDepositLamports` / `maxDepositLamports`), the address, the send-before time and the one-transfer rule; once credited, the amount received; Pay and QR hide at zero | Fake a transfer whose `depositExpiresAtMs` is 4 minutes away | L1 |
| 7 | One payment only: a double click opens one wallet request; after a reload Pay and QR stay hidden | Test the guard of `deposit.md`: click twice, then reload with the stored mark | L1 |
| 8 | A failed deposit (`err` not null) allows paying again; a `null` status does not; RPC down hides Pay | Stub the signature status with each of the three values | L1 |
| 9 | Recovery Code shown once with Copy or Download, absent from logs and URLs | In a test, spy on `console.*` and your logger and record every URL your router or `fetch` receives during one fake run; search them for the code | L1 |
| 10 | Every phase and outcome has a screen; a partial payout never shows "paid" before the outcome; `paid` shows and credits `receivedLamports` / `paidLamports`, never an expected amount | Script the fake: `processing` with a growing `paidLamports`, then each outcome | L1 |
| 11 | Waiting with `payoutDeadlineMs: null` shows progress, not an error; refund button only while `refundable` | Script a long `processing` with `refundable` going `true` then `false` | L1 |
| 12 | Capacity full, busy and paused each show their sentence and back off; paused only when `/version` says so | Throw `FAKE_ERRORS.full` and `.busy`; stub `/version` as paused, running, unreachable | L1 |
| 13 | Multi-user: a user sees and refunds only their own transfers | Request another user's `transferId` with user B's session: refused | L1 |
| 14 | The Recovery Code form works with no local data | Clear storage, submit a code against the fake; a malformed code shows a sentence | L1 |
| 15 | Network drop, sleep, hidden tab: status resumes, nothing created twice. Second tab: one state, no second Pay | Abort and restart your watcher in a test. Second tab: by hand, by the developer | L1, by hand |
| 16 | Storage denied or full: clear message, Recovery Code still shown | Make your storage adapter throw `StorageError` | L1 |
| 17 | The real host reaches an attested session | The L2 snippet on that host | L2 |
| 18 | An attestation failure blocks Send with a sentence; no bypass, no loop | Throw `FAKE_ERRORS.oldSdk`; read the code path for a retry loop | L1 |
| 19 | Browser: the page loads the SDK under the production CSP | L2 snippet in the page, console free of CSP violations | L2 |
| 20 | Solana Pay link is the address only: no `amount`, `reference` or `memo`; no banned privacy word in the UI | `review-checklist.md` for the link; `grep -rniE "anonymous\|untraceable" <src dir>` and the wording list of `privacy.md` for the text | L0 |
| 21 | Logs of one full run hold no `statusSecret`, no Recovery Code, no deposit address next to a destination | Same spy as line 9: search the captured output for the fake's `statusSecret`, `recoveryCode` and `depositAddress` values | L1 |
| 22 | One real `createTransfer` resolves, the screen is right, and an unpaid transfer ends `expired` with "Nothing was sent" | L3, by hand | L3 |
| 23 | Browser: the transfer WebAssembly loads under the production CSP | L3 in the browser, console free of CSP violations | L3 |
| 24 | A paid transfer ends `paid`; `receivedLamports` equals the amount sent; each payout signature has `err === null`; their sum equals `paidLamports` | L4 | L4 |
| 25 | Refund race: a refund clicked while the payout locks shows "cannot be refunded now", then the real outcome | Throw `FAKE_ERRORS.refundRefused`, then script `paid` | L1 |

### Report to the developer

Send this, filled in. Never write "works" or "verified" without the level.

```text
Invisible integration: <host>, <action>, SDK <version>

Done
- <what was built, by screen or route>

Proven
- L0: environment <n> ok / 0 FAIL / <n> WARN (<each explained>); tsc exit 0; review 0 FAIL, <n> WARN (<each explained>)
- L1: acceptance lines, one status each: 1 pass, 2 pass, ... (<test command>)
- L2: attested session from <host> in <ms> ms; browser under production CSP: <pass / not run>

Not proven
- L3 unfunded transfer: not run (needs your go; holds a shared slot up to about 15 minutes)
- L4 funded transfer: not run (needs your explicit OK and at least 1.5 SOL)
- <acceptance lines not run, each with the reason>

Decisions you must confirm
- userId source: <source>. It can never change after the first production transfer.
- appNamespace: <value>. Same.
- Secrets: <where userIdSecret and the storage key live>

Open risks
- <anything from pitfalls.md that applies and is not covered>
```
