import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { findInvitation } from "@/lib/members";
import { ROLE_DESCRIPTION, ROLE_LABEL } from "@/lib/permissions";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { AcceptInvite } from "./accept";

export const metadata: Metadata = { title: "Invitation", robots: { index: false } };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const invite = await findInvitation(token);
  const user = await getCurrentUser();
  const valid = invite && !invite.acceptedAt && !invite.revokedAt && invite.expiresAt > new Date();
  const back = `/invite/${token}`;
  return (
    <div className="blueprint grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 sm:p-8">
        <Brand />
        {!valid ? (
          <>
            <h1 className="mt-8 text-2xl font-bold">This invitation can&apos;t be used</h1>
            <p className="mt-2 text-muted-foreground">It may have expired, already been used, or been withdrawn. Ask whoever invited you for a new link.</p>
          </>
        ) : (
          <>
            <h1 className="mt-8 text-2xl font-bold">Join {invite.workspace.name}</h1>
            <p className="mt-2 text-muted-foreground">
              You&apos;ve been invited as <span className="text-foreground">{ROLE_LABEL[invite.role].toLowerCase()}</span>. {ROLE_DESCRIPTION[invite.role]}
            </p>
            {invite.email && (
              <p className="mt-4 text-sm text-muted-foreground">
                Only for <span className="text-foreground">{invite.email}</span>
              </p>
            )}
            {!user ? (
              <div className="mt-6 flex flex-wrap gap-2">
                <Button asChild>
                  <Link href={`/register?next=${encodeURIComponent(back)}`}>Create an account</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href={`/login?next=${encodeURIComponent(back)}`}>Sign in</Link>
                </Button>
              </div>
            ) : invite.email && user.email !== invite.email ? (
              <p className="mt-6 rounded-lg border border-amber/30 bg-amber/10 p-3 text-sm text-amber">
                You&apos;re signed in as {user.email}. Sign in with {invite.email} to accept this invitation.
              </p>
            ) : (
              <AcceptInvite token={token} />
            )}
          </>
        )}
      </div>
    </div>
  );
}
