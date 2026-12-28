---
name: find-project-skills
description: Find, install, and update the agent skills for this repository. Use before Expo, EAS, or PostHog work when no installed skill covers the task, or when the user asks which skills are available, how to install one, or how to update them.
---

# Find Project Skills

This repository contains only its own skills. Skills from other publishers stay on each machine, and Git ignores them. Install one only when the task needs it.

## Sources

Use only these sources. If you need a different source, ask the owner first.

| Work | Source | Method |
|---|---|---|
| Expo: screens, navigation, animation, native modules, SDK upgrades | [expo/skills](https://github.com/expo/skills) | Skills CLI |
| EAS: builds, store releases, updates, workflows | [expo/skills](https://github.com/expo/skills) | Skills CLI |
| PostHog: analytics data and product events | [PostHog/ai-plugin](https://github.com/PostHog/ai-plugin) | Plugin |

Do not install from `PostHog/posthog-for-claude`. PostHog deprecated that repository.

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
- Do not commit an installed skill or `skills-lock.json`.
- Do not use the CLI to update or remove the skills that Git tracks.
