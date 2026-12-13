# Recipes: the common actions

Read when you design a flow. Every recipe is one or more `createTransfer` calls on Mainnet; only who
deposits, the destination, `payoutWindow` and `userId` change. Lifecycle, payout windows, fees and
capacity: `product-overview.md`.

## Facts shared by every recipe

- Create the transfer only when the sender is ready to pay: each holds a shared slot until it ends,
  at most about 15 minutes after creation.
- The sender's wallet is the deposit origin, and refunds go back there. Never deposit from an
  exchange account or through a program (CPI).
- The destination receives less than the deposit (LP fee on the LP-funded part, network fees); the
  exact net is known only at `paid`. Never quote a net in advance.
- Credit or display `paidLamports` on `paid` only: not on a transfer seen on chain, not on the first
  part of an instant payout.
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

## Withdraw SOL from an app

The user has a balance in your app and wants SOL in their wallet without a public link to your
treasury.

1. Debit the user's balance in your database, then call `createTransfer` on the server with
   `userId` = that user's id (the same id their deposits use) and `destination` = the user's address.
2. The treasury, a plain keypair, sends one direct transfer of exactly `amountLamports` to
   `depositAddress` inside the window. The developer wires that signer; an agent never holds the
   key.
3. Store `transferId`, encrypted `statusSecret` and `recoveryCode` server-side; follow with
   `waitForTransfer`.
4. `paid`: done, show `paidLamports`. `refunded`: the SOL went back to the treasury, re-credit the
   user. `expired`: re-credit only after checking on chain that the treasury sent nothing. `failed`:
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
2. Show the amount, deposit address or QR, send-before time and Recovery Code. The user pays from
   their own wallet (`deposit.md`).
3. On `paid`, credit `paidLamports` to the account found by `transferId`, never by amount or by
   watching the receiving address.

- Sweeping many receiving addresses into one treasury links those addresses to each other, not to
  the users' wallets.
- If the user refunds, nothing reaches your app: credit nothing.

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
