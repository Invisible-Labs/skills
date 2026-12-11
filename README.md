# Invisible agent skills

Agent skills that teach coding assistants to build with
[Invisible](https://invisible.exchange) private SOL transfers.

| Skill                                                          | What it does                                                                                                            |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [`invisible-private-transfers`](invisible-private-transfers/SKILL.md) | Integrates `@invisible-labs/sdk/transfer` (connect, create, wait, refund) in a Node backend, Telegram bot, serverless function, Cloudflare Worker, web app or extension, with the safety rules for real funds. |

Skills follow the open [Agent Skills](https://agentskills.io/specification) format: a folder with a
`SKILL.md`, plus `references/` and `scripts/` read on demand.

> **Real funds.** `@invisible-labs/sdk@latest` targets Solana Mainnet. The skill tells the assistant
> never to send or fund a transfer without your explicit confirmation.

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

Paste the content of the raw
[`SKILL.md`](https://raw.githubusercontent.com/Invisible-Labs/skills/main/invisible-private-transfers/SKILL.md)
into your conversation or project instructions.

## Updating

A copied skill does not update itself. Run `npx skills add Invisible-Labs/skills` again, or pull
this repository, when a new SDK release is out. If the skill and the installed SDK types disagree,
the installed `node_modules/@invisible-labs/sdk/dist/*.d.ts` is right.

## Contents

```text
invisible-private-transfers/
  SKILL.md                 rules, decision tree by host, three-call skeleton, gotchas
  references/              api, node-and-telegram, web-and-extension, cloudflare-workers,
                           errors-and-recovery, privacy (what is public and what is not),
                           user-copy (plain text for end users)
  scripts/check-env.mjs    checks Node, SDK version, Workers support and network of the installed build (offline)
  scripts/review-checklist.mjs  heuristic scan of a project for the skill's rules
  facts.json               SDK values the skill relies on, read from the SDK and updated by hand
```

## Links

- SDK docs: https://docs.invisible.exchange/docs/sdk/quickstart
- Docs index for agents: https://docs.invisible.exchange/llms.txt
- Examples: https://github.com/Invisible-Labs/invisible-examples

## License

[MIT](LICENSE)
