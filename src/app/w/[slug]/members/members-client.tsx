"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Link2, UserMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/form";
import { PersonDot } from "@/components/app/people";
import { changeRoleAction, createInvitationAction, removeMemberAction, revokeInvitationAction } from "../actions";
import { ROLE_DESCRIPTION, ROLE_LABEL } from "@/lib/permissions";

type Role = "OWNER" | "EDITOR" | "VIEWER";
const selectClass = "h-8 rounded-md border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function InviteDialog({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<"EDITOR" | "VIEWER">("EDITOR");
  const [email, setEmail] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setUrl(null);
          setEmail("");
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Link2 aria-hidden="true" /> Create invite link
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite someone</DialogTitle>
          <DialogDescription>Synapse makes a single-use link that works for 7 days. It doesn&apos;t send email: copy the link and send it yourself.</DialogDescription>
        </DialogHeader>
        {url ? (
          <div className="grid gap-3">
            <Field label="Invite link" name="invite-url" hint="Only the first person to open it can join. It is shown once.">
              <Input readOnly value={url} onFocus={(e) => e.target.select()} />
            </Field>
            <DialogFooter>
              <Button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    toast.success("Link copied.");
                  } catch {
                    toast.error("Couldn't copy automatically. Select the link and copy it.");
                  }
                }}
              >
                <Copy aria-hidden="true" /> Copy link
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const res = await createInvitationAction(slug, { role, email });
                if (!res.ok) return void setError(res.message);
                setUrl(res.url);
                router.refresh();
              });
            }}
          >
            <Field label="Role" name="invite-role" hint={ROLE_DESCRIPTION[role]}>
              <select className={`${selectClass} h-9 w-full`} value={role} onChange={(e) => setRole(e.target.value as "EDITOR" | "VIEWER")}>
                <option value="EDITOR">Editor</option>
                <option value="VIEWER">Viewer</option>
              </select>
            </Field>
            <Field label="Restrict to email (optional)" name="invite-email" error={error ?? undefined} hint="If set, only an account with this email can use the link.">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
            </Field>
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? "Creating" : "Create link"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function MemberRow({ slug, member, me, isOwner, ownerCount }: { slug: string; member: { id: string; name: string; email: string; color: string; role: Role; joined: string }; me: string; isOwner: boolean; ownerCount: number }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const self = member.id === me;
  const lastOwner = member.role === "OWNER" && ownerCount <= 1;
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="member-row">
      <PersonDot name={member.name} color={member.color} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {member.name}
          {self && <span className="text-muted-foreground"> (you)</span>}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {member.email}, joined {member.joined}
        </p>
      </div>
      {isOwner ? (
        <>
          <label className="sr-only" htmlFor={`role-${member.id}`}>
            Role for {member.name}
          </label>
          <select
            id={`role-${member.id}`}
            className={selectClass}
            value={member.role}
            disabled={pending || lastOwner}
            title={lastOwner ? "A workspace needs at least one owner" : undefined}
            onChange={(e) => {
              const role = e.target.value as Role;
              start(async () => {
                const res = await changeRoleAction(slug, member.id, role);
                if (!res.ok) toast.error(res.message);
                else toast.success(`${member.name} is now ${ROLE_LABEL[role].toLowerCase()}.`);
                router.refresh();
              });
            }}
          >
            {(["OWNER", "EDITOR", "VIEWER"] as const).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </>
      ) : (
        <span className="rounded-full bg-raised px-2 py-0.5 text-xs">{ROLE_LABEL[member.role]}</span>
      )}
      {(isOwner || self) && !lastOwner && (
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => {
            if (!window.confirm(self ? "Leave this workspace? You'll need a new invite to come back." : `Remove ${member.name} from the workspace?`)) return;
            start(async () => {
              const res = await removeMemberAction(slug, member.id);
              if (!res.ok) return void toast.error(res.message);
              if (res.left) {
                router.push("/w");
                return;
              }
              toast.success(`${member.name} was removed.`);
              router.refresh();
            });
          }}
        >
          <UserMinus aria-hidden="true" /> {self ? "Leave" : "Remove"}
        </Button>
      )}
    </li>
  );
}

export function RevokeInvite({ slug, id }: { slug: string; id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await revokeInvitationAction(slug, id);
          if (!res.ok) toast.error(res.message);
          else toast.success("Invitation withdrawn.");
          router.refresh();
        })
      }
    >
      Withdraw
    </Button>
  );
}
