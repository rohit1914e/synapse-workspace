import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { clientToken, parseDocName } from "@/lib/sync-token";
import { clientIp, rateLimit } from "@/lib/rate-limit";

/**
 * Issues a one-minute token for one Yjs document (or a workspace channel).
 * The sync server verifies the signature and then checks membership and role
 * in the database itself; this endpoint just refuses to sign for things the
 * user obviously can't open, so probing returns 404 like every other route.
 */
export async function POST(request: NextRequest) {
  // A JSON body forces a CORS preflight, so another site can't trigger this with the user's cookie.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Send JSON." }, { status: 415 });
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await rateLimit(`sync-token:${user.id}:${await clientIp()}`, 240, 60))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
  const target = typeof body?.name === "string" ? parseDocName(body.name) : null;
  if (!target) return NextResponse.json({ error: "Unknown document." }, { status: 400 });

  let workspaceId: string | null = null;
  if (target.type === "doc") {
    const doc = await db.document.findFirst({
      where: { id: target.id, workspace: { memberships: { some: { userId: user.id } } } },
      select: { workspaceId: true },
    });
    workspaceId = doc?.workspaceId ?? null;
  } else {
    const m = await db.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId: target.id } }, select: { workspaceId: true } });
    workspaceId = m?.workspaceId ?? null;
  }
  if (!workspaceId) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json(
    { token: clientToken(user.id, body!.name as string, workspaceId) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
