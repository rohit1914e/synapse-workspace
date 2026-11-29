"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { acceptInvitation } from "@/lib/members";
import { ActionError } from "@/lib/errors";
import { notifyWorkspace } from "@/lib/sync-client";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export async function acceptInviteAction(token: string): Promise<{ message: string } | void> {
  const user = await requireUser(`/invite/${token}`);
  if (!(await rateLimit(`invite-accept:${user.id}:${await clientIp()}`, 20, 3600))) return { message: "Too many attempts. Try again later." };
  let slug: string;
  try {
    const res = await acceptInvitation(user, String(token));
    slug = res.workspace.slug;
    if (!res.alreadyMember) await notifyWorkspace(res.workspace.id, "members");
  } catch (e) {
    if (e instanceof ActionError) return { message: e.message };
    throw e;
  }
  redirect(`/w/${slug}`);
}
