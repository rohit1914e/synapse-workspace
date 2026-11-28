import "server-only";
import { internalToken } from "@/lib/sync-token";
import { ActionError } from "@/lib/errors";

const BASE = () => process.env.SYNC_INTERNAL_URL ?? `http://127.0.0.1:${process.env.SYNC_PORT ?? 3161}`;

/** Calls one of the sync server's internal endpoints, authenticated with a 30-second internal token. */
export async function syncCall<T>(path: string, body: Record<string, unknown>, timeoutMs = 8000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE()}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${internalToken()}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    throw new ActionError("The sync server isn't reachable, so nothing was changed. Try again in a moment.", "unavailable");
  }
  if (res.status === 404) throw new ActionError("That version no longer exists.", "not_found");
  if (!res.ok) throw new ActionError("The sync server refused the request, so nothing was changed.", "unavailable");
  return (await res.json()) as T;
}

/**
 * Tells everyone in the workspace that something changed (tasks, comments, the feed),
 * so their open pages refresh. Best effort: if the sync server is down, pages
 * simply show the change on their next load.
 */
export async function notifyWorkspace(workspaceId: string, topic: string, id?: string) {
  try {
    await syncCall("/internal/broadcast", { workspaceId, topic, id }, 1500);
  } catch {
    // not fatal
  }
}

/** Closes live connections whose access changed; they reconnect with re-checked permissions. */
export async function revokeConnections(match: { workspaceId?: string; userId?: string; documentId?: string }) {
  try {
    await syncCall("/internal/revoke", match, 1500);
  } catch {
    // Not fatal: the next reconnect re-checks the database anyway.
  }
}
