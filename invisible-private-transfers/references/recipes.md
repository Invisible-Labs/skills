# Recipes: the common actions

Read when you design a flow. Every recipe is one or more `createTransfer` calls on Mainnet; only who
deposits, the destination, `payoutWindow` and `userId` change. Lifecycle, payout windows, fees and
capacity: `product-overview.md`.

## Facts shared by every recipe

- The request carries no amount. The sender pays one transfer between 1.5 and 100 SOL
  (`minDepositLamports` to `maxDepositLamports`); the first one inside the range sets the amount.
  Another amount, a second transfer or a late one is not credited.
- Create the transfer only when the sender is ready to pay: each holds a shared slot until it ends,
  at most about 15 minutes after creation.
- The sender's wallet is the deposit origin, and refunds go back there. Never deposit from an
  exchange account or through a program (CPI).
- The destination receives less than the deposit (LP fee on the LP-funded part, network fees); the
  exact net is known only at `paid`. Never quote a net in advance.
- Credit or display amounts on `paid` only, from `receivedLamports` (what was deposited) or
  `paidLamports` (what reached the destination), never from an expected amount: not on a transfer
  seen on chain, not on the first part of an instant payout.
- A fresh destination for every transfer: destination reuse is a linking signal.
- Privacy holds against on-chain observers, not against your app: your app sees both sides.

| Recipe | Who deposits | Destination | `payoutWindow` | `userId` |
| --- | --- | --- | --- | --- |
| Withdraw from an app | The app treasury (plain keypair) | The user's wallet, fresh if possible | The user's choice | The receiving user's id |
| Deposit into an app | The user's wallet | An app address mapped to this transfer | `instant` | The user's id |
| Fund a fresh wallet | The user's main wallet | A new, empty wallet of the same user | `24h` or `7d` when nothing is urgent | The user's id |
| Pay someone | The payer's wallet | The recipient's fresh address | `instant` or `1h` | The payer's id |
| Request a payment | The payer's wallet | The requester's fresh address | The requester's choice | The payer's id when known |
| More than 100 SOL | As the base recipe | One fresh destination per part | The same for all parts | The same on every part |
| Private toggle: deposit | The user's outside wallet | The user's own wallet in the app (embedded) | `instant` | The user's account id |
| Private toggle: withdraw | The user's own wallet in the app (embedded, key-based) | The outside address the user chose | The user's choice | The same account id |

## Withdraw SOL from an app

The user has a balance in your app and wants SOL in their wallet without a public link to your
treasury.

1. Debit the user's balance in your database, then call `createTransfer` on the server with
   `userId` = that user's id (the same id their deposits use) and `destination` = the user's address.
2. The treasury, a plain keypair, sends one direct transfer of the debited amount (checked inside
   1.5 to 100 SOL, never passed to `createTransfer`) to `depositAddress` inside the window. The developer wires that signer; an agent never holds the
   key.
3. Store `transferId`, encrypted `statusSecret` and `recoveryCode` server-side; follow with
   `waitForTransfer`.
4. `paid`: done, show `paidLamports`. `refunded`: the SOL went back to the treasury, re-credit the
   user. `expired`: re-credit only after checking on chain that the treasury sent nothing (a payment
   that was not credited stays on the deposit address). `failed`:
   keep the record, investigate.

- Refunds go to the treasury, so only the app can refund; do not show the user a Recovery Code they
  cannot use (keep it encrypted server-side).
- A multisig or PDA treasury paying through a program is not detected: use a plain keypair.
- The minimum is 1.5 SOL: smaller withdrawals need another path.

## Deposit SOL into an app

The user funds their account in your app without a public link from their wallet to your app's
address.

1. Server creates the transfer to an app-owned receiving address mapped to this user and transfer
   (one fresh address per deposit is best), with `userId` = the user's id.
2. Show the deposit address or QR, the range (1.5 to 100 SOL), send-before time and Recovery Code.
   The user picks the amount and pays once from their own wallet (`deposit.md`).
3. On `paid`, credit the amount received to the account found by `transferId`, never by amount or
   by watching the receiving address: `receivedLamports` (what the user sent) or `paidLamports`
   (what reached your address, after fees). Pick one, say which on screen.

- Sweeping many receiving addresses into one treasury links those addresses to each other, not to
  the users' wallets.
- If the user refunds, nothing reaches your app: credit nothing.

## Private toggle on an existing deposit or withdraw flow (embedded wallets such as Privy or Turnkey)

The app already has a deposit screen and a withdraw screen, and each user has their own wallet in
the app, often an embedded wallet from a provider such as Privy or Turnkey. Add one toggle per
screen: "Private deposit", "Private withdraw". Off: the flow is unchanged. On: the SOL goes through
Invisible, with no direct on-chain link between the user's outside wallet and their wallet in the
app.

