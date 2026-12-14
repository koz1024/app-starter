# App conventions and known traps

Things specific to **this app** that a change to a controller or service will run into. The kit's conventions (form parsing, errors and status codes, cross-entity checks, the local database) are in [docs/system/CONVENTIONS.md](../system/CONVENTIONS.md); this file only covers what the app adds on top.

## Roles

- `admin` (the seeded account) and `user` (everyone who registers). `@Roles('authenticated')` and `@Roles('owner')` admit both.

## Known traps in this repo

None yet.
