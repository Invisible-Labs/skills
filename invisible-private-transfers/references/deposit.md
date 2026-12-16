# Paying the deposit

Read when you build the deposit screen, a wallet "Pay" button, a QR code, or a treasury that pays
deposits.

## Rules

1. **One transfer, one payment, inside the range.** The request carries no amount: the payer sends
   once, between `transfer.minDepositLamports` and `transfer.maxDepositLamports` (1.5 to 100 SOL,
   inclusive), as one direct `SystemProgram.transfer` from a regular wallet the payer controls. The
   first transfer inside the range sets the amount, reported as `receivedLamports`. A payment made by another
   program (smart wallet, multisig, PDA: a CPI) is not detected. Two transfers to the deposit address
   in one transaction are not credited.
2. **Recheck the window inside the pay handler**, right before opening the wallet:
   `depositWindowRemainingMs(transfer.depositExpiresAtMs) > 0`. Never lower its 5-minute margin: the
   deadline is judged on block time and the device clock can be wrong.
3. **A wallet signature is not a deposit.** The payment succeeded only when `getSignatureStatuses`
   reports `err: null` for it (or `getTransaction` reports `meta.err: null`). A `null` status means
   "not seen yet": check again later, never "failed".
4. **The deposit is credited when the phase leaves `awaiting_deposit`.** Until then show "Payment
   sent, waiting for confirmation."
5. **Create the transfer only when the payer is ready** (a wallet connected, destination confirmed): each
   transfer holds a shared slot up to about 15 minutes.
6. The SDK never signs or sends the deposit, and you never ask for a private key or seed phrase.

## Prevent a double payment

A second payment to the same deposit address is not credited. Treat it as lost; never promise it
back. It happens with a double click, a reload, two tabs, or a QR code scanned after the button was
used.

```ts
import { depositWindowRemainingMs, type Transfer } from "@invisible-labs/sdk/transfer";

const PAYMENT_MARK_PREFIX = "your-app:invisible-payment:";
let paying = false;

export async function pay(transfer: Transfer): Promise<void> {
  const markKey = PAYMENT_MARK_PREFIX + transfer.transferId;
  if (paying || localStorage.getItem(markKey) !== null) return;
  if (depositWindowRemainingMs(transfer.depositExpiresAtMs) === 0) return showWindowClosed();
  paying = true;
  localStorage.setItem(markKey, JSON.stringify({ startedAtMs: Date.now() })); // before the wallet opens
  try {
    const signature = await sendDeposit(transfer); // your wallet call, see below
    localStorage.setItem(markKey, JSON.stringify({ startedAtMs: Date.now(), signature }));
  } catch (error) {
    if (isWalletRejection(error)) localStorage.removeItem(markKey); // only when nothing was sent
    throw error;
  } finally {
    paying = false;
  }
}
```

On load, for each transfer still `awaiting_deposit`:

- If a mark exists, or the deposit address already holds SOL, hide Pay and QR and show "Payment
  sent, waiting for confirmation."
- If the stored signature has a non-null `err`, the payment failed: remove the mark, then allow
  paying again while the window is open.
- **If the RPC read fails, keep Pay hidden** and retry later (fail closed: a missed window is better
  than a lost second payment).
- After a payment starts, show neither the QR code nor the button.
- Clear marks once the transfer has an outcome.

```ts
const RPC_URL = "https://your-solana-mainnet-rpc.example"; // your RPC provider

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const response = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!response.ok) throw new Error(`RPC ${method} HTTP ${response.status}`);
  const body = (await response.json()) as { result?: T; error?: unknown };
  if (body.error !== undefined || body.result === undefined) throw new Error(`RPC ${method} failed`);
  return body.result;
}

/** Throws when the RPC cannot answer: the caller keeps Pay hidden. */
export async function depositAddressHasSol(depositAddress: string): Promise<boolean> {
  const balance = await rpc<{ value: number }>("getBalance", [depositAddress, { commitment: "confirmed" }]);
  return balance.value > 0;
}

type SignatureState = "succeeded" | "failed" | "unknown";

export async function signatureState(signature: string): Promise<SignatureState> {
  const statuses = await rpc<{ value: ({ err: unknown } | null)[] }>("getSignatureStatuses", [
    [signature],
    { searchTransactionHistory: true },
  ]);
  const status = statuses.value[0];
  if (status === null || status === undefined) return "unknown"; // not seen yet: check later
  return status.err === null ? "succeeded" : "failed";
}
```

## Building the wallet payment

- Wallet Standard or a wallet adapter: one `SystemProgram.transfer` to `depositAddress` of the
  amount the user chooses to pay from their wallet, checked inside the range (below), built with a
  Mainnet RPC (the wallet simulates it on Mainnet). The
  [`web-app/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/web-app) example has
  a Wallet Standard `sendDeposit` to start from; add the signature check above.
- That amount is never passed to `createTransfer`. Parse it as text, never with floats:

```ts
import { type Transfer } from "@invisible-labs/sdk/transfer";

const LAMPORTS_PER_SOL = 1_000_000_000n;
/** "1.5" -> 1500000000, exact. Null for anything else. The SDK exports no parser. */
export function solToLamports(text: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(text.trim());
  if (!match) return null;
  return Number(BigInt(match[1]!) * LAMPORTS_PER_SOL + BigInt((match[2] ?? "").padEnd(9, "0")));
}

/** The wallet payment your app builds: the user's chosen amount, inside the transfer's range. */
export function paymentLamports(text: string, transfer: Transfer): number | null {
  const lamports = solToLamports(text);
  if (lamports === null) return null;
  return lamports >= transfer.minDepositLamports && lamports <= transfer.maxDepositLamports ? lamports : null;
}
```

- `isWalletRejection`: true only when the wallet reports that the user declined before signing (for
  example error code `4001`); any other error may mean the payment was sent, so keep the mark.
- No memo, no extra instruction to the deposit address, no priority-fee tricks that add accounts.
- A treasury or bot paying deposits: a plain keypair sends the transfer. The developer wires the
  signer; an agent never holds the key.

## Solana Pay QR

`solana:<depositAddress>`: the address only. No `amount` parameter: the user picks the amount in
their wallet, inside the range shown next to the QR. Never add `reference` or `memo`: both put a
public marker on the deposit. Hide the QR together with the Pay button.

## Amount outside the range, second or late payment

- An amount outside the range raises no error and is not credited. The transfer ends `expired` if
  no transfer inside the range lands before the deadline. Never say "send the difference" and never
  ask for a second transfer: a second transfer is not credited either.
- Funds that are not credited stay on the deposit address; the Beta has no way to return them (the
  Recovery Code refunds only a credited deposit).
- A payment landing after the deadline is not credited and cannot be refunded with the SDK.
- Never promise either back. If you have a support contact, point to it without promising an
  outcome.
