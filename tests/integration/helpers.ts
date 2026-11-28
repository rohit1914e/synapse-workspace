import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { db } from "@/lib/db";
import { clientToken, docName } from "@/lib/sync-token";
import { createSyncServer } from "../../sync-server/server";
import type { Role } from "@/generated/prisma/enums";

export const ALL_TABLES = `"Activity","TaskDocument","Task","Notification","CommentMention","Comment","DocumentVersion","DocumentUpdate","DocumentState","Document","Invitation","Membership","Workspace","Session","User","RateLimit"`;

export async function resetDb() {
  await db.$executeRawUnsafe(`TRUNCATE ${ALL_TABLES} CASCADE`);
}

const rnd = () => Math.random().toString(36).slice(2, 8);

export async function makeUser(name = "Test User") {
  return db.user.create({ data: { name, email: `${rnd()}@example.test`, passwordHash: "x", color: "#8ec9ff" } });
}

export async function makeWorkspace(members: { role: Role; name?: string }[] = [{ role: "OWNER" }]) {
  const workspace = await db.workspace.create({ data: { name: "Test space", slug: `t-${rnd()}` } });
  const users = [];
  for (const m of members) {
    const u = await makeUser(m.name ?? m.role.toLowerCase());
    await db.membership.create({ data: { userId: u.id, workspaceId: workspace.id, role: m.role } });
    users.push(u);
  }
  return { workspace, users };
}

export async function makeDocument(workspaceId: string, createdById: string, kind: "DOC" | "BOARD" = "DOC") {
  return db.document.create({ data: { workspaceId, createdById, kind, title: kind === "DOC" ? "Spec" : "Board" } });
}

export async function startSync(extra: Partial<Parameters<typeof createSyncServer>[0]> = {}) {
  const sync = createSyncServer({
    databaseUrl: process.env.DATABASE_URL!,
    secret: process.env.SYNC_SECRET!,
    port: 0,
    debounce: 200,
    maxDebounce: 1000,
    logFlushMs: 20,
    quiet: true,
    ...extra,
  });
  const port = await sync.start();
  return { sync, port, url: `ws://127.0.0.1:${port}`, http: `http://127.0.0.1:${port}` };
}

/** A real Yjs client over a real WebSocket, authenticating like the browser does. */
export function connect(url: string, documentName: string, userId: string, workspaceId: string, token?: string) {
  const doc = new Y.Doc();
  const events = { authFailed: [] as string[], denied: 0 };
  const provider = new HocuspocusProvider({
    url,
    name: documentName,
    document: doc,
    token: token ?? (() => clientToken(userId, documentName, workspaceId)),
    onAuthenticationFailed: ({ reason }) => events.authFailed.push(reason),
  });
  return { doc, provider, events };
}

export const docClient = (url: string, documentId: string, userId: string, workspaceId: string) => connect(url, docName(documentId), userId, workspaceId);

export function waitFor(check: () => boolean, timeout = 8000, label = "condition"): Promise<void> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (check()) return resolve();
      if (Date.now() - started > timeout) return reject(new Error(`timed out waiting for ${label}`));
      setTimeout(tick, 20);
    };
    tick();
  });
}

export const synced = (p: HocuspocusProvider) => waitFor(() => p.isSynced, 8000, "sync");
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
