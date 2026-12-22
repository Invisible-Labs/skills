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
binary. What "approved" means depends on the installed SDK. Tell the cases apart with line 8 of
`environment-check.md`: search the installed `node_modules/@invisible-labs/sdk/dist/*.d.ts` for
`strictReleasePin` (present from 0.4.0, `facts.json` `compatibleCoordinatorList.minSdkVersion`).

| | SDK 0.3.0 (no `strictReleasePin` in the types) | SDK 0.4.0 and later, default (`strictReleasePin: false`) | SDK 0.4.0 and later, strict (`strictReleasePin: true`) |
| --- | --- | --- | --- |
| Accepted coordinator | Only the release built into this SDK | The built-in release, or one on the [public list](https://docs.invisible.exchange/docs/sdk/compatibility#compatible-coordinators) for the same network, MRTD and runtime profile | Only the release built into this SDK |
| After a coordinator update | The app refuses to connect until you update the SDK | Keeps working once Invisible lists the release | The app refuses to connect until you update the SDK |
| Error for a coordinator it does not accept | `AttestationError` `NOISE_BINDING_MISMATCH` (sometimes `MRTD_MISMATCH`, `RUNTIME_MEASUREMENTS_MISMATCH`) | `AttestationError` `COORDINATOR_NOT_LISTED`; `RELEASE_LIST_UNAVAILABLE` if the list cannot be read | `AttestationError` `NOISE_BINDING_MISMATCH` |
| Extra request | None | One HTTPS `GET` to `https://docs.invisible.exchange`, only when the coordinator is not the built-in release | None |

### Default: keep `strictReleasePin` at `false`

Recommend the default to every integration. With `strictReleasePin: true`, every coordinator update
makes the app refuse to connect until you install the SDK release built for it. Choose strict only
if the developer wants to review each coordinator release before the app accepts it and accepts
that downtime; ask before setting it.

- **How the default works.** The full attestation runs first, unchanged (hardware quote,
  measurements, session binding). Only then, if the binary is not the built-in one, the SDK reads
  the list at `https://docs.invisible.exchange/sdk-manifests/compatible-coordinators.v0.json`
  (address built into the SDK) and requires the binary there for the same network, MRTD and runtime
  profile. The list never replaces or relaxes attestation, and it is not a signed manifest: it is as
  trustworthy as the docs site. Details:
  [Compatible coordinators](https://docs.invisible.exchange/docs/sdk/compatibility#compatible-coordinators).
- **Both APIs take the option.** `strictReleasePin` exists on root `createSession` and on `/transfer`
  `connect`; on `connect` it applies to every socket the client opens, reconnections included.
- **`COORDINATOR_NOT_LISTED`**: the coordinator is neither the built-in release nor on the list.
  Fail closed: "temporarily unavailable", alert the operator, update `@invisible-labs/sdk` to the
  version the [SDK changelog](https://docs.invisible.exchange/docs/sdk/changelog) names.
- **`RELEASE_LIST_UNAVAILABLE`**: the list could not be read in 5 seconds, or its content is not
  valid. Fail closed, retry later (not in a loop). In a browser with a Content Security Policy, add
  `https://docs.invisible.exchange` to `connect-src` (`browser-lifecycle.md`): without it, the app
  works until the first coordinator update, then fails with this code.
- **Never fall back.** The SDK refuses an unlisted coordinator when the list cannot be read; do not
  work around it (no proxy rewriting the list, no switch to another coordinator URL).
- An accepted release is remembered in memory for 10 minutes, so reconnections do not repeat the
  request.

### SDK 0.3.0

- When a new coordinator is deployed, apps on 0.3.0 stop connecting until they update. Update to
  0.4.0 or later to get the compatible list.
- Follow the SDK changelog to learn about a release (the version behind npm `latest` moves with
  it; still install by exact version). Keep the upgrade short: bump the exact version, run L0 to
  L2, redeploy.
- Browsers: ship the new bundle and do not let clients keep a cached old one.

Release check for a `/transfer` app (root session, no slot, no funds; the same session as L2). Call
it at startup or on a schedule. The code names exist from 0.4.0; on 0.3.0 alert on any
`AttestationError`.

```ts
import { closeSession, createSession, isInvisibleError } from "@invisible-labs/sdk";
import { INVISIBLE_COORDINATOR_URL } from "@invisible-labs/sdk/presets";

const UPDATE_SDK_CODE = "COORDINATOR_NOT_LISTED";
const LIST_UNREADABLE_CODE = "RELEASE_LIST_UNAVAILABLE";

export async function checkCoordinatorRelease(alertOperator: (text: string) => void): Promise<void> {
  try {
    const session = await createSession({ coordinatorUrl: INVISIBLE_COORDINATOR_URL });
    closeSession(session);
  } catch (error) {
    if (isInvisibleError(error) && error.code === UPDATE_SDK_CODE) {
      alertOperator("Invisible runs a coordinator this SDK does not accept: update @invisible-labs/sdk");
      return;
    }
    if (isInvisibleError(error) && error.code === LIST_UNREADABLE_CODE) {
      alertOperator("Invisible compatible coordinator list unreadable: retry later, check connect-src");
      return;
    }
    throw error;
  }
}
```

### All cases

- Exact version and lockfile still apply: the installed SDK decides which built-in release and which
  list address your app trusts.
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
