# Invisible in one page: what it is, what it does, what it costs

Read first when you do not know the product, before designing a flow, writing product copy, or
answering "what does Invisible do". Public sources: [Docs home](https://docs.invisible.exchange/docs),
[Beta](https://docs.invisible.exchange/docs/v0-launch),
[Send a private transfer](https://docs.invisible.exchange/docs/sdk/private-transfer),
[Trust model](https://docs.invisible.exchange/docs/security). When this page and the docs disagree,
the SDK page `sdk/private-transfer` and the installed `.d.ts` win. Some protocol pages are partly out
of date: they still describe "one payout fragment" and older fee numbers (for example 0.15% or
0.09% + 0.06%). The fees and payout parts below follow the SDK page and the current code.

## What it is

- **Private SOL transfers on Solana Mainnet.** A sender pays one transfer between 1.5 and 100 SOL
  to a one-time deposit address (that transfer sets the amount); the destination is then paid from other liquidity, with no direct on-chain link to the
  sender's deposit.
- **Ordinary transactions only.** On chain there are only `SystemProgram.transfer` instructions: no
  Invisible program, no token, no memo, no protocol marker.
- **An attested coordinator.** The coordinator runs in an Intel TDX confidential VM. Before any key
  material or Recovery Code leaves the client, the SDK verifies the coordinator's attestation and
  binds its encrypted session to it. Deposit addresses are created as 2-of-2 FROST-Ed25519 keys
  between the client and the coordinator. The client then delegates its share to the attested
  coordinator, which signs payouts and refunds alone under a sealed policy. This is
  trust-minimized, not trustless.
- **Liquidity from two sources.** Other users' deposits (user-to-user matching) and liquidity
  providers (LPs) who pre-fund SOL. When an LP pays a destination, the user's deposit address later
  reimburses that LP with a separate public transfer: that path shows more structure than a
  user-to-user match.
- **Beta.** The public name of the current release is **Beta**. It runs on Solana Mainnet with real
  SOL. No SLA, capped amounts, and its confidentiality does not hold against the cloud provider's
  administrators. There is no test network or sandbox for integrators.
- **SOL only.** No SPL token, no stablecoin, no swap.

What it is not: not an account or a wallet (no balance is held for the user after the outcome), not
an exchange, not a promise of anonymity, not a payment processor with chargebacks.

## The privacy model: three levels, never merged

| Level | What it covers | Strength |
| --- | --- | --- |
| Visible entry | The deposit: sender wallet, amount and time are public. A refund is a public transfer back to the sender | Public |
| Exit without a direct link | The payout shares no address with the deposit | Heuristic, not proof: amount, timing, destination reuse, pool size and off-chain data can still link |
| Cryptographic guarantees | The SDK verifies the coordinator attestation and binds an encrypted session to it; a Recovery Code can only refund to the deposit origin | Covers the channel and the refund path. No cryptographic guarantee covers unlinkability |

Your app's own logs, database and analytics are a fourth thing, operational privacy, which you
protect. Details and banned words: `privacy.md`. Known traps: `pitfalls.md`.

## Features available to integrators

| Feature | What the user gets | How |
| --- | --- | --- |
| Private transfer | SOL arrives at a destination with no direct link to the sender's deposit | `createTransfer` + `waitForTransfer` |
| Payout window `instant` | Paid as soon as liquidity is matched. Can land in 1, 2 or 3 parts | `payoutWindow: "instant"` (default) |
| Payout windows `1h`, `24h`, `7d` | One payout at a random, never exposed time inside the window after matching; spreads timing, a named linking signal | `payoutWindow` |
| Refund | Remaining eligible balance back to the deposit origin, while the transfer is funded and before its payout is locked | `refundTransfer` with the stored record or the Recovery Code |
| Recovery Code | Lets the user refund even if your app lost its data. Cannot redirect funds | Returned once by `createTransfer` |
| Status | Phase, refundability, amount received, amount paid so far, payout target time, final outcome | `waitForTransfer` with `onUpdate` |
| Same-user exclusion | A user's own deposit never pays that user's payout | `userId` + `appNamespace`, see `identity.md` |
| More than 100 SOL | Several transfers of 1.5 to 100 SOL, one after another | `recipes.md` |
| Private toggle | A "Private deposit" or "Private withdraw" switch on an app's existing flow; works with key-based embedded wallets (such as Privy or Turnkey) with no change at the wallet provider | `recipes.md` |
| Persistence | Transfers survive a restart or reload | `fileStorage` (Node), `clientPersistence` (browser), your own `StorageAdapter` |

**Earn (liquidity providers)** exists but is not part of this skill: LPs pre-fund SOL that pays user
transfers and earn the LP fee. Access is whitelist-only today. Read
[Earn](https://docs.invisible.exchange/docs/earn) if asked; do not integrate `@invisible-labs/sdk/lp`
from this skill.

## The lifecycle of one transfer

1. **Create.** Your app calls `createTransfer` when the sender is ready to pay. The coordinator
   admits it (shared capacity), sets up the joint deposit wallet, and returns the deposit address,
   accepted range, deposit deadline, Recovery Code and status secret. The request carries no amount.
   Takes several seconds.
2. **Deposit.** The sender pays once, between `minDepositLamports` and `maxDepositLamports`, with
   one direct transfer from a regular wallet, before `depositExpiresAtMs` (about 15 minutes after
   creation today; always read the field). The first transfer inside the range sets the amount
   (`receivedLamports`). Another amount, a second transfer or a late one is not credited.
3. **Match.** As soon as compatible liquidity exists, oldest entries first. No SLA: without
   compatible liquidity the transfer waits, with no automatic refund, until liquidity arrives or the
   user refunds.
4. **Pay out.** `instant`: right after matching, sometimes in 2 or 3 parts. Scheduled windows: one
   payout at a random time inside the window.
5. **Outcome.** `paid`, `refunded`, `expired` (no deposit inside the range in time) or `failed` (keep the record
   and contact support).

## Fees

- Protocol fee: **0** for new transfers (`feeLamports` is `0`).
- Liquidity-provider fee: **15 bps (0.15%) of the LP-funded part** of the payout. A part funded by
  another user's deposit pays no LP fee.
- **Solana network fees** of the settlement transactions are deducted too.
- So the destination receives less than the deposit, and the exact net is known only at `paid`.
  Show `receivedLamports` (deposited) and `paidLamports` (paid out); never quote a net in advance, never call `feeLamports` "total
  fees".
- A refund returns the remaining eligible balance less network fees, with no protocol fee.

## Limits (SDK release with open-amount deposits, checked in `facts.json`)

| Limit | Value |
| --- | --- |
| Amount per transfer | Set by the user's transfer, 1.5 to 100 SOL inclusive (`transfer.minDepositLamports`, `transfer.maxDepositLamports`; constants `MIN_ENTRY_AMOUNT_LAMPORTS`, `MAX_ENTRY_AMOUNT_LAMPORTS`). 100 SOL is the current Beta ceiling |
| Deposit window | About 15 minutes after creation; the SDK keeps a 5-minute safety margin (`depositWindowRemainingMs`) |
| Shared capacity | At most 18 admission slots at a time, shared by every integrator. Each new transfer holds one until it ends, at most about 15 minutes after creation; a credited deposit does not free it earlier |
| Destinations | One per transfer |
| Deposit | One direct `SystemProgram.transfer` inside the range. Not credited, and not returnable in Beta: an amount outside the range, a second transfer, a late one. A payment made through another program (CPI: some smart wallets, multisigs, PDAs) is not detected |
| Network | Mainnet only |

## Honest Beta limits to repeat to users and developers

- No SLA and no timeout refund: a transfer can wait for liquidity; the user refunds by choice.
- A refund needs the coordinator reachable and a balance not yet locked for payout.
- Confidentiality does not hold against the cloud provider's administrators.
- The coordinator sees the client's IP address. Network anonymization is not shipped.
- Losing the Recovery Code and the app's records loses the ability to refund.
- Privacy is weaker in a quiet pool and with distinctive amounts or reused destinations.

## Terms used in this skill

| Term | Meaning |
| --- | --- |
| Deposit address | The one-time address of a transfer; the sender pays it |
| Deposit range | The inclusive amounts a deposit may have (1.5 to 100 SOL); the first transfer inside it sets the amount |
| Deposit origin | The wallet that paid the credited deposit; the only refund destination |
| Coordinator | The attested service that admits, matches and pays transfers |
| TEE | Trusted execution environment: here an Intel TDX confidential VM whose code is measured and attested |
| Attestation | Evidence of which code the coordinator runs; the SDK checks it before sending anything sensitive |
| Slot, admission | One of the shared places a new transfer takes until it ends or about 15 minutes pass |
| Matching | Pairing a credited deposit with liquidity that can pay the destination |
| Payout lock | The point where liquidity is reserved for the payout; refunds are no longer possible |
| LP | Liquidity provider: pre-funds SOL that can pay destinations, earns the LP fee |
| Same-user exclusion | The `userId` mechanism that keeps a user's deposit from paying that user |
| L0 to L4 | Proof levels from static checks to a funded Mainnet smoke (`releases-and-testing.md`) |
