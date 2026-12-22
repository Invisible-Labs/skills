# Cloudflare Workers

Read when the transfer runs on Cloudflare Workers (Wrangler, Durable Objects).

Complete example: [`telegram-bot/cloudflare-worker/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/telegram-bot/cloudflare-worker)
(Telegram bot on Workers with Durable Object storage; see the shim caveat below).

## Install and deploy

```sh
npm install --save-exact @invisible-labs/sdk@0.4.0   # the version in facts.json; commit the lockfile
npx wrangler deploy
```

- Only `@invisible-labs/sdk/transfer` is supported on Workers. Do not use `/lp` there: LP address
  generation starts Web Workers (`new Worker`), which Cloudflare Workers do not provide.
- The package has a `workerd` export condition. Wrangler resolves it by itself and gets a build
  that ships the FROST WebAssembly as a file, compiled at deploy time.
- No WebAssembly workaround: do not add a shim that patches `WebAssembly.instantiate`, and do not
  copy the `.wasm` by hand. Such a shim is not needed with a release that has the `workerd`
  condition: remove it. If the SDK throws "The SDK's FROST WebAssembly could not be compiled or
  linked in this runtime", the bundler did not use the `workerd` condition: deploy with Wrangler,
  or add `workerd` to your bundler's resolve conditions.
- The environment check (`environment-check.md`, line 7) shows whether the installed release has
  the `workerd` condition.

## Where records live

A Worker isolate can stop at any time and has no persistent disk, so `fileStorage` and
`clientPersistence: true` do not apply (the latter throws `StorageError` `STORAGE_NOT_AVAILABLE`).
Pick one:

| Choice                     | `connect` options                    | What your app must do                                   |
| -------------------------- | ------------------------------------ | ------------------------------------------------------- |
| Durable Object storage     | `storage: <your StorageAdapter>`     | Implement the adapter (below); assert `client.durableStorage` |
| No storage (memory only)   | none                                 | Keep `transferId` + `statusSecret` yourself; show `recoveryCode` |

- `StorageAdapter` (type from `@invisible-labs/sdk/storage`): `kind: "server-custom"`, plus
  `put`, `get`, `list`, `remove` on raw bytes per `(namespace, key)`. Encrypt values before they
  reach storage, with a 32-byte key from a Wrangler secret (`wrangler secret put`), never stored.
- Use Durable Object storage, not Workers KV: KV is eventually consistent and the SDK must read its
  own writes.
- Reference implementation for the adapter only:
  https://github.com/Invisible-Labs/invisible-examples/blob/main/telegram-bot/cloudflare-worker/src/doStorage.ts
  (AES-256-GCM, `(namespace, key)` as associated data, a key-check entry so a wrong key throws
  instead of reading records as missing). Copy `doStorage.ts` and the Durable Object pattern, not
  the rest of that Worker: its `src/frostWasm.ts` and `scripts/extract-frost-wasm.mjs` predate
  the `workerd` condition and are the shim this page says to remove.
- Without storage, everything is lost when the isolate stops: resume with
  `waitForTransfer(client, transferId, { statusSecret })`, refund with the `recoveryCode`
  (`references/status-and-recovery.md`).
- The Recovery Code is shown to the payer in every case (Rule 6).

## Long-running work

- `createTransfer` can take about 30 s and `waitForTransfer` runs until the outcome. A stateless
  `fetch` handler is the wrong place for both: run them in a Durable Object, and restart watching
  from stored records after an eviction (the example uses a Durable Object alarm).
- Webhooks (Telegram, payment providers): answer within the caller's timeout, then continue the
  work in the Durable Object, otherwise the caller retries and a second transfer is created.
- CPU: the example's README recommends the Workers Paid plan, since opening an attested session may
  exceed the Free plan's CPU limit. Check `npx wrangler tail` for `exceededCpu`.
