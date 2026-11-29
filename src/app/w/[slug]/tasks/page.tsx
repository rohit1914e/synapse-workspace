import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/app/page-header";
import { Kanban, type TaskCard } from "@/components/tasks/kanban";

export const metadata: Metadata = { title: "Tasks" };

export default async function TasksPage({ params }: PageProps<"/w/[slug]/tasks">) {
  const { slug } = await params;
  const { workspace, role } = await requireWorkspace(slug);
  const [tasks, members, documents] = await Promise.all([
    db.task.findMany({
      where: { workspaceId: workspace.id },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      include: { assignee: { select: { id: true, name: true, color: true } }, docLinks: { include: { document: { select: { id: true, title: true, kind: true } } } } },
    }),
    db.membership.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "asc" }, select: { user: { select: { id: true, name: true, color: true } } } }),
    db.document.findMany({ where: { workspaceId: workspace.id }, orderBy: { title: "asc" }, select: { id: true, title: true, kind: true } }),
  ]);
  const cards: TaskCard[] = tasks.map((t) => ({
    id: t.id,
    number: t.number,
    title: t.title,
    description: t.description,
    status: t.status,
    version: t.version,
    assignee: t.assignee,
    dueDate: t.dueDate ? t.dueDate.toISOString().slice(0, 10) : null,
    docs: t.docLinks.map((l) => l.document),
  }));
  const canEdit = can(role, "tasks.edit");
  // Remount the board when the server's data changes (a move here or on someone else's screen).
  const key = tasks.map((t) => `${t.id}:${t.version}:${t.status}`).join("|");
  return (
    <div className="px-4 py-8 sm:px-8">
      <PageHeader
        title="Tasks"
        description={canEdit ? "Drag cards between columns, or open one to assign it, set a due date and link documents. Everyone's board updates live." : "Everyone's changes show up here live. Editors can move and edit tasks."}
      />
      <div className="mt-6">
        <Kanban key={key} slug={slug} tasks={cards} canEdit={canEdit} members={members.map((m) => m.user)} documents={documents} />
      </div>
    </div>
  );
}
