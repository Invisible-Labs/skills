# Releases, versions and testing

Read before installing, upgrading or testing. What to run at each stage and what to report:
`agent-workflow.md`. Invisible runs on Solana Mainnet only: there is no
test network or sandbox for integrators. Install the exact version in `facts.json`, never by tag, and ignore every
other npm dist-tag.

## Install

- `npm install --save-exact @invisible-labs/sdk@<facts.json sdk.version>` and commit the lockfile.
  Never depend on `"latest"` or a range: an unreviewed install changes which coordinator release
  your app accepts.
- Copy the SDK `engines.node` range into your app and pin the runtime (`.nvmrc`, Docker image, CI).
  npm only warns on an engines mismatch unless `engine-strict` is set.
- If you enforce a minimum release age on dependencies, exempt `@invisible-labs/sdk`: a required
  update would stay blocked.
- Upgrade target: the version the SDK changelog names for the running coordinator. Update this
  skill first (`npx skills add Invisible-Labs/skills`): its `facts.json` then names that version.
- If the installed version is newer than `facts.json` (`environment-check.md`, line 3), the installed `.d.ts` wins; read the
  [SDK changelog](https://docs.invisible.exchange/docs/sdk/changelog).

## Coordinator releases

The SDK attests the coordinator before every session and accepts only an approved coordinator
binary. What "approved" means depends on the installed SDK. Tell the two cases apart with
line 8 of `environment-check.md`: search the installed
`node_modules/@invisible-labs/sdk/dist/*.d.ts` for `strictReleasePin`.

| | Pinned SDK (no `strictReleasePin` in the types; this is 0.3.0) | SDK with signed coordinator releases (`strictReleasePin` in the types) |
| --- | --- | --- |
| Accepted coordinator | Only the one release built into this SDK version | The built-in release, or a newer one that proves a release ticket signed by Invisible |
| After a coordinator release | The app stops connecting until you update the SDK | Keeps working with no update |
| When you must update | Every coordinator release | Only an announced breaking change (`SDK_OUTDATED`), or to get SDK fixes |
| Error for an unapproved coordinator | `AttestationError` `NOISE_BINDING_MISMATCH` (sometimes `MRTD_MISMATCH`, `RUNTIME_MEASUREMENTS_MISMATCH`) | `AttestationError` `RELEASE_NOT_APPROVED` |

The version that introduces signed coordinator releases is not recorded in this skill yet
(`facts.json` `signedCoordinatorReleases.minSdkVersion` is `null`): trust the installed types, not a
version number.

### Pinned SDK (0.3.0)

- When a new coordinator is deployed, apps on an older SDK stop connecting until they update.
- Follow the SDK changelog to learn about a release (the version behind npm `latest` moves with
  it; still install by exact version). Keep the upgrade short: bump the exact version, run L0 to
  L2, redeploy.
- Early alert on 0.3.0: run the L2 snippet below at startup or on a
  schedule and alert the operator on any `AttestationError`.
- Browsers: ship the new bundle and do not let clients keep a cached old one.

### SDK with signed coordinator releases

Only when `strictReleasePin` exists in the installed types. Nothing below exists in 0.3.0.

- **Default: no update for a coordinator release.** The full attestation runs first, unchanged
  (hardware quote, measurements, session binding). Only then, if the binary is not the built-in
  one, the SDK checks the coordinator's release ticket: a signature by Invisible, verified against
  public keys built into the SDK, naming that exact binary and its measurements, not expired, not
  withdrawn, not older than the SDK's floor. The ticket never replaces attestation.
- **`/transfer` `connect` follows this default and has no option for it.** `strictReleasePin` and
  `onReleaseTicketAccepted` are options of the root `createSession` only: never pass either to
  `connect` unless the installed `transfer.d.ts` lists it in `ConnectOptions`.
- **`RELEASE_NOT_APPROVED`**: the running coordinator is neither the built-in release nor signed for
  this SDK (no ticket, bad or expired ticket, withdrawn release, or a runtime without WebCrypto
  Ed25519). Fail closed: "temporarily unavailable", alert the operator, check for an SDK update.
  Never retry in a loop, never bypass.
- **`SDK_OUTDATED`**: the release is approved but requires a newer SDK for this feature
  (`minSdk.transfers` at session start, `minSdk.lp` when an LP client is created). The only fix is
  to update the SDK. For this code only, `error.message` may go to the operator alert: it names
  the required version and holds no user data. This is the announced breaking change: it is
  preceded by dated deprecations (below).
- **Deprecations.** A ticket lists `deprecations`: `{ surface, below, cutoff, message? }` means SDK
  versions below `below` stop working for `surface` from the UTC date `cutoff`. The SDK reports
  only those that apply to the installed version, through `onReleaseTicketAccepted`. Run the release
  check below at startup or daily and alert the operator: this is your warning before
  `SDK_OUTDATED`.
- **Strict mode: `strictReleasePin: true`** accepts only the built-in release, as a pinned SDK
  does. Choose it only if you review each coordinator release yourself before your app accepts it;
  the cost is an SDK update at every coordinator release, with downtime in between. In strict mode
  the error for a newer coordinator stays `NOISE_BINDING_MISMATCH`. Since `connect` has no strict
  option, a strict integration uses the root session API, not `/transfer`: stop and ask the
  developer before going that way.

Release check for a `/transfer` app (root session, no slot, no funds; the same session as L2).
**Does not compile on 0.3.0:** only for an SDK with signed coordinator releases.

```ts
import { closeSession, createSession, isInvisibleError, type AcceptedReleaseTicket } from "@invisible-labs/sdk";
import { INVISIBLE_COORDINATOR_URL } from "@invisible-labs/sdk/presets";

const RELEASE_BLOCKING_CODES = new Set(["RELEASE_NOT_APPROVED", "SDK_OUTDATED"]);

/** Requires an SDK with signed coordinator releases. Call at startup or once a day. */
export async function checkCoordinatorRelease(alertOperator: (text: string) => void): Promise<void> {
  const onReleaseTicketAccepted = (ticket: AcceptedReleaseTicket): void => {
    // Called only when the coordinator is newer than the release built into this SDK.
    for (const item of ticket.deprecations) {
      alertOperator(`Update @invisible-labs/sdk to ${item.below} or later before ${item.cutoff} (${item.surface})`);
    }
  };
  try {
    const session = await createSession({ coordinatorUrl: INVISIBLE_COORDINATOR_URL, onReleaseTicketAccepted });
    closeSession(session);
  } catch (error) {
    if (isInvisibleError(error) && RELEASE_BLOCKING_CODES.has(error.code)) {
      alertOperator(`Invisible is unavailable for this SDK version: ${error.code}`);
      return;
    }
    throw error;
  }
}
```

Strict variant: `createSession({ coordinatorUrl: INVISIBLE_COORDINATOR_URL, strictReleasePin: true })`.
It makes that one root session strict, not a `/transfer` client created with `connect`.

### Both cases

- Exact version and lockfile still apply: the installed SDK decides which releases and which
  signing keys your app trusts.
- At runtime, map every `AttestationError` to one "temporarily unavailable" state and alert
  yourself. Never bypass attestation, never retry it in a loop.
- Transfers already created continue on the coordinator while you update. A Recovery Code refund
  works from the updated app.

## Proof levels

| Level | What runs | Proves | Does not prove | SOL | Shared cost |
| --- | --- | --- | --- | --- | --- |
| L0 Static | Strict typecheck, `environment-check.md`, `review-checklist.md`, built-bundle scan | Right SDK build, types, no known bad pattern | Any behavior | 0 | None |
| L1 Offline | Your app against a fake of your own boundary; the real SDK with invalid inputs (refused before any socket) | Your screens, error text, guards and retries in every state | That the real service is reachable | 0 | None |
| L2 Attested session | Root `createSession` then `closeSession` (snippet below), from your real host with your production CSP | Network path, attestation, SDK and coordinator release match | That a transfer can be created | 0 | None |
| L3 Unfunded transfer | One real `createTransfer`, never paid, ends `expired` | Creation, the deposit screen with real values, the transfer WebAssembly under your CSP | Deposit detection, payout, refund | 0 | Holds one shared slot up to about 15 minutes |
| L4 Funded smoke | One paid transfer on Mainnet, optionally one refund | The whole path, once | Other amounts, load, rare states (use L1) | Real | The developer's explicit OK and funds |

- L2 is the recommended live check: it costs nothing and holds no slot.
- L3 runs once, by hand, with the developer's go, never in CI or a loop (it creates a real Mainnet
  transfer that holds a shared slot). L4 needs the developer's explicit OK and funds.

