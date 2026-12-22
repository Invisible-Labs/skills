# Browser page (and why not a Chrome extension)

Read when the transfer runs in a web page (React, Vite, Next.js client component). Loading,
reconnect, pause and CSP: `browser-lifecycle.md`. Paying: `deposit.md`. Status and refund:
`status-and-recovery.md`.

Example to read (not to copy wholesale): [`web-app/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/web-app)
(React, Wallet Standard deposit, Solana Pay QR, Recovery Code panel, resume after reload). Where the
example and this skill differ, follow the skill: identity, double-payment guard, refund and Recovery
Code form, error mapping.

## Client

```ts
import { connect } from "@invisible-labs/sdk/transfer";

const APP_NAMESPACE = "your-app.example"; // never change it

// Once per page, outside React render. No socket opens before the first call.
export const clientPromise = connect({ network: "mainnet", appNamespace: APP_NAMESPACE, clientPersistence: true });
```

- `clientPersistence: true` keeps records in `localStorage`, so a reload resumes open transfers.
  This storage is readable by any script of the origin: it is not a vault. For stronger needs pass
  your own encrypting `StorageAdapter`.
- `userId` on every `createTransfer`: an unguessable ID issued by your backend, or the browser
  random ID (`identity.md`). With a backend that creates transfers, create them all there instead.
- Never import `@invisible-labs/sdk/node` in browser code. Never ship `userIdSecret` in a bundle.

## Flow in the UI

1. No amount before the transfer: the form asks the destination and the payout window only.
2. Connect the wallet first. Create the transfer only after the user confirms.
3. `createTransfer`, then show: `depositAddress`, the range from `minDepositLamports` /
   `maxDepositLamports` (lamports to SOL string, no float), "send before" =
   `Date.now() + depositWindowRemainingMs(depositExpiresAtMs)`, the one-transfer rule. A Pay button
   asks the amount to pay from the wallet then, checked in the range (`paymentLamports` in
   `deposit.md`).
4. Show the Recovery Code right away with Copy and Download buttons and one sentence on what it does.
   It is shown once: `listTransfers` never returns it, so it is gone after a reload. Never
   `console.log` it.
5. Pay button and QR with the double-payment guard of `deposit.md`; hide both when
   `depositWindowRemainingMs(...)` reaches 0 or a payment started.
6. `waitForTransfer(..., { onUpdate })` drives the status (`status-and-recovery.md`); on load, resume
   every record from `listTransfers` whose `result` is null.
7. Refund button while `refundable`, and a Recovery Code form reachable from the start page.

## Bundle

The SDK pulls a FROST WebAssembly runtime chunk (about 400 KB minified) during a transfer.
Lazy-load the transfer screen if first paint matters.

## Chrome extension

Not supported as of SDK 0.3.0. The SDK needs `'unsafe-eval'` (`browser-lifecycle.md`), which
Manifest V3 extension pages and service workers forbid. Run transfers in a backend and let the
extension call it; never ship a key or `userIdSecret` in the extension.
