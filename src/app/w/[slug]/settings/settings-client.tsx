"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/form";
import { deleteWorkspaceAction, renameWorkspaceAction } from "../actions";

export function RenameWorkspace({ slug, name }: { slug: string; name: string }) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <form
      className="grid max-w-md gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await renameWorkspaceAction(slug, value);
          if (!res.ok) return void setError(res.message);
          toast.success("Workspace renamed.");
          router.refresh();
        });
      }}
    >
      <Field label="Workspace name" name="ws-name" error={error ?? undefined}>
        <Input value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} />
      </Field>
      <div>
        <Button type="submit" disabled={pending || value.trim() === name}>
          {pending ? "Saving" : "Save name"}
        </Button>
      </div>
    </form>
  );
}

export function DeleteWorkspace({ slug }: { slug: string }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="grid max-w-md gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await deleteWorkspaceAction(slug, value);
          if (res && !res.ok) setError(res.message);
        });
      }}
    >
      <Field label={`Type ${slug} to confirm`} name="ws-confirm" error={error ?? undefined}>
        <Input value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" />
      </Field>
      <div>
        <Button type="submit" variant="destructive" disabled={pending || value !== slug}>
          {pending ? "Deleting" : "Delete workspace"}
        </Button>
      </div>
    </form>
  );
}
