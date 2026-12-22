# Browser lifecycle: loading, connection, pause, CSP

Read when the transfer runs in a web page. Values checked against SDK 0.3.0; the CSP and the
constants rechecked against 0.4.0.

## What the SDK does by itself

- `connect` opens no socket. The first `createTransfer` or `waitForTransfer` opens an attested
  WebSocket: typically about 2 s, indicative only, not a guarantee.
- It reconnects with backoff (1 to 30 s), re-attests every time, and never falls back to an
  unattested channel. After 3 attestation failures in a row, `waitForTransfer` rejects.
- The coordinator pings the socket: no keepalive code is needed.
- `onConnectionChange` reports `idle`, `connecting`, `open`, `reconnecting`, `closed`.
- It has no page-lifecycle listeners and its backoff timers cannot be woken up early.

## Loading

1. Lazy-load the transfer screen: the SDK pulls a FROST WebAssembly runtime (about 400 KB) during a
   transfer.
2. One client per page, created outside render (a module-level promise):
   `connect({ network: "mainnet", appNamespace, clientPersistence: true })`.
3. On Send: disable the button, show "Verifying the service..." until `createTransfer` resolves;
   ignore a second click.
4. On load: call `waitForTransfer` for every stored record whose `result` is `null`.
5. Next.js or other SSR: create the client only in the browser (a client-only module or inside an
   effect), never during server render.

## Early verification (optional)

`/transfer` cannot pre-open the socket `createTransfer` will use. To show a "verified" badge before
Send, open a separate root session (the L2 snippet in `releases-and-testing.md`), read it, close it.

- It costs one extra attested session and does not make Send faster. Close it right away: never one
  socket per visitor for the page lifetime.
- On `AttestationError`: "We could not verify the service. Nothing was sent." Keep Send blocked. No
  retry loop, no bypass.
- A badge does not prove a payout: only the outcome `paid` does.

## Busy, full or paused

`createTransfer` retries admission internally for about 20 s, then throws. Nothing was started in
any of these cases.

| Error | Meaning | Show |
| --- | --- | --- |
| `CommandError` `REJECTED_RESOURCE_CAP` | All shared slots are taken | "Too many transfers are waiting right now. Please try again in a few minutes." |
| `CommandError` `RETRYABLE_BUSY`, `coordinatorCode` `ERR_PRESEAL_ADMISSION_BUSY` | Busy, or new transfers closed, or a safety pause: the code does not tell them apart | Paused copy only when `/version` says paused (below); otherwise "The service is busy. Try again in a moment." |

Retry later with increasing backoff (start around 30 s, double, cap the attempts), never in a tight
loop.

### Reading the pause from `/version`

`GET https://tee-azure.invisible.exchange/version` is public JSON (CORS `*`). It is **not
attested**: use it only to restrict the UI (banner, Send disabled), never to allow something.

```ts
const VERSION_URL = "https://tee-azure.invisible.exchange/version";
const VERSION_TIMEOUT_MS = 10_000;
const VERSION_MAX_BYTES = 64 * 1024; // bound on the declared size and on the bytes read
const INTAKE_PAUSED = "paused";

/** True only when the coordinator says new transfers are paused. Any failure keeps the last value. */
export async function readIntakePaused(lastKnown: boolean): Promise<boolean> {
  try {
    const response = await fetch(VERSION_URL, {
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(VERSION_TIMEOUT_MS),
    });
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (!response.ok || declared > VERSION_MAX_BYTES) return lastKnown;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > VERSION_MAX_BYTES) return lastKnown;
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof body === "object" && body !== null && "intake" in body && body.intake === INTAKE_PAUSED;
  } catch {
    return lastKnown;
  }
}
```

- Paused only when `intake === "paused"` exactly. A missing field or any other value means open.
- A failed read keeps the last known value: it never turns a pause on.
- Read it when the screen opens, when the tab becomes visible, after a busy refusal, and every 60 s
  only while a visible tab is in an active flow.
- Copy: "Transfers are paused. New transfers, payouts and refunds are on hold during a safety check.
  Transfers in progress continue when service resumes."
- Transfers already running keep their state; payouts and refunds resume after the pause.

## Several transfers and cleanup

- One client serves every transfer of the page. The SDK shares sockets (up to
  `MAX_TRANSFERS_PER_SOCKET` transfers each) and closes idle ones by itself after
  `DEFAULT_IDLE_CLOSE_MS`.
- Show each transfer as its own row keyed by `transferId`; never let one transfer's error or state
  overwrite another's.
- Call `close(client)` only when the app no longer needs any transfer (route left for good, test
  teardown), never while a `waitForTransfer` you still render is running.

## Tab return, sleep, offline

Hidden tabs throttle timers, and laptops sleep. On `visibilitychange` (visible), `focus`, `online`,
`pageshow` and `resume`:

- re-read `/version`;
- call `waitForTransfer` again for every active record whose previous wait rejected.

Never in an automatic loop: once per event.

## Content Security Policy (as of SDK 0.4.0)

```text
script-src 'self' 'unsafe-eval';
connect-src 'self' wss://tee-azure.invisible.exchange https://tee-azure.invisible.exchange https://sharedweu.weu.attest.azure.net https://docs.invisible.exchange;
```

- `'unsafe-eval'` is required: the SDK compiles its message schema validator when the module loads.
  With only `'wasm-unsafe-eval'`, the import fails with `EvalError` (seen in headless Chrome). The
  SDK's own error text mentions only `'wasm-unsafe-eval'`: do not trust it for this.
  `'unsafe-eval'` also allows the WebAssembly.
- `wss://tee-azure.invisible.exchange` is the coordinator; `https://sharedweu.weu.attest.azure.net`
  serves the attestation signing keys; `https://tee-azure.invisible.exchange` is only for your own
  `/version` read. The WebAssembly is inside the bundle: no extra host.
- These hosts are those of the current release, also listed in
  [Don't trust, verify](https://docs.invisible.exchange/docs/dont-trust-verify). After each SDK
  update, run L2 and L3 (`releases-and-testing.md`) under this exact CSP and watch the console for
  violations. Do not build the list from URLs found in the bundle: it also contains links and schema
  identifiers that are never fetched.
- `https://docs.invisible.exchange` (from SDK 0.4.0): the SDK reads the list of compatible
  coordinators there after a coordinator update. Without it, the app works until that update,
  then fails with `RELEASE_LIST_UNAVAILABLE` (`releases-and-testing.md`).

## Chrome extensions

Manifest V3 extension pages and service workers forbid `'unsafe-eval'`, so `/transfer` is **not
supported in an extension** as of 0.4.0 (never proven in a real extension). Run transfers in a
backend and let the extension call it.
