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

## suggested dev flow

1. Clone the starter
2. `npm run scaffold module <modulename>`
3. Create/adjust needed models and value objects (only them)
4. `npm run scaffold generate <modulename>`
5. Adjust UI
6. `npm run start:dev`

## License

The starter is licensed under the Apache License 2.0 — see [LICENSE](../../LICENSE) and [NOTICE](../../NOTICE). Applications built from it are yours; the license only asks that copies and derivatives of the template itself keep the license and notice files and state significant changes.