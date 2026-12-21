# Job-Fit Copilot Instructions

Job-Fit is a local-first job-search workspace. Treat `README.md` as the authoritative
runtime/setup guide, `CLAUDE.md` as the cross-cutting architecture and workflow guide,
and `web/AGENTS.md` as the frontend interaction guide.

## Build, test, and run commands

Run commands from the repository root in PowerShell.

### Setup and services

```powershell
./scripts/setup.ps1
./scripts/db.ps1
./scripts/start-all.ps1
./scripts/check.ps1
./scripts/stop-all.ps1
```

Individual services can be started with `start-backend.ps1`, `start-agent.ps1`, and
`start-web.ps1`. The health endpoints are Java `http://127.0.0.1:8080/actuator/health`,
Agent `http://127.0.0.1:8000/health`, and Web `http://127.0.0.1:5173`.

### Backend and frontend validation

```powershell
./backend/mvnw.cmd -f backend/pom.xml package
npm --prefix web run build
```

The frontend build includes TypeScript checking (`tsc --noEmit`) and the production
Vite build. There is no separate Java unit-test or frontend lint script; backend
behavior is primarily covered by Node interface tests.

### Node interface tests

Package the backend first because the tests start `backend/target/jobfit.jar`.

```powershell
node --test backend/src/test/profile.test.mjs
node --test backend/src/test/imports.test.mjs
node --test backend/src/test/resumes.test.mjs
node --test backend/src/test/resume-agent.test.mjs
node --test backend/src/test/applications.test.mjs
node --test backend/src/test/*.test.mjs
```

These tests require the configured `.env`, PostgreSQL 18, and `psql` on `PATH`.
Optional import coverage is enabled with `JOBFIT_TEST_MINIO=1`,
`JOBFIT_TEST_OFFICE=1`, and `JOBFIT_TEST_AGENT=1`.

### Agent and database-script tests

```powershell
Push-Location agent
uv run --locked python -m unittest discover -s tests -v
Pop-Location

uv run --project ./agent --no-sync python -m unittest discover -s db
```

## Architecture

The system has three processes and two PostgreSQL databases:

```text
Browser -> Java business service (/api/v1 + SSE)
Java -> Python Agent (/internal/v1/agent)
Agent -> Java (/internal/v1/business, authorized material reads)
Java -> jobfit_business PostgreSQL -> MinIO
Agent -> jobfit_agent PostgreSQL -> model providers/LangSmith
```

- The Java Spring Boot service is the only browser entry point. It owns sessions,
  CSRF, same-origin checks, idempotent writes, task authorization, business
  transactions, Flyway migrations, and MinIO access.
- The Python FastAPI Agent owns model-provider protocols, asynchronous execution
  attempts, LangGraph/LangChain workflows, model settings, encrypted provider keys,
  streaming previews, and LangSmith observability. It calls back to Java for
  authorized business data rather than accessing the business database directly.
- The React frontend uses hash routing and TanStack Query. `web/src/shared/api.ts`
  is the request boundary: use its CSRF, idempotency, pagination, upload, and task
  helpers rather than calling `fetch` directly.
- Business domains are separated under `backend/src/main/java/dev/jobfit/`:
  profile/imports/jobs/resumes/documents/applications/files/settings/tasks/session.
  Resume workflows, chat, document rendering, and application review are asynchronous
  task flows coordinated by Java and the Agent.
- `contracts/` contains the browser REST, Java-Agent RPC, and Agent-tool contracts.
  Update the relevant contract when changing an exposed endpoint or tool payload.
- Database schema changes belong in a new Flyway migration under
  `backend/src/main/resources/db/migration/`; JPA is configured to validate, not
  create, the business schema.

## Repository-specific conventions

- Configuration comes from the root `.env`, injected by `scripts/start-*.ps1`.
  Neither backend should independently load `.env`; IDE launches need equivalent
  environment variables configured manually.
- Browser write requests require an `Idempotency-Key`. New writes should use the
  existing `CommandLog.execute` pattern so retries are safe and conflicting reuse
  returns the repository's standard 409 error.
- Preserve optimistic-concurrency checks. Profile, profile items, imports, resumes,
  analyses, and tasks carry version/revision identifiers; conflicts must return the
  current identifier and leave frontend forms available for review.
- Revisions are append-only. Editing creates a new revision; removal archives it
  with `archived_at` instead of physically deleting it. Frozen revisions and profile
  snapshots are the source for final Word/PDF rendering.
- Online work follows the task state machine
  `awaiting_confirmation -> queued -> running -> completed|failed|unknown|skipped`.
  Network calls must not hold database transactions. Results are validated before
  persistence, and `unknown` attempts must not be automatically resent.
- Agent material access is task-scoped and must be revalidated by Java before sending
  data to a provider. Keep sensitive identity/contact/link fields, raw import
  originals, photos, credentials, and other excluded material out of tool results.
- Model keys are submitted through model settings and encrypted by the Agent with
  AES-256-GCM. Do not put keys in `.env`, API responses, logs, browser storage, or
  source control; `agent/.secrets/` is local-only.
- New request fields must be added to the matching DTO and contract because Jackson
  rejects unknown properties.
- Use Ant Design components and the layout patterns in `web/AGENTS.md` for visible
  frontend interactions. Keep route-level pages lazy-loaded and use existing query
  cache keys/invalidation patterns.
- Uploaded files, generated documents, and interview media use the shared file/object
  policies. Preserve size, content, SHA-256, expiry, and archive-copy validation
  instead of implementing per-feature storage shortcuts.
- Do not commit `.env`, personal resume/media data, credentials, local database files,
  `agent/.secrets/`, or generated local test fixtures. `backend/src/test/` and
  `db/test_passwords.py` are intentionally local-only.

