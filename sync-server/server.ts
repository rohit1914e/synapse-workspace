import type { IncomingMessage, ServerResponse } from "node:http";
import { Server, type Document } from "@hocuspocus/server";
import * as Y from "yjs";
import { channelName, docName, parseDocName, verifySyncToken } from "../src/lib/sync-token";
import { restoreContent } from "../src/lib/yjs-content";
import { Store, type Kind, type Role } from "./store";

export type SyncContext = {
  userId: string;
  userName: string;
  color: string;
  workspaceId: string;
  role: Role;
  documentId: string | null;
  kind: Kind | null;
  /** Set on the server's own direct connections (restore, snapshots). */
  system?: boolean;
};

export type SyncServerOptions = {
  databaseUrl: string;
  secret: string;
  port: number;
  /** Debounce before a document's merged state is written (ms). */
  debounce?: number;
  maxDebounce?: number;
  /** Minimum age of the latest version before an automatic one is taken (ms). */
  autoVersionMs?: number;
  /** Delay before buffered updates are appended to the log (ms). */
  logFlushMs?: number;
  quiet?: boolean;
};

type DocTracking = {
  pending: Uint8Array[];
  timer: NodeJS.Timeout | null;
  flushing: Promise<void>;
  lastLogId: string | null;
  editors: Map<string, string>;
};

const BODY_LIMIT = 16 * 1024;

