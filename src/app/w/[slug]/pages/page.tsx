import type { Metadata } from "next";
import Link from "next/link";
import { FileText, PenTool } from "lucide-react";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { timeAgo } from "@/lib/format";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { NewPageDialog } from "@/components/app/new-page-dialog";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Documents and boards" };

export default async function PagesList({ params, searchParams }: PageProps<"/w/[slug]/pages">) {
  const { slug } = await params;
  const { kind } = await searchParams;
  const { workspace, role } = await requireWorkspace(slug);
  const filter = kind === "DOC" || kind === "BOARD" ? kind : undefined;
  const docs = await db.document.findMany({
    where: { workspaceId: workspace.id, ...(filter ? { kind: filter } : {}) },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, kind: true, updatedAt: true, _count: { select: { comments: { where: { resolvedAt: null, parentId: null } } } } },
  });
  const tabs = [
    { label: "All", value: undefined },
    { label: "Documents", value: "DOC" },
    { label: "Whiteboards", value: "BOARD" },
  ];
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <PageHeader
        title="Documents and boards"
        description="Open one to edit it with whoever else is there. Changes save as you type."
        actions={can(role, "content.edit") ? <NewPageDialog slug={slug} /> : null}
      />
      <nav aria-label="Filter" className="mt-6 flex gap-1">
        {tabs.map((t) => (
          <Link
            key={t.label}
            href={t.value ? `?kind=${t.value}` : "?"}
            aria-current={filter === t.value ? "page" : undefined}
            className={cn("rounded-md px-3 py-1.5 text-sm", filter === t.value ? "bg-raised text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {docs.length === 0 ? (
        <div className="mt-6">
          <EmptyState title={filter === "BOARD" ? "No whiteboards yet" : filter === "DOC" ? "No documents yet" : "Nothing here yet"} action={can(role, "content.edit") ? <NewPageDialog slug={slug} defaultKind={filter ?? "DOC"} label="Create the first one" /> : null}>
            {can(role, "content.edit") ? "Start a document for notes and specs, or a whiteboard to sketch an idea." : "When an editor creates a document or whiteboard, it appears here."}
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {docs.map((d) => (
            <li key={d.id}>
              <Link href={`/w/${slug}/d/${d.id}`} className="group flex h-full flex-col rounded-lg border border-border bg-card p-4 transition-colors hover:border-input hover:bg-raised">
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {d.kind === "DOC" ? <FileText className="size-3.5 text-sky" aria-hidden="true" /> : <PenTool className="size-3.5 text-amber" aria-hidden="true" />}
                  {d.kind === "DOC" ? "Document" : "Whiteboard"}
                </span>
                <span className="mt-2 line-clamp-2 font-semibold group-hover:text-pink">{d.title}</span>
                <span className="mt-auto pt-4 text-xs text-muted-foreground">
                  Changed {timeAgo(d.updatedAt)}
                  {d._count.comments > 0 && `, ${d._count.comments} open ${d._count.comments === 1 ? "comment" : "comments"}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
