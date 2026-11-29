"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bookmark, History, MessageSquare, MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Field } from "@/components/form";
import { PeopleStack } from "@/components/app/people";
import { DocEditor } from "@/components/editor/doc-editor";
import { Whiteboard } from "@/components/board/whiteboard";
import { CommentsPanel, type CommentView, type Member } from "@/components/comments/comments-panel";
import { useLiveDoc, useLiveStatus, usePeers, type ConnectionStatus } from "@/components/sync/connection";
import { deleteDocumentAction, renameDocumentAction, saveVersionAction } from "@/app/w/[slug]/actions";
import { docName } from "@/lib/sync-token";
import { cn } from "@/lib/utils";

export type DocumentViewProps = {
  slug: string;
  document: { id: string; title: string; kind: "DOC" | "BOARD" };
  me: { id: string; name: string; color: string };
  canEdit: boolean;
  canDelete: boolean;
  isOwner: boolean;
  comments: CommentView[];
  members: Member[];
};

function StatusPill({ status, synced, canEdit }: { status: ConnectionStatus; synced: boolean; canEdit: boolean }) {
  const text =
    status === "denied"
      ? "No access"
      : status !== "connected"
        ? status === "offline"
          ? "Offline: edits will sync when you reconnect"
          : "Connecting"
        : !synced
          ? "Syncing"
          : canEdit
            ? "Live"
            : "Live, read only";
  const tone = status === "connected" && synced ? "bg-mint" : status === "denied" ? "bg-destructive" : "bg-amber";
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="sync-status">
      <span className={cn("size-2 rounded-full", tone)} aria-hidden="true" />
      {text}
    </span>
  );
}

function Title({ slug, id, title, canEdit }: { slug: string; id: string; title: string; canEdit: boolean }) {
  const [value, setValue] = useState(title);
  const [saved, setSaved] = useState(title);
  const router = useRouter();
  if (!canEdit) return <h1 className="min-w-0 truncate text-lg font-bold sm:text-xl">{title}</h1>;
  const commit = async () => {
    const next = value.trim();
    if (!next || next === saved) return setValue(saved);
    const res = await renameDocumentAction(slug, id, next);
    if (!res.ok) {
      toast.error(res.message);
      setValue(saved);
    } else {
      setSaved(res.title);
      router.refresh();
    }
  };
  return (
    <h1 className="min-w-0 flex-1">
      <label className="sr-only" htmlFor="doc-title">
        Title
      </label>
      <input
        id="doc-title"
        value={value}
        maxLength={120}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setValue(saved);
        }}
        className="w-full min-w-0 truncate rounded-md bg-transparent px-1 py-0.5 text-lg font-bold hover:bg-raised/60 focus:bg-raised focus:outline-none sm:text-xl"
      />
    </h1>
  );
}

