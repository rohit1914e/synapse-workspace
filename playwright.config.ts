import { defineConfig, devices } from "@playwright/test";
import { siblingDatabaseUrl } from "./tests/db-url";

const PORT = 3260;
const SYNC_PORT = 3261;
const DATABASE_URL = siblingDatabaseUrl("E2E_DATABASE_URL", "_e2e");
const SYNC_SECRET = "e2e-sync-secret-0123456789abcdef0123456789";
const shared = { DATABASE_URL, SYNC_SECRET, SYNC_PORT: String(SYNC_PORT), SYNC_INTERNAL_URL: `http://127.0.0.1:${SYNC_PORT}`, NEXT_PUBLIC_SYNC_URL: `ws://localhost:${SYNC_PORT}`, APP_URL: `http://localhost:${PORT}` };

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // The real sync server (token auth, roles and persistence in PostgreSQL). Migrations run in the app command below.
      command: "npx tsx sync-server/index.ts",
      url: `http://127.0.0.1:${SYNC_PORT}/health`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: shared,
    },
    {
      // A production build. Migrations run first because servers start before globalSetup.
      command: `npx prisma migrate deploy && npx next build && npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      timeout: 300_000,
      reuseExistingServer: false,
      env: shared,
    },
  ],
});
