# Database migrations

A migration changes the database on the phone from one version to the next. Each version has one file: `v1.ts` creates the full database for a new install, `v2.ts` changes v1 to v2, and so on. `../schema.ts` runs the missing files in order when the app starts.

## When you need one

Add a migration when you change what SQLite stores:

- add, remove, or rename a table or column,
- add an index, a constraint, a trigger, or a search table,
- move or convert stored values.

You do not need one for a change to TypeScript, UI text, or a query.

## Add a migration

This example adds an optional `archived_at` column.

1. Create `v2.ts` with only the step from v1 to v2. Use the `schema` argument. Do not write `main`.

   ```ts
   import type { SchemaDatabase } from "../schema.ts";

   export async function migrateToV2(db: SchemaDatabase, schema: string): Promise<void> {
     await db.execAsync(`ALTER TABLE ${schema}.entries ADD COLUMN archived_at INTEGER`);
   }
   ```

2. Register it in `../schema.ts`. The database version comes from the last item in this list.

   ```ts
   const MIGRATIONS: readonly DatabaseMigration[] = [
     { version: 1, up: migrateToV1 },
     { version: 2, up: migrateToV2 },
   ];
   ```

3. Update the row types and the code that reads and writes the data.
4. If people must keep the new data after a restore, add it to the backup export, import, and types, and to the Google Drive backup. Restore writes a fixed list of columns, so it drops a new column without an error. Backups have their own version, `ARCHIVE_SCHEMA_VERSION`. Increase it when an older app must not open the new backups.
5. Test a new install, and test an upgrade from v1 with data in it.

## Rules

- Never edit, delete, or renumber a released file.
- Put unrelated changes in separate migrations.
- Use only the database in a migration. Do not use app state or the network.
- Do not change `PRAGMA foreign_keys` in a migration. The runner turns it off before the migrations and on after them.

Each migration runs in a transaction. If it fails, the database keeps its old version and data.
