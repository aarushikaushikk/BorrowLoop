import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { defineConfig } from "vitest/config";

/**
 * Database suites (prisma/*.test.ts, the "db" project) read TEST_DATABASE_URL. Load it from `.env.test` only — never `.env`,
 * which holds real service credentials.
 *
 * - The path is explicit, so a DOTENV_PATH variable can't redirect this to `.env`.
 * - The file is parsed into a throwaway object, not `process.env`, and only
 *   TEST_DATABASE_URL is forwarded to tests, even if more keys are added later.
 * - A value already set in the shell wins over the file.
 * - If `.env.test` is missing, nothing is set and those suites skip as before.
 */
function loadTestDatabaseEnv(): Record<string, string> {
  if (process.env.TEST_DATABASE_URL) {
    return { TEST_DATABASE_URL: process.env.TEST_DATABASE_URL };
  }
  const fromFile: Record<string, string> = {};
  loadDotenv({
    path: fileURLToPath(new URL("./.env.test", import.meta.url)),
    processEnv: fromFile,
    quiet: true,
  });
  return fromFile.TEST_DATABASE_URL ? { TEST_DATABASE_URL: fromFile.TEST_DATABASE_URL } : {};
}

/** Database suites that live under src/ rather than prisma/. */
const DATABASE_SUITES_IN_SRC = ["src/lib/item-photos.test.ts"];

export default defineConfig({
  resolve: {
    // The `@/*` → `./src/*` alias from tsconfig.json.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // Unit tests target server-side logic (guards, validation, domain rules),
    // so they run in Node rather than a browser-like DOM environment.
    environment: "node",
    restoreMocks: true,
    // Two projects, so `npm test` never touches a database:
    // - "unit" (`npm test`): src/**, with no database URL at all.
    // - "db" (`npm run test:db`): prisma/** plus the database suites that live
    //   under src/, run by a human against the test database. Only this
    //   project gets TEST_DATABASE_URL.
    // `npm run test:coverage` runs both.
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["src/**/*.test.ts"], exclude: DATABASE_SUITES_IN_SRC },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: ["prisma/**/*.test.ts", ...DATABASE_SUITES_IN_SRC],
          env: loadTestDatabaseEnv(),
        },
      },
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      // Server modules, shared validation, the proxy, Server Actions, and
      // server-rendered content components. Pages and layouts are covered by
      // end-to-end tests instead (Vitest can't render async Server Components
      // inside Suspense).
      include: [
        "src/server/**/*.ts",
        "src/lib/**/*.ts",
        "src/proxy.ts",
        "src/app/**/actions.ts",
        "src/app/**/*-content.tsx",
      ],
      exclude: ["src/**/*.test.ts", "src/test/**", "src/generated/**"],
      // The 70% threshold (docs/testing.md) is enforced once application
      // tests exist.
    },
  },
});
