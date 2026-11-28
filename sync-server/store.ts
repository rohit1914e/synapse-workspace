import pg from "pg";
import * as Y from "yjs";

export type Role = "OWNER" | "EDITOR" | "VIEWER";
export type Kind = "DOC" | "BOARD";

/**
 * PostgreSQL access for the sync server. Plain SQL over node-postgres (the
 * schema is owned by Prisma migrations in the Next app).
 *
 * Persistence model per document:
 *  - every Yjs update a client sends is appended to "DocumentUpdate" within
 *    ~100 ms, so a crash loses at most that window;
 *  - the debounced store writes the merged state to "DocumentState" and
 *    deletes the log rows it now contains (compaction).
 * Loading applies the state and then any remaining log rows; Yjs updates are
 * idempotent and commutative, so replaying a row twice is harmless.
 */
export class Store {
  readonly pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 10, options: "-c TimeZone=UTC" });
  }

  close() {
    return this.pool.end();
  }

  async member(userId: string, workspaceId: string) {
    const { rows } = await this.pool.query<{ role: Role; name: string; color: string }>(
      `SELECT m."role", u."name", u."color" FROM "Membership" m JOIN "User" u ON u."id" = m."userId"
       WHERE m."userId" = $1 AND m."workspaceId" = $2`,
      [userId, workspaceId],
    );
    return rows[0] ?? null;
  }

  async document(documentId: string) {
    const { rows } = await this.pool.query<{ workspaceId: string; kind: Kind; title: string; createdAt: Date }>(
      `SELECT "workspaceId", "kind", "title", "createdAt" FROM "Document" WHERE "id" = $1`,
      [documentId],
    );
    return rows[0] ?? null;
  }

  async load(documentId: string): Promise<{ update: Uint8Array | null; lastLogId: string | null }> {
    const [state, log] = await Promise.all([
      this.pool.query<{ state: Buffer }>(`SELECT "state" FROM "DocumentState" WHERE "documentId" = $1`, [documentId]),
      this.pool.query<{ id: string; update: Buffer }>(
        `SELECT "id"::text AS id, "update" FROM "DocumentUpdate" WHERE "documentId" = $1 ORDER BY "id"`,
        [documentId],
      ),
    ]);
    const parts: Uint8Array[] = [];
    if (state.rows[0]) parts.push(new Uint8Array(state.rows[0].state));
    for (const r of log.rows) parts.push(new Uint8Array(r.update));
    return { update: parts.length ? Y.mergeUpdates(parts) : null, lastLogId: log.rows.at(-1)?.id ?? null };
  }

  async appendUpdate(documentId: string, update: Uint8Array): Promise<string> {
    const { rows } = await this.pool.query<{ id: string }>(
      `INSERT INTO "DocumentUpdate" ("documentId", "update") VALUES ($1, $2) RETURNING "id"::text AS id`,
      [documentId, Buffer.from(update)],
    );
    return rows[0].id;
  }

  /** Writes the compacted state and drops the log rows (id <= upTo) it already contains. */
  async compact(documentId: string, state: Uint8Array, upTo: string | null) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO "DocumentState" ("documentId", "state", "updatedAt") VALUES ($1, $2, now())
         ON CONFLICT ("documentId") DO UPDATE SET "state" = EXCLUDED."state", "updatedAt" = now()`,
        [documentId, Buffer.from(state)],
      );
      if (upTo) await client.query(`DELETE FROM "DocumentUpdate" WHERE "documentId" = $1 AND "id" <= $2::bigint`, [documentId, upTo]);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  async touchDocument(documentId: string) {
    await this.pool.query(`UPDATE "Document" SET "updatedAt" = now() WHERE "id" = $1`, [documentId]);
  }

  async insertVersion(documentId: string, kind: "AUTO" | "MANUAL" | "BACKUP", name: string | null, state: Uint8Array, userId: string | null) {
    const id = `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    await this.pool.query(
      `INSERT INTO "DocumentVersion" ("id", "documentId", "kind", "name", "state", "byteLength", "createdById")
       VALUES ($1, $2, $3::"VersionKind", $4, $5, $6, $7)`,
      [id, documentId, kind, name, Buffer.from(state), state.byteLength, userId],
    );
    return id;
  }

  async version(versionId: string) {
    const { rows } = await this.pool.query<{ documentId: string; name: string | null; kind: string; createdAt: Date; state: Buffer }>(
      `SELECT "documentId", "name", "kind", "createdAt", "state" FROM "DocumentVersion" WHERE "id" = $1`,
      [versionId],
    );
    return rows[0] ?? null;
  }

  async latestVersion(documentId: string) {
    const { rows } = await this.pool.query<{ createdAt: Date; state: Buffer }>(
      `SELECT "createdAt", "state" FROM "DocumentVersion" WHERE "documentId" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [documentId],
    );
    return rows[0] ?? null;
  }

  /** One "edited" event per person per document per window, so the feed isn't a keystroke log. */
  async recordEdited(workspaceId: string, documentId: string, kind: Kind, title: string, userId: string, userName: string, windowMinutes: number) {
    await this.pool.query(
      `INSERT INTO "Activity" ("workspaceId", "actorId", "actorName", "verb", "targetType", "targetId", "data")
       SELECT $1, $2, $3, 'document.edited', 'document', $4, $5::jsonb
       WHERE NOT EXISTS (
         SELECT 1 FROM "Activity" WHERE "workspaceId" = $1 AND "actorId" = $2 AND "targetId" = $4
           AND "verb" IN ('document.edited', 'document.created') AND "createdAt" > now() - make_interval(mins => $6)
       )`,
      [workspaceId, userId, userName, documentId, JSON.stringify({ title, kind }), windowMinutes],
    );
  }
}
