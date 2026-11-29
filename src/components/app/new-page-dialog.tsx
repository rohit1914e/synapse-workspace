"use client";

import { useState, useTransition } from "react";
import { FileText, PenTool, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/form";
import { createDocumentAction } from "@/app/w/[slug]/actions";
import { cn } from "@/lib/utils";

export function NewPageDialog({ slug, defaultKind = "DOC", label }: { slug: string; defaultKind?: "DOC" | "BOARD"; label?: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"DOC" | "BOARD">(defaultKind);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await createDocumentAction(slug, { title, kind });
      if (res && !res.ok) setError(res.message);
    });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setKind(defaultKind);
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" /> {label ?? "New"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Create</DialogTitle>
            <DialogDescription>Everyone in the workspace can open it. Editors can change it together, live.</DialogDescription>
          </DialogHeader>
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="sr-only">Kind</legend>
            {(
              [
                { value: "DOC", label: "Document", hint: "Rich text", icon: FileText },
                { value: "BOARD", label: "Whiteboard", hint: "Infinite canvas", icon: PenTool },
              ] as const
            ).map((o) => (
              <label
                key={o.value}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring",
                  kind === o.value ? "border-pink bg-pink/10" : "border-border hover:bg-raised",
                )}
              >
                <input type="radio" name="kind" value={o.value} checked={kind === o.value} onChange={() => setKind(o.value)} className="sr-only" />
                <o.icon className="size-5 text-muted-foreground" aria-hidden="true" />
                <span>
                  <span className="block font-medium">{o.label}</span>
                  <span className="text-xs text-muted-foreground">{o.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <Field label="Title" name="title" error={error ?? undefined}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} autoFocus />
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={pending || !title.trim()}>
              {pending ? "Creating" : kind === "DOC" ? "Create document" : "Create whiteboard"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
