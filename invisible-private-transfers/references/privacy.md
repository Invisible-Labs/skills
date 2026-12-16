# What is private and what is not

Read before writing privacy claims (UI, README, marketing), choosing `payoutWindow`, or deciding
what the app stores, logs or sends to analytics. Public sources:
[On-chain footprint](https://docs.invisible.exchange/docs/on-chain),
[Trust model](https://docs.invisible.exchange/docs/security),
[Network privacy](https://docs.invisible.exchange/docs/privacy),
[Protocol](https://docs.invisible.exchange/docs/protocol). Some of these pages still say "one payout
fragment" or give older fee numbers: for payout parts and fees, follow
[Send a private transfer](https://docs.invisible.exchange/docs/sdk/private-transfer) and
`product-overview.md`.

## Three different things: never merge them

| Kind                 | What it covers                                                                                           | Strength                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Visible entry        | The deposit: the user's wallet sends SOL to the transfer's deposit address in a public transaction        | Public. Anyone sees sender, amount, time     |
| Exit, no direct link | The payout: the destination is paid from other liquidity, with no shared address with the deposit        | Heuristic: no direct on-chain link, not proof |
| Cryptographic guarantees | The SDK verifies the coordinator attestation and binds the encrypted session to it; a Recovery Code can only refund to the deposit origin | Covers the channel and the refund path only |

Trust assumption, not cryptography: for user-to-user matches, which deposit pays which payout stays
inside the attested coordinator (a TEE: a confidential VM whose code is measured), with addresses in
sealed memory. Trust-minimized, not trustless; in Beta not independent of the cloud provider's
administrators.

No cryptographic guarantee covers unlinkability: the attestation proves which code runs and secures
the channel; the missing link between deposit and payout is a heuristic.

Your app's own logs, database and analytics are a fourth thing: operational privacy. Invisible does
not protect them; you do (see below).

### Visible entry

- The deposit is an ordinary `SystemProgram.transfer` from the user's wallet to the deposit address.
  The sending wallet, amount and time are public.
- The coordinator records the sending address as the deposit origin. It is the only refund
  destination, so a refund is a public transfer back to it: refunds are linkable to the deposit.

### Exit without a direct link

- The payout is an ordinary `SystemProgram.transfer` to the destination, with no program call and no
  protocol marker. On chain, no address is shared between the deposit and the payout.
- This is not unconditional: amounts, timing, destination reuse, a small pool and off-chain metadata
  can still link a deposit to a payout. Privacy strength depends on pool depth, destination hygiene
  and timing dispersion.
- Payouts can come from liquidity provider wallets. That path is more visible: an LP payout is later
  reimbursed by a separate public transfer.

### Attested coordinator (Beta limits)

- The SDK talks to the coordinator only over an encrypted session bound to a verified attestation;
  the Recovery Code is sent only after attestation passes. Never bypass it.
- After the deposit, the coordinator signs payouts on its own under attested code and sealed policy:
  trust-minimized, not trustless.
- Mainnet Beta runs on Azure confidential VMs. Its confidentiality does not hold against the
  cloud provider's administrators or the cloud subscription owners (see the trust model). Do not claim the operator or cloud
  provider cannot see transfer data.
- In Beta the coordinator sees the client's connection metadata (IP address). Tor and multi-RPC
  broadcast are planned after V1, not shipped.

## Wording

- Say: "private transfer", "no direct on-chain link between the sender and the recipient".
- Never say: anonymous, untraceable, unlinkable, fully private, zero-knowledge, trustless, or that
  nobody (including Invisible or its cloud provider) can see the transfer.
- For end users, use [user-copy.md](user-copy.md).

## Integration choices that keep the transfer private

1. **A fresh destination for every transfer.** Payouts are designed for a fresh destination;
   destination reuse is a named linking signal. Do not reuse a destination across transfers.
2. **No marker on the deposit.** One plain transfer inside the range. A Solana Pay link carries the
   address only: no `amount`, never `reference` (extra account keys) or `memo` (a Memo instruction): both are public and
   tie the deposit to your app or order.
3. **Amounts are a signal.** Beta does not yet provide multi-fragment amount shaping, and amount
   correlation is a listed attack. The amount the user sends is public, like the sender and the
   time. A distinctive amount (an order total to the lamport) is easier to match than a
   common one; do not invent one for the user.
4. **Payout window.** `instant` (default) pays right after matching, sometimes in 2 or 3 parts. With `1h`, `24h` or
   `7d`, matching is not delayed, but the payout lands at an internal random time inside the window,
   never exposed. Timing is a named linking signal, so a longer window spreads it, at the cost of a
   later payment. Offer the longer windows when the recipient can wait; do not promise a measured
   privacy gain.
5. **Same user on both sides.** Pass a stable `userId` (with `appNamespace`) so the coordinator never
   pays a user from deposits tagged with the same derived ID. One ID per user, not per wallet: a
   per-wallet ID leaves the user's other wallets uncovered. Without `userId` nothing fails and the
   protection is silently off. See `identity.md`.
6. **A wallet the user controls.** Not an exchange account: the refund goes back to the sending
   address.

## What your app must not leak

Your server or page is the one place that sees the user, the deposit and the destination together.

- Never log, trace or send to analytics a record that joins the user (account, wallet, chat id),
  the `depositAddress` and the `destination`. Log the `transferId` alone if you need a trace.
- Never put `recoveryCode` or `statusSecret` in a log, URL or analytics event. A URL or event that
  carries both the deposit address and the destination is off-chain metadata that links them.
- `metadata` stays in the local record and is never sent to the coordinator; keep it minimal (an
  order id, a chat id), not a profile.
- Stored records hold the destination and metadata. After `paid`, `refunded` or `expired`, call
  `removeTransfer` once your app no longer needs the record (never after `failed` while funds may
  remain). Browser storage is readable by any script of the origin.
- Do not keep a separate table of sender-to-destination pairs longer than the transfer needs.

## Examples

Each example in [invisible-examples](https://github.com/Invisible-Labs/invisible-examples) follows
these rules: no log line holds a Recovery Code, status secret, deposit address or destination, and
the web app's Solana Pay link has no `reference` or `memo`
([`web-app/src/solanaPay.ts`](https://github.com/Invisible-Labs/invisible-examples/blob/main/web-app/src/solanaPay.ts)).
