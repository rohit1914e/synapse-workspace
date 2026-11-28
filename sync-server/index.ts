import "dotenv/config";
import { createSyncServer } from "./server";

/**
 * The Synapse sync server: a Hocuspocus (y-websocket compatible) WebSocket
 * server that authenticates every document connection, enforces read-only
 * access for viewers and persists Yjs documents to PostgreSQL.
 *   npm run sync        (or npm run dev:sync to restart on changes)
 */
const databaseUrl = process.env.DATABASE_URL;
const secret = process.env.SYNC_SECRET;
if (!databaseUrl) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
if (!secret || secret.length < 32) throw new Error("SYNC_SECRET must be set to at least 32 characters.");

const port = Number(process.env.SYNC_PORT ?? process.env.PORT ?? 3161);
const sync = createSyncServer({
  databaseUrl,
  secret,
  port,
  autoVersionMs: Number(process.env.SYNC_AUTO_VERSION_MINUTES ?? 10) * 60_000,
});

sync.start().then(
  () => console.log(`[sync] Synapse sync server ready on ws://localhost:${port}`),
  (e) => {
    console.error("[sync] failed to start", e);
    process.exit(1);
  },
);

const shutdown = async () => {
  console.log("[sync] shutting down, saving open documents");
  await sync.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
