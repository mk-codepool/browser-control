---
name: session-memory-update
description: Use after a work session, when the user asks to update project memory, update the knowledge base, capture learned patterns, reduce future token usage, keep architecture consistent, or create an Antigravity-style agent memory pass. The skill decides whether to update AGENTS.md, .docs, skills, tests, generated API artifacts, or nothing.
---

# Session Memory Update

Use this workflow to turn useful session learning into durable, compact project knowledge.

## Workflow

1. Inspect `git status --short` and identify changed files without reverting unrelated work.
2. Review the session outcome and relevant diffs. Focus on stable lessons, not transcript details.
3. Read `.docs/session-memory.md` for target selection and capture criteria.
4. Read `.docs/codebase-map.md` when adding navigation hints or when a search pattern was slow or non-obvious.
5. Decide the minimal update target:
   - `AGENTS.md` for always-on rules.
   - `.docs/` for architecture, setup, troubleshooting, codebase map, or durable project facts.
   - `skills/` for repeatable workflows.
   - tests or generated API contracts for executable behavior.
   - no update when nothing durable was learned.
6. Make focused edits only. Keep wording short, concrete, and reusable.
7. Run a lightweight Node.js-based validation appropriate for the touched files. For docs/skills, check file presence, Markdown readability, and skill frontmatter. Do not start dev servers or the launcher.
8. Summarize what was updated and why. If no update was needed, say that.

## Quality Bar

- Do not create a memory dump.
- Do not duplicate the same rule in multiple places unless one file is a short pointer and the other is the canonical detail.
- Do not store secrets, local private paths beyond documented project defaults, or irrelevant personal preferences.
- Preserve existing style and ownership boundaries.
- Keep future-token cost low: prefer a precise search term, file path, or invariant over a long explanation.

## Antigravity-Compatible Pattern

Treat `AGENTS.md` as portable always-on rules and `.docs/` as the project memory. If a tool-specific memory system is introduced later, mirror or summarize from these canonical files rather than letting tool-specific memory become the source of truth.
