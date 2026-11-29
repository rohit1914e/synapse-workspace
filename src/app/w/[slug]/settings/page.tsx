import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/app/page-header";
import { DeleteWorkspace, RenameWorkspace } from "./settings-client";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/w/[slug]/settings">) {
  const { slug } = await params;
  const { workspace, role } = await requireWorkspace(slug);
  if (!can(role, "workspace.manage")) notFound();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-8">
      <PageHeader title="Settings" description="Only owners see this page." />
      <section className="mt-8" aria-labelledby="name-h">
        <h2 id="name-h" className="mb-3 text-lg font-semibold">
          Name
        </h2>
        <RenameWorkspace slug={slug} name={workspace.name} />
      </section>
      <section className="mt-10 rounded-xl border border-destructive/30 p-5" aria-labelledby="danger-h">
        <h2 id="danger-h" className="text-lg font-semibold text-destructive">
          Delete this workspace
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted-foreground">
          Deletes every document, whiteboard, version, comment, task and the activity feed, for everyone, immediately. Anyone with a document open is disconnected. This can&apos;t be undone.
        </p>
        <DeleteWorkspace slug={slug} />
      </section>
    </div>
  );
}
