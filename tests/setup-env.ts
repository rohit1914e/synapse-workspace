import { siblingDatabaseUrl } from "./db-url";

process.env.DATABASE_URL = siblingDatabaseUrl("TEST_DATABASE_URL", "_test");
// A fixed, test-only secret; real deployments read SYNC_SECRET from the environment.
process.env.SYNC_SECRET ??= "test-only-sync-secret-not-for-production-000";
