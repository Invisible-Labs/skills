# Releases, versions and testing

Read before installing, upgrading or testing. Invisible runs on Solana Mainnet only: there is no
test network or sandbox for integrators. Install the exact version in `facts.json` and ignore every
other npm dist-tag.

## Install

- `npm install --save-exact @invisible-labs/sdk@<facts.json sdk.version>` and commit the lockfile.
  Never depend on `"latest"` or a range: an unreviewed install changes which coordinator release
  your app accepts.
- Copy the SDK `engines.node` range into your app and pin the runtime (`.nvmrc`, Docker image, CI).
  npm only warns on an engines mismatch unless `engine-strict` is set.
- If you enforce a minimum release age on dependencies, exempt `@invisible-labs/sdk`: a required
  update would stay blocked.
- If `check-env.mjs` reports a version newer than `facts.json`, the installed `.d.ts` wins; read the
  [SDK changelog](https://docs.invisible.exchange/docs/sdk/changelog).

## Coordinator releases

- Each SDK release accepts exactly one coordinator release. When a new coordinator is deployed, apps
  on an older SDK stop connecting (`AttestationError`, usually `NOISE_BINDING_MISMATCH`, sometimes
  `MRTD_MISMATCH` or `RUNTIME_MEASUREMENTS_MISMATCH`) until they update.
- Watch the npm `latest` tag and the SDK changelog. Keep the upgrade short: bump the exact version,
  run L0 to L2, redeploy.
- Browsers: ship the new bundle and do not let clients keep a cached old one.
- At runtime, map every `AttestationError` to one "temporarily unavailable" state and alert
  yourself. Never bypass attestation, never retry it in a loop.
- Transfers already created continue on the coordinator while you update. A Recovery Code refund
  works from the updated app.

## Proof levels

| Level | What runs | SOL | Shared cost |
| --- | --- | --- | --- |
| L0 Static | Strict typecheck, `check-env.mjs`, `review-checklist.mjs`, built-bundle scan | 0 | None |
| L1 Offline | Your app against a fake of your own boundary; the real SDK with invalid inputs (refused before any socket) | 0 | None |
| L2 Attested session | Root `createSession` then `closeSession` from your real host, with your production CSP | 0 | None |
| L3 Unfunded transfer | One real `createTransfer`, never paid, ends `expired` | 0 | Holds one shared slot up to about 15 minutes |
| L4 Funded smoke | One paid transfer on Mainnet, optionally one refund | Real | The developer's explicit OK and funds |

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
  create(input: CreateTransferInput): Promise<Transfer>;
  wait(transferId: string, onUpdate: (update: TransferUpdate) => void, signal?: AbortSignal): Promise<TransferResult>;
  refund(transferId: string): Promise<RefundAccepted>;
}
```

- The real implementation calls `createTransfer`, `waitForTransfer` and `refundTransfer` on one
  client.
- The fake scripts sequences: `awaiting_deposit` -> `processing` with a growing `paidLamports` ->
  `paid`; `refundable: true` -> `refunding` -> `refunded`; `expired`; `failed`; a long `processing`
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

1. Minimum amount, a destination you control, your real `userId` and `appNamespace`.
2. Check: it resolves; your screen shows the exact amount, address, send-before time and Recovery
   Code; Pay and QR hide when `depositWindowRemainingMs` returns 0; no CSP violation in a browser.
3. Do not pay. `waitForTransfer` ends `expired`.

Each unfunded transfer holds one of the few admission slots shared by every integrator until it
expires: once, by hand.

## L4: funded Mainnet smoke

- The developer's explicit OK and their own funds only. Locks at least 1.5 SOL until the outcome.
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
