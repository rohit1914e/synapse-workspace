import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/auth";
import { can, ROLE_DESCRIPTION, ROLE_LABEL } from "@/lib/permissions";
import { timeAgo } from "@/lib/format";
import { PageHeader } from "@/components/app/page-header";
import { InviteDialog, MemberRow, RevokeInvite } from "./members-client";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage({ params }: PageProps<"/w/[slug]/members">) {
  const { slug } = await params;
  const { workspace, role, user } = await requireWorkspace(slug);
  const isOwner = can(role, "members.manage");
  const [members, invites] = await Promise.all([
    db.membership.findMany({ where: { workspaceId: workspace.id }, orderBy: [{ role: "asc" }, { createdAt: "asc" }], include: { user: { select: { id: true, name: true, email: true, color: true } } } }),
    isOwner
      ? db.invitation.findMany({ where: { workspaceId: workspace.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } })
      : Promise.resolve([]),
  ]);
  const ownerCount = members.filter((m) => m.role === "OWNER").length;
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
      <PageHeader title="Members" description={`${members.length} ${members.length === 1 ? "person" : "people"} in ${workspace.name}.`} actions={isOwner ? <InviteDialog slug={slug} /> : null} />
      <ul className="mt-6 divide-y divide-border rounded-xl border border-border bg-card">
        {members.map((m) => (
          <MemberRow key={m.id} slug={slug} me={user.id} isOwner={isOwner} ownerCount={ownerCount} member={{ ...m.user, role: m.role, joined: timeAgo(m.createdAt) }} />
        ))}
      </ul>
      {isOwner && (
        <section className="mt-10" aria-labelledby="invites-h">
          <h2 id="invites-h" className="text-lg font-semibold">
            Open invite links
          </h2>
          {invites.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No unused links. Links you create stay here until someone uses them, they expire, or you withdraw them.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
              {invites.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm" data-testid="invite-row">
                  <span className="rounded-full bg-raised px-2 py-0.5 text-xs">{ROLE_LABEL[i.role]}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {i.email ? `Only for ${i.email}` : "Anyone with the link"}, created {timeAgo(i.createdAt)}, expires {timeAgo(i.expiresAt)}
                  </span>
                  <RevokeInvite slug={slug} id={i.id} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <section className="mt-10" aria-labelledby="roles-h">
        <h2 id="roles-h" className="text-lg font-semibold">
          What each role can do
        </h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-3">
          {(["OWNER", "EDITOR", "VIEWER"] as const).map((r) => (
            <div key={r} className="rounded-lg border border-border p-3">
              <dt className="font-medium">{ROLE_LABEL[r]}</dt>
              <dd className="mt-1 text-sm text-muted-foreground">{ROLE_DESCRIPTION[r]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
