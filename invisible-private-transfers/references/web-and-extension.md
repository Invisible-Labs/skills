# Browser page and Chrome extension

Read when the transfer runs in a web page (React, Vite, Next.js client component) or an extension.

Complete example: [`web-app/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/web-app) (React, Wallet Standard deposit, Solana Pay QR,
Recovery Code panel, resume after reload).

## Client

```ts
import { connect } from "@invisible-labs/sdk/transfer";

// Once per page, outside React render. No socket opens before the first call.
const clientPromise = connect({ network: "mainnet", clientPersistence: true });
```

- `clientPersistence: true` keeps records in `localStorage` (page) or `chrome.storage.local`
  (extension), so a reload resumes open transfers. This storage is readable by any script of the
  origin: it is not a vault. For stronger needs pass your own encrypting `StorageAdapter`.
- Never import `@invisible-labs/sdk/node` in browser code. Never ship `userIdSecret` in a bundle;
  same-user exclusion with a secret belongs to a backend.
- Next.js or SSR: create the client only in the browser (inside `useEffect` or a client-only
  module), never during server render.

## Flow in the UI

1. Validate the amount as text with BigInt (see SKILL.md `solToLamports`); show the 1.5 to 100 SOL
   range from the exported constants.
2. `createTransfer`, then show: exact amount (lamports to SOL string, no float), `depositAddress`,
   "send before" = `Date.now() + depositWindowRemainingMs(depositExpiresAtMs)`.
3. Show the Recovery Code right away with Copy and Download buttons, and a sentence: it lets the
   user refund to the sending wallet if the page loses its data, until the payout starts. It is shown
   once: `listTransfers` never returns it, so it is gone after a reload. Never `console.log` it.
4. `waitForTransfer(..., { onUpdate })` to update the phase; on load, resume every record from
   `listTransfers` whose `result` is null.
5. Hide the pay button and QR code when `depositWindowRemainingMs(...)` reaches 0.

## Paying the deposit from a wallet

The user signs in their own wallet; your code only builds the request.

- Wallet Standard or wallet adapter: a single `SystemProgram.transfer` of exactly
  `amountLamports` to `depositAddress`. Build it with the RPC of the same network as the wallet,
  otherwise simulation fails (unknown blockhash).
- Solana Pay QR: `solana:${depositAddress}?amount=${exactSol}&label=...`, amount from lamports with
  at most 9 decimals, no leading `+`, no scientific notation. No `reference`, no `memo`.
- Never ask for a seed phrase or private key, never build a page that holds one.

## Content Security Policy

The SDK opens a WebSocket to the coordinator (`wss://`) and fetches attestation signing keys from
Microsoft Azure Attestation over HTTPS. A strict CSP must allow both in `connect-src`; find the exact
hosts in the browser network tab or the SDK docs, do not guess.

## Bundle

The SDK pulls a FROST WASM runtime chunk (about 400 KB minified) during a transfer. Lazy-load the
transfer screen if first paint matters.

## Extension

- Run the client in the service worker or an extension page; `clientPersistence: true` uses
  `chrome.storage.local` and never falls back to page storage.
- A service worker can be stopped by the browser: on wake-up, `listTransfers` and resume.
