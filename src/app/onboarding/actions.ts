"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { ActionError } from "@/lib/errors";
import { createWorkspace } from "@/lib/workspaces";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { fieldErrors, workspaceSchema } from "@/lib/validation";
import type { FormState } from "@/components/form";

export async function createWorkspaceAction(_prev: FormState | undefined, formData: FormData): Promise<FormState> {
  const user = await requireUser("/onboarding");
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const values = { name: raw.name ?? "", slug: raw.slug ?? "" };
  if (!(await rateLimit(`workspace:${user.id}:${await clientIp()}`, 10, 3600))) {
    return { message: "You've created a lot of workspaces in the last hour. Try again later.", values };
  }
  const parsed = workspaceSchema.safeParse(raw);
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };
  let slug: string;
  try {
    slug = (await createWorkspace(user, parsed.data)).slug;
  } catch (e) {
    if (e instanceof ActionError) return { errors: { slug: e.message }, values };
    throw e;
  }
  redirect(`/w/${slug}`);
}
