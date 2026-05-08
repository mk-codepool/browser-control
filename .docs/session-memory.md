# Session Memory Updates

Use this document as the routing policy for end-of-session knowledge capture. The goal is a faster, more consistent future agent, not a larger prompt.

## Update Targets

- `AGENTS.md` - stable, always-on rules that every future agent must obey.
- `.docs/core-architecture.md` - durable architecture decisions and runtime behavior.
- `.docs/project-guidelines.md` - project-wide patterns and constraints for humans and agents.
- `.docs/launcher.md` - launcher-specific gotchas and lifecycle behavior.
- `.docs/setup.md` - setup commands, local URLs, and useful checks.
- `.docs/codebase-map.md` - fast navigation hints, important anchors, and search terms.
- `skills/project-build-preferences/` - reusable implementation preferences for normal project work.
- `skills/session-memory-update/` - the workflow for deciding and applying memory updates.
- Tests and generated contracts - executable knowledge when behavior or API shape changed.

## Invocation

Preferred repo-local invocation:

```text
/use session-memory-update
```

If a Codex build supports custom prompt files, use `.docs/codex-prompts/update-session-memory.md` as the prompt body for a `/update-session-memory` command.

Plain-language fallback:

```text
update session memory
```

## Capture Criteria

Capture knowledge only when at least one is true:

- A stable project rule or architectural boundary changed.
- A subtle bug, platform gotcha, or debugging lesson would likely recur.
- A repeated workflow can be made faster with a skill or script.
- A new code pattern should be followed consistently across future work.
- A search/navigation hint would prevent broad file reads next time.
- API shape changed and docs/generated models/tests need to reflect it.

Skip capture when the information is only a temporary plan, a chat transcript, a one-off command output, or already documented clearly.

## Preferred Shape

- Update the narrowest existing file first.
- Add one concise bullet or paragraph rather than a session log.
- Prefer stable names, file paths, commands, and search anchors.
- Keep examples short and real.
- If prose starts becoming procedural, move it into a skill.
- If prose describes behavior that can break, prefer a focused test.
