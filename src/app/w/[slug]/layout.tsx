import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { Shell } from "@/components/app/shell";

export default async function WorkspaceLayout({ children, params }: LayoutProps<"/w/[slug]">) {
  const { slug } = await params;
  const { user, role, workspace } = await requireWorkspace(slug);
  const [memberships, unread] = await Promise.all([
    db.membership.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { workspace: { select: { slug: true, name: true } } } }),
    db.notification.count({ where: { userId: user.id, workspaceId: workspace.id, readAt: null } }),
  ]);
  return (
    <Shell
      workspace={{ id: workspace.id, slug: workspace.slug, name: workspace.name }}
      workspaces={memberships.map((m) => m.workspace)}
      user={user}
      role={role}
      unread={unread}
    >
      {children}
    </Shell>
  );
}
