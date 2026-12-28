# Agent Skills

This repository contains no skills. Each machine installs them, and Git ignores them. Install a skill only when the task needs it.

## Sources

Use only these sources. If you need a different source, ask the owner first.

| Work | Source | Method |
|---|---|---|
| Writing: `plain-english` and `simple-english` | [b1rdmania/claude-plain-english-skill](https://github.com/b1rdmania/claude-plain-english-skill) | Skills CLI |
| Code: `clean-code` | [rwitesh/clean-code-skill](https://github.com/rwitesh/clean-code-skill) | Skills CLI |
| Expo: screens, navigation, animation, native modules, SDK upgrades | [expo/skills](https://github.com/expo/skills) | Skills CLI |
| EAS: builds, store releases, updates, workflows | [expo/skills](https://github.com/expo/skills) | Skills CLI |
| PostHog: analytics data and product events | [PostHog/ai-plugin](https://github.com/PostHog/ai-plugin) | Plugin |

Do not install from `PostHog/posthog-for-claude`. PostHog deprecated that repository.

## Install the code and writing skills

[AGENTS.md](../AGENTS.md) requires these three skills. If one is not in `.agents/skills/`, install it:

```bash
npx -y skills add rwitesh/clean-code-skill --skill clean-code -a claude-code -a codex -y
```

```bash
npx -y skills add b1rdmania/claude-plain-english-skill --full-depth --skill plain-english simple-english -a claude-code -a codex -y
```

## Install an Expo or EAS skill

1. Look in `.agents/skills/`. If the skill is there, read its `SKILL.md` and stop here.
2. Show the available skills and their descriptions:

   ```bash
   npx -y skills add expo/skills --list
   ```

3. Install only the skill that the task needs. Replace `expo-router` with its name:

   ```bash
   npx -y skills add expo/skills --skill expo-router -a claude-code -a codex -y
   ```

4. Read `.agents/skills/<name>/SKILL.md` directly. The current session does not always load a new skill.

The command writes the files to `.agents/skills/` and adds a link in `.claude/skills/`. Run it from the root of the repository.

## Install the PostHog plugin

The plugin connects to the PostHog account of the owner. Ask the owner before you install it. The owner completes the sign-in.

```bash
claude plugin install posthog
```

For other agents, read the README of the source. Do not enable the session capture option, because it sends agent sessions to PostHog.

## Update or remove a skill

If an installed skill does not agree with the current Expo documentation, update it:

```bash
npx -y skills update expo-router -p -y
```

To remove a skill:

```bash
npx -y skills remove expo-router -y
```

## Rules

- `AGENTS.md` has priority over an installed skill.
- Never commit a skill or `skills-lock.json`.
- Do not run `npx skills install` without a skill name. It restores every skill in the local `skills-lock.json`.
