Use the project session-memory-update workflow to decide what knowledge should be updated after this work session.

Goals:
- Make future agents faster and more consistent.
- Reduce future token usage by improving durable navigation and workflow knowledge.
- Preserve one coherent architecture and coding pattern set.
- Decide what needs updating without asking me to name the files.

Rules:
- Inspect the repo state and relevant diffs first.
- Update only durable project knowledge: AGENTS.md, .docs, skills, tests, generated API contracts, or nothing.
- Keep updates concise. Do not store chat transcripts or temporary plans.
- Prefer existing docs and skills over new files.
- Do not start the launcher, frontend dev server, backend dev server, or any long-running process.