export function createSyncServer(opts: SyncServerOptions) {
  const store = new Store(opts.databaseUrl);
  const tracking = new Map<string, DocTracking>();
  const autoVersionMs = opts.autoVersionMs ?? 10 * 60_000;
  const logFlushMs = opts.logFlushMs ?? 100;
  const log = (...args: unknown[]) => {
    if (!opts.quiet) console.log("[sync]", ...args);
  };

  const track = (documentId: string): DocTracking => {
    let t = tracking.get(documentId);
    if (!t) {
      t = { pending: [], timer: null, flushing: Promise.resolve(), lastLogId: null, editors: new Map() };
      tracking.set(documentId, t);
    }
    return t;
  };

  /** Appends buffered updates as one merged row. Serialised per document. */
  const flushLog = (documentId: string): Promise<void> => {
    const t = track(documentId);
    if (t.timer) {
      clearTimeout(t.timer);
      t.timer = null;
    }
    t.flushing = t.flushing.then(async () => {
      if (t.pending.length === 0) return;
      const batch = t.pending.splice(0);
      try {
        t.lastLogId = await store.appendUpdate(documentId, Y.mergeUpdates(batch));
      } catch (e) {
        // The document was deleted: nothing to keep. Otherwise keep the updates for the
        // next attempt; the in-memory doc still has them and the next store writes them too.
        if ((e as { code?: string }).code === "23503") return;
        t.pending.unshift(...batch);
        console.error("[sync] failed to append update", documentId, e);
      }
    });
    return t.flushing;
  };

  const server = new Server<SyncContext>({
    name: "synapse-sync",
    port: opts.port,
    quiet: true,
    stopOnSignals: false,
    debounce: opts.debounce ?? 2000,
    maxDebounce: opts.maxDebounce ?? 10_000,
    timeout: 30_000,
    // A single message larger than this (e.g. a pasted novel) is refused.
    websocketOptions: { maxPayload: 2 * 1024 * 1024 },

    async onAuthenticate({ token, documentName, connectionConfig }) {
      const target = parseDocName(documentName);
      if (!target) throw new Error("unknown document");
      let claims;
      try {
        claims = verifySyncToken(token, opts.secret);
      } catch (e) {
        log("auth rejected:", (e as Error).message);
        throw new Error("invalid token");
      }
      if (claims.aud !== "client" || claims.doc !== documentName) throw new Error("token is for another document");
      // The token only says who is asking. Access is decided here, from the database,
      // on every connection, so a removed member or a demoted editor can't reuse old rights.
      const member = await store.member(claims.sub, claims.ws);
      if (!member) throw new Error("not a member");
      let kind: Kind | null = null;
      if (target.type === "doc") {
        const doc = await store.document(target.id);
        if (!doc || doc.workspaceId !== claims.ws) throw new Error("not found");
        kind = doc.kind;
      } else if (target.id !== claims.ws) {
        throw new Error("not found");
      }
      // Viewers can read and show presence but every document write is refused by the server.
      // The workspace channel only carries presence and notifications, so nobody writes to it.
      connectionConfig.readOnly = member.role === "VIEWER" || target.type === "ws";
      const context: SyncContext = {
        userId: claims.sub,
        userName: member.name,
        color: member.color,
        workspaceId: claims.ws,
        role: member.role,
        documentId: target.type === "doc" ? target.id : null,
        kind,
      };
      return context;
    },

    // Presence identity comes from the server, not the client: whatever name or colour a
    // client puts in its awareness state is overwritten with the authenticated user's.
    async beforeHandleAwareness({ states, context }) {
      if (!context || context.system) return;
      for (const state of states.values()) {
        if (state && typeof state === "object") state.user = { id: context.userId, name: context.userName, color: context.color, role: context.role };
      }
    },

    async onLoadDocument({ documentName }) {
      const target = parseDocName(documentName);
      if (!target || target.type !== "doc") return;
      const doc = await store.document(target.id);
      if (!doc) throw new Error("not found");
      const { update, lastLogId } = await store.load(target.id);
      track(target.id).lastLogId = lastLogId;
      return update ?? undefined;
    },

    async onChange({ documentName, update, context }) {
      const target = parseDocName(documentName);
      if (!target || target.type !== "doc") return;
      const t = track(target.id);
      t.pending.push(update);
      if (context?.userId && !context.system) t.editors.set(context.userId, context.userName);
      t.timer ??= setTimeout(() => void flushLog(target.id), logFlushMs);
    },

    async onStoreDocument({ documentName, document }) {
      const target = parseDocName(documentName);
      if (!target || target.type !== "doc") return;
      await persist(target.id, document);
    },

    async afterUnloadDocument({ documentName }) {
      const target = parseDocName(documentName);
      if (target?.type === "doc") {
        const t = tracking.get(target.id);
        if (t && t.pending.length === 0 && !t.timer) tracking.delete(target.id);
      }
    },

    async onRequest({ request, response }) {
      const handled = await handleHttp(request, response);
      // Rejecting with no error tells Hocuspocus the response has been sent.
      if (handled) return Promise.reject();
    },
  });

  async function persist(documentId: string, document: Y.Doc) {
    const t = track(documentId);
    await flushLog(documentId);
    const upTo = t.lastLogId;
    const state = Y.encodeStateAsUpdate(document);
    const meta = await store.document(documentId);
    if (!meta) return; // deleted while open; nothing to keep
    await store.compact(documentId, state, upTo);
    const editors = Array.from(t.editors.entries());
    t.editors.clear();
    if (editors.length > 0) {
      await store.touchDocument(documentId);
      for (const [userId, userName] of editors) {
        await store.recordEdited(meta.workspaceId, documentId, meta.kind, meta.title, userId, userName, 30);
      }
      broadcast(meta.workspaceId, { topic: "activity" });
      await maybeAutoVersion(documentId, document, meta.createdAt);
    }
  }

  /** Periodic snapshots: at most one per interval, and only when the content changed. */
  async function maybeAutoVersion(documentId: string, document: Y.Doc, createdAt: Date) {
    const latest = await store.latestVersion(documentId);
    const since = latest ? latest.createdAt : createdAt;
    if (Date.now() - since.getTime() < autoVersionMs) return;
    if (latest) {
      const prev = new Y.Doc();
      Y.applyUpdate(prev, new Uint8Array(latest.state));
      const same = Buffer.from(Y.encodeStateVector(prev)).equals(Buffer.from(Y.encodeStateVector(document)));
      prev.destroy();
      if (same) return;
    }
    await store.insertVersion(documentId, "AUTO", null, Y.encodeStateAsUpdate(document), null);
  }

  function broadcast(workspaceId: string, payload: Record<string, unknown>) {
    const channel = server.hocuspocus.documents.get(channelName(workspaceId));
    channel?.broadcastStateless(JSON.stringify(payload));
  }

  /** Closes the sockets of matching connections; their providers reconnect and re-authenticate. */
  function revoke(match: { userId?: string; workspaceId?: string; documentId?: string }) {
    let closed = 0;
    server.hocuspocus.documents.forEach((document: Document) => {
      for (const connection of document.getConnections()) {
        const c = connection.context as SyncContext;
        if (match.documentId && c.documentId !== match.documentId) continue;
        if (match.workspaceId && c.workspaceId !== match.workspaceId) continue;
        if (match.userId && c.userId !== match.userId) continue;
        (connection.webSocket as { close: (code?: number, reason?: string) => void }).close(4403, "access-changed");
        closed++;
      }
    });
    return closed;
  }

  async function withDoc<T>(documentId: string, userId: string | null, fn: (doc: Document, kind: Kind) => Promise<T> | T) {
    const meta = await store.document(documentId);
    if (!meta) throw new HttpError(404, "document not found");
    const context: SyncContext = {
      userId: userId ?? "system",
      userName: "system",
      color: "",
      workspaceId: meta.workspaceId,
      role: "OWNER",
      documentId,
      kind: meta.kind,
      system: true,
    };
    const conn = await server.hocuspocus.openDirectConnection(docName(documentId), context);
    try {
      return await fn(conn.document!, meta.kind);
    } finally {
      await conn.disconnect();
    }
  }

  async function handleHttp(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const url = new URL(request.url ?? "/", "http://sync.local");
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify(body));
    };
    if (url.pathname === "/health") {
      send(200, { ok: true, documents: server.hocuspocus.getDocumentsCount(), connections: server.hocuspocus.getConnectionsCount() });
      return true;
    }
    if (!url.pathname.startsWith("/internal/")) {
      send(404, { error: "not found" });
      return true;
    }
    try {
      if (request.method !== "POST") throw new HttpError(405, "method not allowed");
      const auth = request.headers.authorization ?? "";
      try {
        const claims = verifySyncToken(auth.replace(/^Bearer /, ""), opts.secret);
        if (claims.aud !== "internal") throw new Error();
      } catch {
        throw new HttpError(401, "unauthorized");
      }
      const body = await readJson(request);
      const str = (k: string) => {
        const v = body[k];
        if (typeof v !== "string" || v.length === 0 || v.length > 200) throw new HttpError(400, `${k} is required`);
        return v;
      };
      const optStr = (k: string) => (typeof body[k] === "string" && body[k] ? (body[k] as string).slice(0, 200) : null);

      switch (url.pathname) {
        case "/internal/versions": {
          const documentId = str("documentId");
          const id = await withDoc(documentId, optStr("userId"), (doc) =>
            store.insertVersion(documentId, "MANUAL", optStr("name"), Y.encodeStateAsUpdate(doc), optStr("userId")),
          );
          send(200, { id });
          return true;
        }
        case "/internal/restore": {
          const documentId = str("documentId");
          const version = await store.version(str("versionId"));
          if (!version || version.documentId !== documentId) throw new HttpError(404, "version not found");
          const backupId = await withDoc(documentId, optStr("userId"), async (doc, kind) => {
            // Keep what is being replaced, so a restore can itself be undone.
            const label = version.name ?? `autosave from ${version.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
            const id = await store.insertVersion(documentId, "BACKUP", `Before restoring ${label}`, Y.encodeStateAsUpdate(doc), optStr("userId"));
            doc.transact(() => restoreContent(kind, doc, new Uint8Array(version.state)), { source: "local", context: { system: true } });
            return id;
          });
          send(200, { backupId });
          return true;
        }
        case "/internal/broadcast": {
          broadcast(str("workspaceId"), { topic: str("topic"), id: optStr("id") });
          send(200, { ok: true });
          return true;
        }
        case "/internal/revoke": {
          const match = { userId: optStr("userId") ?? undefined, workspaceId: optStr("workspaceId") ?? undefined, documentId: optStr("documentId") ?? undefined };
          if (!match.userId && !match.workspaceId && !match.documentId) throw new HttpError(400, "nothing to match");
          send(200, { closed: revoke(match) });
          return true;
        }
        default:
          throw new HttpError(404, "not found");
      }
    } catch (e) {
      if (e instanceof HttpError) send(e.status, { error: e.message });
      else {
        console.error("[sync] internal request failed", e);
        send(500, { error: "internal error" });
      }
      return true;
    }
  }

  return {
    server,
    store,
    async start() {
      await server.listen();
      log(`listening on ${server.address.port}`);
      return server.address.port;
    },
    async stop() {
      await server.destroy();
      for (const id of tracking.keys()) await flushLog(id);
      await store.close();
    },
  };
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on("data", (c: Buffer) => {
      size += c.length;
      if (size > BODY_LIMIT) {
        reject(new HttpError(413, "body too large"));
        request.destroy();
      } else chunks.push(c);
    });
    request.on("end", () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        resolve(v && typeof v === "object" && !Array.isArray(v) ? v : {});
      } catch {
        reject(new HttpError(400, "invalid JSON"));
      }
    });
    request.on("error", reject);
  });
}
