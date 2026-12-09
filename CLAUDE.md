@AGENTS.md

# Working rules (token economy)

- Be concise and action-oriented. No lengthy explanations unless asked; don't narrate steps or repeat requirements.
- Don't display whole files or diffs unless asked.
- Read only relevant files/line ranges; use targeted searches (Grep/Glob), not broad scans. Limit command output to relevant results and errors.
- Keep `PROJECT_STATUS.md` (architecture, completed features, pending tasks, critical decisions) current; update it after each major milestone. Read it first instead of re-scanning the codebase.
- Use isolated subagents for extensive research when appropriate.
- Never trade away code quality, security or necessary testing to save tokens.

## Final report format

After a task, report only: 1) Changes made 2) Test results 3) Outstanding issues 4) Next action. Under 150 words unless more detail is necessary.

## Standing project constraints

- No service-role key in the browser; never print or commit env values (`.env.local` is gitignored).
- Don't weaken Supabase RLS/Realtime policies. New SQL goes in a new migration file with apply instructions.
- Photos stay in memory unless the user explicitly consents; no permanent TURN secrets in frontend code.
- Supabase limits room creation to 10 per user per hour; `npm run test:rooms` creates 3 rooms per run.
- Don't commit, push or deploy unless asked.
- Checks: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.