## Fake at your boundary, not inside the SDK

`TransferClient` is opaque: do not mock it or the SDK modules. Put the calls you use behind your own
interface and fake that.

```ts
import type {
  CreateTransferInput,
  RefundAccepted,
  Transfer,
  TransferResult,
  TransferUpdate,
} from "@invisible-labs/sdk/transfer";

export interface PrivateTransfers {
  /** `userId` is required here although the SDK leaves it optional: a missing one must not compile. */
  create(input: CreateTransferInput & { userId: string }): Promise<Transfer>;
  wait(transferId: string, onUpdate: (update: TransferUpdate) => void, signal?: AbortSignal): Promise<TransferResult>;
  refund(transferId: string): Promise<RefundAccepted>;
}
```

- The real implementation calls `createTransfer`, `waitForTransfer` and `refundTransfer` on one
  client.
- The fake scripts sequences: `awaiting_deposit` (`receivedLamports: 0`) -> `processing` with a
  credited `receivedLamports` and a growing `paidLamports` -> `paid`; a `Transfer` with
  `minDepositLamports` / `maxDepositLamports` and no amount; `refundable: true` -> `refunding` -> `refunded`; `expired`; `failed`; a long `processing`
  with `payoutDeadlineMs: null`.
- Throw real SDK errors from the fake to test your error-to-text mapping:

