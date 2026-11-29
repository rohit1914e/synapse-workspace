import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

/** The binary Yjs state of one saved version, for the read-only preview. Members only; 404 otherwise. */
export async function GET(_request: Request, { params }: RouteContext<"/api/w/[slug]/versions/[versionId]">) {
  const { slug, versionId } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const version = await db.documentVersion.findFirst({
    where: { id: versionId, document: { workspace: { slug, memberships: { some: { userId: user.id } } } } },
    select: { state: true },
  });
  if (!version) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return new Response(new Uint8Array(version.state), {
    headers: { "Content-Type": "application/octet-stream", "Cache-Control": "private, max-age=31536000, immutable" },
  });
}
