import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/auth";
import { activityPage } from "@/lib/activity-query";
import { ActivityList } from "@/components/app/activity-list";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Activity" };

export default async function ActivityPage({ params, searchParams }: PageProps<"/w/[slug]/activity">) {
  const { slug } = await params;
  const { before } = await searchParams;
  const { workspace } = await requireWorkspace(slug);
  const cursor = typeof before === "string" && /^\d{1,18}$/.test(before) ? BigInt(before) : undefined;
  const feed = await activityPage(workspace.id, { take: 40, before: cursor });
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-8">
      <PageHeader title="Activity" description="Everything that happened in this workspace, newest first. Entries are permanent: nobody can edit or delete them." />
      <div className="mt-6">
        {feed.rows.length === 0 ? <p className="text-sm text-muted-foreground">No activity {cursor ? "before this point" : "yet"}.</p> : <ActivityList slug={slug} {...feed} />}
      </div>
      <div className="mt-6 flex gap-2">
        {cursor && (
          <Button asChild variant="outline">
            <Link href={`/w/${slug}/activity`}>Back to newest</Link>
          </Button>
        )}
        {feed.next && (
          <Button asChild variant="outline">
            <Link href={`/w/${slug}/activity?before=${feed.next}`}>Older</Link>
          </Button>
        )}
      </div>
    </div>
  );
}
