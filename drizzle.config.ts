import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
  // `leads`, `site_previews`, `library_progress` and `library_events` are
  // owned by the marketing app (its lib/*-schema.ts and scripts/*.sql) and
  // live in the same Neon database. Excluding them here guarantees
  // drizzle-kit push/generate can never drop or alter the marketing app's
  // tables or columns.
  tablesFilter: ["!leads", "!site_previews", "!library_progress", "!library_events"],
});