Complete example to read (not to copy wholesale): [`deposit-withdraw/`](https://github.com/Invisible-Labs/invisible-examples/tree/main/deposit-withdraw): Privy sign-in, the
user's embedded Solana wallet, both toggles, the server-side `userId`, refunds and the Recovery
Code. It also runs without a Privy account in its fake mode.

This is "Deposit SOL into an app" and "Withdraw SOL from an app" above with one difference: there
is no app treasury and no balance to credit. The destination (deposit) or the payer (withdraw) is
the user's own wallet. Everything else in those two recipes and in "Facts shared by every recipe"
still applies, except the fresh destination: on a deposit the destination is fixed (last bullet of
"Private deposit").

- Invisible needs nothing at the wallet provider: no setting, no new key. It is a payment step in
  between. The SDK never signs; the provider signs the withdraw payment as it signs any other
  transaction of your app. One thing to check: each transfer has a new deposit address, so a
  provider policy that limits recipients to a fixed list blocks the withdraw payment.
- `userId` = the user's account id in your app or auth provider (for example the provider's user
  id), the same on deposits and withdrawals. Never the embedded wallet address, never one id per
  wallet (`identity.md`).

### Private deposit (toggle on the deposit screen)

1. No amount asked first: the user's transfer sets it. A normal deposit screen shows a permanent
   address that takes any amount at any time; the private one takes one transfer of 1.5 to 100 SOL
   before a deadline.
2. Create the transfer with `destination` = the address the deposit screen shows today (the user's
   wallet in the app) and `userId` = the account id.
3. Replace the wallet address on screen with `depositAddress`, the range, the send-before
   time and the Recovery Code. Never show both addresses at once: a user who pays the wallet address
   directly gets a normal, linked deposit.
4. The user pays from their outside wallet (`deposit.md`: your Pay button, a QR code, or a manual
   send). On `paid`, show the deposit as complete with `receivedLamports` and `paidLamports`, found
   by `transferId`.

```ts
import { createTransfer, depositWindowRemainingMs, waitForTransfer } from "@invisible-labs/sdk/transfer";

declare const appWalletAddress: string; // the user's wallet in your app: what the deposit screen shows today

const privateDeposit = await createTransfer(client, {
  destination: appWalletAddress, // no amount: the user's transfer sets it
  userId, // account id, never appWalletAddress
});
const sendBefore = new Date(Date.now() + depositWindowRemainingMs(privateDeposit.depositExpiresAtMs));
show({
  payTo: privateDeposit.depositAddress, // instead of appWalletAddress
  minSol: formatSol(privateDeposit.minDepositLamports),
  maxSol: formatSol(privateDeposit.maxDepositLamports),
  sendBefore,
});
show(privateDeposit.recoveryCode); // once, own panel, never logged
const depositResult = await waitForTransfer(client, privateDeposit.transferId, { onUpdate: render });
renderOutcome(depositResult); // "paid": complete, show receivedLamports and paidLamports
```

- Say it on the screen: one payment between 1.5 and 100 SOL, before the time shown, from a regular
  wallet the user controls. Not from an exchange: exchanges often change the amount, can miss the window, and a
  refund would go to the exchange's address. Not from a multisig or smart wallet: a payment made
  through a program is not detected.
- An amount outside the range, a late payment, a second payment or a payment through a program is
  not credited and cannot be refunded with the SDK: treat it as lost, never promise it back (`deposit.md`).
- The address is one-time. Tell the user not to save it or reuse it; a later payment to it is not
  credited.
- Create the transfer when the user turns to pay (confirms the private deposit), not when the screen opens or the toggle
  flips: each transfer holds a shared slot.
- The embedded wallet is the same destination on every deposit of that user. Each deposit still has
  no direct link to the outside wallet, but that one address and what it does next are public. Do
  not claim more (`privacy.md`).

### Private withdraw (toggle on the withdraw screen)

1. The user gives the amount and the outside address. Parse the amount (`solToLamports` in `deposit.md`),
   check it against `MIN_ENTRY_AMOUNT_LAMPORTS` / `MAX_ENTRY_AMOUNT_LAMPORTS` and keep it in your app. Create the transfer with
   `destination` = that address and the same `userId`, without the amount.
2. Recheck the window, then the user's wallet in the app pays `depositAddress`: one direct
   `SystemProgram.transfer` of that amount, signed through the wallet provider, sent
   once. Guard against a second send as in `deposit.md`.
3. Follow with `waitForTransfer`. `paid`: show `receivedLamports` and `paidLamports`. `refunded`: the SOL is back in the
   user's wallet in the app.

