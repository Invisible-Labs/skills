# Invisible agent skills

Agent skills that teach coding assistants to build with
[Invisible](https://invisible.exchange) private SOL transfers.

| Skill                                                          | What it does                                                                                                            |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [`invisible-private-transfers`](invisible-private-transfers/SKILL.md) | Explains Invisible (private SOL transfers on Solana Mainnet: privacy model, features, fees, limits) and integrates `@invisible-labs/sdk/transfer` end to end in a Node backend, Telegram bot, serverless function, Cloudflare Worker or web app: identity, deposit safety, status, refunds, common actions (withdraw, deposit, fund a fresh wallet, pay), testing without funds, and the safety rules for real funds. |

Skills follow the open [Agent Skills](https://agentskills.io/specification) format: a folder with a
`SKILL.md`, plus `references/` and `scripts/` read on demand.

> **Real funds.** Invisible runs on Solana Mainnet only; the skill pins `@invisible-labs/sdk` to the
> exact version in `facts.json`. It tells the assistant never to send or fund a transfer without
> your explicit confirmation, and how to test without funds first.
>
> **Open-amount deposits.** Requires the `@invisible-labs/sdk` release with open-amount deposits
> (the request carries no amount): the user sends one transfer between 1.5 and 100 SOL, and the app
> credits the amount received.

## Install

### Any assistant (recommended)

```bash
npx skills add Invisible-Labs/skills
```

[`skills`](https://github.com/vercel-labs/skills) detects your assistants and copies the skill into
each one's folder. Add `-g` to install for your user instead of the project.

### Claude Code

Plugin marketplace, inside Claude Code:

```text
/plugin marketplace add Invisible-Labs/skills
/plugin install invisible-private-transfers@invisible-labs-skills
```

Or copy the folder into your project:

```bash
git clone --depth 1 https://github.com/Invisible-Labs/skills /tmp/invisible-skills
mkdir -p .claude/skills && cp -r /tmp/invisible-skills/invisible-private-transfers .claude/skills/
```

### Codex, GitHub Copilot, Gemini CLI and other assistants that read `.agents/skills/`

```bash
git clone --depth 1 https://github.com/Invisible-Labs/skills /tmp/invisible-skills
mkdir -p .agents/skills && cp -r /tmp/invisible-skills/invisible-private-transfers .agents/skills/
```

### claude.ai

Upload the `invisible-private-transfers` folder as a skill (Settings, Capabilities, Skills), or paste
the raw
[`SKILL.md`](https://raw.githubusercontent.com/Invisible-Labs/skills/main/invisible-private-transfers/SKILL.md)
into your project instructions and add the
[`references/`](https://github.com/Invisible-Labs/skills/tree/main/invisible-private-transfers/references)
files it routes to as project knowledge: `SKILL.md` alone points to files the assistant cannot
read.

## Updating

A copied skill does not update itself. Run `npx skills add Invisible-Labs/skills` again, or pull
this repository, when a new SDK release is out. If the skill and the installed SDK types disagree,
the installed `node_modules/@invisible-labs/sdk/dist/*.d.ts` is right.

## Contents

```text
invisible-private-transfers/
  SKILL.md                 rules, routing table, decision tree by host, three-call skeleton, gotchas
  references/
    product-overview       what Invisible is, privacy levels, features, lifecycle, fees, limits
    integration-guide      step-by-step integration by host, screens, first transfer
    recipes                withdraw, deposit into an app, fund a fresh wallet, pay someone,
                           request a payment, more than 100 SOL, private toggle on an
                           existing deposit or withdraw flow (embedded wallets)
    identity               userId, same-user exclusion and the batch exclusion ID, by host and action
    deposit                one payment of 1.5 to 100 SOL (it sets the amount), double-payment
                           guard, address-only QR
    status-and-recovery    status screens, refund button, Recovery Code form
    errors-and-recovery    error table and mapping
    browser-lifecycle      loading, reconnect, pause, CSP, extensions
    releases-and-testing   exact pin, coordinator releases (pinned or signed), proof levels L0-L4,
                           funded smoke
    agent-workflow         what to run and report before coding, while coding, before "done";
                           acceptance checklist; report template
    pitfalls               real traps as symptom, cause, fix
    api, privacy, user-copy, node-and-telegram, web-and-extension, cloudflare-workers, serverless
  scripts/check-env.mjs    checks SDK version against facts.json, exports, Node, Mainnet build, lockfile (offline)
  scripts/review-checklist.mjs  heuristic scan of a project for the skill's rules
  scripts/attested-session.mjs  one attested session from your host (network, no transfer, no funds)
  facts.json               SDK values the skill relies on, read from the SDK and updated by hand
```

## Links

- Product docs: https://docs.invisible.exchange/docs
- SDK guide: https://docs.invisible.exchange/docs/sdk/private-transfer
- Docs index for agents: https://docs.invisible.exchange/llms.txt
- Examples: https://github.com/Invisible-Labs/invisible-examples

## License

[MIT](LICENSE)