```ts
import { AttestationError, CommandError, PolicyValidationError } from "@invisible-labs/sdk";

export const FAKE_ERRORS = {
  full: new CommandError("REJECTED_RESOURCE_CAP", "capacity full"),
  busy: new CommandError("RETRYABLE_BUSY", "busy", { coordinatorCode: "ERR_PRESEAL_ADMISSION_BUSY" }),
  refundRefused: new CommandError("REJECTED_STATE", "refused", { coordinatorCode: "ERR_INTERNAL" }),
  badCode: new PolicyValidationError("INVALID_WITHDRAWAL_PLAN", "bad code"),
  oldSdk: new AttestationError("NOISE_BINDING_MISMATCH", "binding mismatch"),
} as const;
```

## L2: attested session, no slot

Run it with the project's installed SDK, inside your own code (a temporary file, route or page that
you remove afterwards), on Node, in a Worker or in a browser. The calls are the published SDK API:
[quickstart](https://docs.invisible.exchange/docs/sdk/quickstart).

```ts
import { attestation, closeSession, createSession } from "@invisible-labs/sdk";
import { INVISIBLE_COORDINATOR_URL } from "@invisible-labs/sdk/presets";

const startedAtMs = Date.now();
const session = await createSession({ coordinatorUrl: INVISIBLE_COORDINATOR_URL });
try {
  console.log("attested:", attestation.current(session) !== null, `${Date.now() - startedAtMs} ms`);
} finally {
  closeSession(session);
}
```

Proves outbound connectivity and attestation from your host. In a browser, also add
`import "@invisible-labs/sdk/transfer";` to the page: under your production CSP that proves the
schema validator loads. It does not load the FROST WebAssembly: only L3 does.

## L3: unfunded transfer

1. No amount, a destination you control, your real `userId` and `appNamespace`.
2. Check: it resolves; your screen shows the range (1.5 to 100 SOL), address, QR of the address
   only, send-before time and Recovery Code; Pay and QR hide when `depositWindowRemainingMs` returns 0; no CSP violation in a browser.
3. Do not pay. `waitForTransfer` ends `expired`.

Each unfunded transfer holds one of the few admission slots shared by every integrator until it
expires: once, by hand.

## L4: funded Mainnet smoke

- The developer's explicit OK and their own funds only. Locks at least 1.5 SOL until the outcome.
- Send one transfer inside the range (1.5 SOL keeps the cost low). Check that the `paid` result has
  `receivedLamports` equal to the amount sent and that your screen and accounting show it.
- Cost of a paid test: deposit minus `paidLamports`. The LP fee is 15 bps of the LP-funded part (at
  most 0.00225 SOL on 1.5 SOL), plus Solana network fees, plus your own deposit transaction fee.
- Cost of a refund test: deposit minus `refundedLamports`.
- Hygiene, or the test itself links the wallets:
  - a fresh paying wallet and a fresh destination, funded from separate sources; never one wallet
    that both funds and receives;
  - pay from a wallet you control, never an exchange account (a refund goes back to the payer);
  - pass the test user's `userId`, as in production;
  - if you also provide liquidity, your own provider capital can pay your test and link your
    provider wallet to the test destination: the SDK cannot exclude it.
- Record every signature and check each with `err === null`. A clean result is evidence for this run
  only.