```ts
import { createTransfer, depositWindowRemainingMs, waitForTransfer, type Transfer } from "@invisible-labs/sdk/transfer";

declare const outsideAddress: string; // typed by the user
/**
 * The amount the user chose to pay from their wallet in your app, checked inside 1.5 to 100 SOL.
 * Your app builds the payment with it; it is never sent to createTransfer.
 */
declare const withdrawLamports: number;
/**
 * Yours: your wallet provider's sign-and-send, not part of the Invisible SDK. One direct
 * SystemProgram.transfer of `lamports` from the user's wallet in your app to
 * transfer.depositAddress. Returns the signature.
 */
declare function sendFromAppWallet(transfer: Transfer, lamports: number): Promise<string>;

const privateWithdraw = await createTransfer(client, { destination: outsideAddress, userId });
show(privateWithdraw.recoveryCode); // the payer is the user's own wallet, so the code is the user's
if (depositWindowRemainingMs(privateWithdraw.depositExpiresAtMs) === 0) {
  showWindowClosed(); // nothing was sent: create a new transfer
} else {
  await sendFromAppWallet(privateWithdraw, withdrawLamports); // once; then check the signature status (deposit.md)
  renderOutcome(await waitForTransfer(client, privateWithdraw.transferId, { onUpdate: render }));
}
```

- **Wallet type decides if withdraw works.** The deposit is detected only as a top-level
  `SystemProgram.transfer` whose source is the paying wallet. A key-based embedded wallet (its
  Solana address is a plain ed25519 public key and the provider signs ordinary transactions) works.
  A program-controlled wallet (smart wallet, multisig, PDA) pays through a CPI: not detected, not
  credited. Keep the withdraw toggle off for those; the deposit toggle still works, since the wallet
  only receives. Have the developer check the provider's docs for the wallet type in use, and prove
  it with one funded transfer (L4, with the developer's OK) before shipping.
- **Sponsored fees are fine.** The deposit origin is the source account of the transfer, not the
  fee payer, so a provider or app fee payer changes nothing, as long as the transfer stays a
  top-level instruction inside the range. Other top-level instructions that do not pay
  the deposit address (compute budget, for example) are ignored by the detection. Without
  sponsoring, the wallet needs the amount plus the network fee.
- Write the provider call from the provider's current docs, never from memory. Pointers, as of
  December 2026: Privy documents `useSignAndSendTransaction` (`@privy-io/react-auth/solana`) and a
  server-side `signAndSendTransaction`; Turnkey documents a `TurnkeySigner` in `@turnkey/solana`
  and can broadcast for you. Build the same single transfer in every case.
- A refund returns to the user's wallet in the app, so the user keeps the Recovery Code (unlike a
  treasury withdrawal).
- If the provider call fails without a clear user rejection, do not send again: check the
  signature status first (`deposit.md`).
- Withdraw: disable the toggle, with a short reason, when the amount is outside 1.5 to 100 SOL or
  the wallet cannot cover amount plus fee. Deposit: show the range next to the address. Do not split
  silently.
- `createTransfer` takes several seconds and can throw `REJECTED_RESOURCE_CAP` or `RETRYABLE_BUSY`:
  loading state, then "try again later"; nothing started (`errors-and-recovery.md`).
- Two wallets already linked by a normal deposit or withdrawal stay linked, and withdrawing to the
  same outside wallet that deposited makes a link easy to guess: do not claim otherwise.
- Where to call `createTransfer`: on your server when you have one (`userId` = the auth provider's
  user id read from the verified session, `userIdSecret`, records in your storage), otherwise in the
  browser with the rules of `identity.md`. Never both for the same users.

## Fund a fresh wallet

The user wants SOL in a new wallet with no public link to their main wallet.

- Destination: a wallet that never sent or received. The SDK does not check freshness: check it in
  your app (`getSignaturesForAddress` returns nothing) or warn the user.
- Same person on both sides, so `userId` is essential: without it, the user's own deposit can pay
  their new wallet, a direct link.
- Offer `24h` or `7d` when the user can wait: timing is a linking signal. Do not promise a measured
  privacy gain.
- Tell the user never to send SOL back from the new wallet to the old one and never to merge them.

## Pay someone

- One transfer per recipient, at least 1.5 SOL each. Payroll: open them one at a time.
- The recipient gets slightly less than the deposit: agree on that, or let the payer add a margin.
- A known or exchange destination links the payment to the recipient's identity: ask for a fresh
  address when privacy matters.

## Request a payment (pay-now only)

- Only as a live flow where the payer pays right away: the deposit address stops accepting about 15
  minutes after creation. It is not an invoice link that can wait days.
- The requester shares a fresh receiving address; the payer's app (or a page the payer opens)
  creates the transfer when the payer is ready and pays it.
- The Recovery Code stays with whoever created the transfer; a refund always goes to the payer's
  wallet.

## More than 100 SOL

- Split into parts of 1.5 to 100 SOL. Open one transfer, wait until its deposit is sent, then the
  next. Never create parts in advance or in parallel (each holds a shared slot).
- Use the same `userId` on every part: parts never fund each other, so in a quiet pool they wait.
  Without it, one part can pay another and link them.
- One fresh destination per part is better than one destination for all.
- Deposits from one wallet stay public, so the total sent is visible.