function SaveVersion({ slug, id }: { slug: string; id: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Bookmark aria-hidden="true" /> <span className="hidden sm:inline">Save version</span>
        <span className="sr-only sm:hidden">Save version</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            className="grid gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const res = await saveVersionAction(slug, id, name);
                if (!res.ok) return setError(res.message);
                toast.success(`Version "${name.trim()}" saved.`);
                setName("");
                setOpen(false);
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>Save a named version</DialogTitle>
              <DialogDescription>A snapshot of exactly what everyone sees now. You can view or restore it later from History.</DialogDescription>
            </DialogHeader>
            <Field label="Version name" name="version-name" error={error ?? undefined}>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Sent to client" autoFocus />
            </Field>
            <DialogFooter>
              <Button type="submit" disabled={pending || !name.trim()}>
                {pending ? "Saving" : "Save version"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DocumentView(props: DocumentViewProps) {
  const { slug, document: d, me, canEdit } = props;
  const live = useLiveDoc(docName(d.id));
  const { status, synced } = useLiveStatus(live);
  const peers = usePeers(live);
  const [selection, setSelection] = useState("");
  const [commentsOpen, setCommentsOpen] = useState(d.kind === "DOC");
  const [mobileComments, setMobileComments] = useState(false);
  const [pendingDelete, startDelete] = useTransition();

  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string; color: string }>();
    for (const p of peers) if (p.user.id !== me.id) m.set(p.user.id, { id: p.user.id, name: p.user.name, color: p.user.color });
    return [...m.values()];
  }, [peers, me.id]);

  const onAwareness = useCallback((field: string, value: unknown) => live.setAwareness(field, value), [live]);
  const openCount = props.comments.filter((c) => !c.resolved).length;

  const panel = (onClose?: () => void) => (
    <CommentsPanel slug={slug} documentId={d.id} comments={props.comments} members={props.members} me={me} isOwner={props.isOwner} selectionText={selection} onClose={onClose} />
  );

  const editable = canEdit && status !== "denied";

  return (
    <div className="flex h-[calc(100dvh-49px)] flex-col lg:h-dvh">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 sm:px-6">
        <Title slug={slug} id={d.id} title={d.title} canEdit={canEdit} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <StatusPill status={status} synced={synced} canEdit={editable} />
          <PeopleStack people={people} label="Also here" />
          {canEdit && <SaveVersion slug={slug} id={d.id} />}
          <Button asChild variant="outline" size="sm">
            <Link href={`/w/${slug}/d/${d.id}/history`}>
              <History aria-hidden="true" /> <span className="hidden sm:inline">History</span>
              <span className="sr-only sm:hidden">History</span>
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={commentsOpen}
            className="hidden lg:inline-flex"
            onClick={() => setCommentsOpen((v) => !v)}
          >
            <MessageSquare aria-hidden="true" /> Comments{openCount > 0 ? ` (${openCount})` : ""}
          </Button>
          <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setMobileComments(true)}>
            <MessageSquare aria-hidden="true" /> {openCount > 0 ? openCount : ""}
            <span className="sr-only">Comments</span>
          </Button>
          {props.canDelete && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="More actions">
                  <MoreHorizontal aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  variant="destructive"
                  disabled={pendingDelete}
                  onSelect={() => {
                    if (!window.confirm(`Delete "${d.title}" for everyone? Its versions and comments go too.`)) return;
                    startDelete(async () => {
                      const res = await deleteDocumentAction(slug, d.id);
                      if (res && !res.ok) toast.error(res.message);
                    });
                  }}
                >
                  <Trash2 aria-hidden="true" /> Delete {d.kind === "DOC" ? "document" : "whiteboard"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>

      {status === "denied" && (
        <p role="alert" className="border-b border-destructive/30 bg-destructive/10 px-6 py-2 text-sm text-destructive">
          The sync server refused this connection. You may have lost access to this workspace; reload the page to check.
        </p>
      )}

      <div className="flex min-h-0 flex-1">
        {d.kind === "DOC" ? (
          <div className="min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-[44rem] px-5 pt-6 sm:px-8">
              <DocEditor doc={live.doc} provider={live.provider} user={{ name: me.name, color: me.color }} canEdit={editable} synced={synced} onSelectionText={setSelection} />
            </div>
          </div>
        ) : (
          <Whiteboard doc={live.doc} canEdit={editable && synced} peers={peers} onAwareness={onAwareness} className="min-w-0 flex-1" />
        )}
        {commentsOpen && <aside className="hidden w-[22rem] shrink-0 border-l border-border bg-card/40 lg:block">{panel(() => setCommentsOpen(false))}</aside>}
      </div>

      <Sheet open={mobileComments} onOpenChange={setMobileComments}>
        <SheetContent side="right" className="w-full p-0 sm:max-w-md">
          <SheetTitle className="sr-only">Comments</SheetTitle>
          {panel()}
        </SheetContent>
      </Sheet>
    </div>
  );
}
