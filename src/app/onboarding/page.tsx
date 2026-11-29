import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { Brand } from "@/components/brand";
import { WorkspaceForm } from "./form";

export const metadata: Metadata = { title: "New workspace" };

export default async function OnboardingPage() {
  const user = await requireUser("/onboarding");
  const count = await db.membership.count({ where: { userId: user.id } });
  return (
    <div className="blueprint grid min-h-dvh place-items-center px-4 py-12">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 sm:p-8">
        <Brand />
        <h1 className="mt-8 text-3xl font-bold">Start a workspace</h1>
        <p className="mt-2 text-muted-foreground">
          A workspace holds your team&apos;s documents, whiteboards and tasks. You&apos;ll be its owner and can invite people next.
        </p>
        <WorkspaceForm />
        {count > 0 && (
          <p className="mt-6 text-sm text-muted-foreground">
            Or{" "}
            <Link href="/w" className="text-pink underline-offset-4 hover:underline">
              go back to your workspaces
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
