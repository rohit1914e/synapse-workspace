"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, PenTool, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/form";
import { deleteTaskAction, updateTaskAction } from "@/app/w/[slug]/actions";
import { STATUSES, STATUS_LABEL, type Status, type TaskCard } from "./kanban";

const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

export function TaskDialog({
  slug,
  task,
  canEdit,
  members,
  documents,
  onClose,
}: {
  slug: string;
  task: TaskCard;
  canEdit: boolean;
  members: { id: string; name: string }[];
  documents: { id: string; title: string; kind: "DOC" | "BOARD" }[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [status, setStatus] = useState<Status>(task.status);
  const [assigneeId, setAssigneeId] = useState(task.assignee?.id ?? "");
  const [dueDate, setDueDate] = useState(task.dueDate ?? "");
  const [docIds, setDocIds] = useState<string[]>(task.docs.map((d) => d.id));
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await updateTaskAction(slug, {
        taskId: task.id,
        version: task.version,
        title,
        description,
        status,
        assigneeId: assigneeId || null,
        dueDate: dueDate || null,
        documentIds: docIds,
      });
      if (!res.ok) {
        setError(res.message);
        setConflict(res.message.startsWith("Someone else changed"));
        return;
      }
      toast.success(`SYN-${task.number} saved.`);
      router.refresh();
      onClose();
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>SYN-{task.number}</DialogTitle>
            <DialogDescription>{canEdit ? "Changes are saved when you press Save. If someone else saves first, you'll be told instead of overwriting them." : "You can view tasks; editors change them."}</DialogDescription>
          </DialogHeader>
          {error && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
              {conflict && (
                <button type="button" className="ml-1 underline" onClick={() => { onClose(); router.refresh(); }}>
                  Close and reload
                </button>
              )}
            </div>
          )}
          <Field label="Title" name="task-title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required disabled={!canEdit} />
          </Field>
          <Field label="Description" name="task-description">
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={10000} disabled={!canEdit} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Status" name="task-status">
              <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as Status)} disabled={!canEdit}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Assignee" name="task-assignee">
              <select className={selectClass} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} disabled={!canEdit}>
                <option value="">Nobody</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Due date" name="task-due">
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={!canEdit} />
            </Field>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Linked documents</legend>
            {documents.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">No documents in this workspace yet.</p>
            ) : (
              <ul className="mt-2 grid max-h-44 gap-1 overflow-y-auto rounded-md border border-border p-2">
                {documents.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      id={`link-${d.id}`}
                      checked={docIds.includes(d.id)}
                      disabled={!canEdit}
                      onChange={(e) => setDocIds((ids) => (e.target.checked ? [...ids, d.id].slice(0, 10) : ids.filter((x) => x !== d.id)))}
                      className="size-4 accent-[var(--pink)]"
                    />
                    <label htmlFor={`link-${d.id}`} className="flex min-w-0 flex-1 items-center gap-1.5">
                      {d.kind === "DOC" ? <FileText className="size-3.5 text-sky" aria-hidden="true" /> : <PenTool className="size-3.5 text-amber" aria-hidden="true" />}
                      <span className="truncate">{d.title}</span>
                    </label>
                    {docIds.includes(d.id) && (
                      <Link href={`/w/${slug}/d/${d.id}`} className="text-xs text-pink hover:underline">
                        Open
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          {canEdit && (
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(`Delete SYN-${task.number}?`)) return;
                  start(async () => {
                    const res = await deleteTaskAction(slug, task.id);
                    if (!res.ok) return void setError(res.message);
                    toast.success(`SYN-${task.number} deleted.`);
                    router.refresh();
                    onClose();
                  });
                }}
              >
                <Trash2 aria-hidden="true" /> Delete task
              </Button>
              <Button type="submit" disabled={pending || !title.trim()}>
                {pending ? "Saving" : "Save"}
              </Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
