# App starter

This is a place for real app readme. For the readme of the App Starter, go to [docs/system/README.md](docs/system/README.md)

## Setup

```bash
# install dependencies:
npm install
# copy env
cp .env.example .env
# start MySQL
docker-compose up -d
# create your migrations — the starter ships without any
npm run db:generate   # reads every modules/**/infrastructure/schemas/*.ts, writes SQL into drizzle/
npm run db:migrate    # applies pending migrations to the database
# run the app
npm run start:dev
```

also, might be useful:
```bash
# Seed the admin user:
npm run db:seed       # creates ADMIN_EMAIL / ADMIN_PASSWORD as role "admin" (no-op if it already exists)
```

The app listens on `http://localhost:<PORT>` (default `3000`). Visit `/pages` (public) or `/login` to sign in as the seeded admin and manage pages at `/pages/new`.

## Suggested dev flow

Work goes through two Claude Code skills (see [AGENTS.md](AGENTS.md)):

1. `/groom-feature <idea>`: interviews you about the feature, has the `architect` agent design it, and writes a numbered spec to `docs/app/features/NNN-<slug>.md`.
2. `/implement-feature NNN`: the `developer` agent builds it (models, `scaffold generate`, the hand-written code, unit tests), the `reviewer` checks the diff, and the `tester` verifies every acceptance criterion against a throwaway database with Playwright specs. `npm run usage` then shows what the run cost.

A prompt that asks for a change without one of the two skills is refused unless it says it overrides that rule.

By hand, the generator flow is:

1. `npm run scaffold module <modulename>`
2. Write the models and value objects (only them)
3. `npm run scaffold generate <modulename>`
4. Adjust the UI and the placeholder code `generate` leaves (see [docs/system/WORKFLOW.md](docs/system/WORKFLOW.md))
5. `npm run typecheck && npm run check:boundaries && npm test`
6. `npm run verify:up`, `npm run -s e2e`, `npm run verify:down` (needs Docker, and `npx playwright install chromium` once)

## License

The starter is licensed under the Apache License 2.0 — see [LICENSE](LICENSE) and [NOTICE](NOTICE). Applications built from it are yours; the license only asks that copies and derivatives of the template itself keep the license and notice files and state significant changes.