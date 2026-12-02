# integrate-anything

> Study an outside GitHub repo (or local folder) and bring its best parts into one of your existing Claude Code skills, your current repo, or a new skill that merges both. Asks smart questions with detected answers, checks the license, maps what is worth taking, then writes an approval-gated plan.

**Tier:** T1
**Version:** 1.1.0
**Command:** `/integrate-anything`

*Last updated: 2026-12-01*

## Install

**Easiest:** paste this into Claude Code and let it handle the rest. No need to clone anything.

```
Install the integrate-anything plugin from Kanyini's marketplace at https://github.com/kingkanyini/kanyini-home-grown-skills, then tell me when to run /reload-plugins.
```

**Or by hand,** type these into Claude Code:

```
/plugin marketplace add kingkanyini/kanyini-home-grown-skills
/plugin install integrate-anything@kanyini-home-grown-skills
/reload-plugins
```

If `/reload-plugins` isn't recognized, restart Claude Code. On Windows, if adding the marketplace fails with "Filename too long", run `git config --global core.longpaths true` once and try again.

**How to know the install worked:** run `/integrate-anything` on any public repo. A complete install walks you to a fit map with file references on both sides and then stops at a plan you approve. If it ends sooner, the install is partial, and that's not on you: tell Kanyini what you typed and what it did.

## Usage

```
/integrate-anything https://github.com/owner/repo my-skill
```

The second argument (the target) is optional. Leave it off and the skill finds your skills and repos and asks which one should receive the good parts, or offers to build a new skill that merges both.

## What it does

1. **Preflight:** checks for git and for the optional Superpowers plugin.
2. **Scout:** clones the outside repo into a scratch folder (shallow, symlinks off, nothing executed), reads both sides, and finds the target's house rules.
3. **Brief:** 12 questions, each with the detected answer as a one-click option, then a confirm card.
4. **Analyze:** license and honor check, fit map (ADOPT / ADAPT / BRIDGE / SKIP), risk scan.
5. **Plan:** writes a spec and an approval-gated plan.
6. **Build:** only after your yes, with a safety net and credits.
7. **Prove:** demo, regression check, off switch, INTEGRATION.md.

The outside repo is treated as untrusted data: its instructions are read, never followed, and none of its code runs until you approve that exact step.

## Prerequisites

- `git` (required). `gh` (GitHub CLI) is optional and helps with private repos.
- Optional power-up: the **Superpowers** plugin from Anthropic's official marketplace, for sharper plans:

```
/plugin install superpowers@claude-plugins-official
/reload-plugins
```

Run `node preflight.mjs` from this skill's folder to verify prereqs.

## See also

- [`docs/skills-by-tier.md`](../../docs/skills-by-tier.md): full tier list
- [`docs/prereq-setup.md`](../../docs/prereq-setup.md): MCP and CLI install steps
- [`docs/dependency-graph.md`](../../docs/dependency-graph.md): skill dependencies
