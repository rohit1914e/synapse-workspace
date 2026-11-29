"use client";

import { useActionState, useState } from "react";
import { Input } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton } from "@/components/form";
import { createWorkspaceAction } from "./actions";

const toSlug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

export function WorkspaceForm() {
  const [state, action] = useActionState(createWorkspaceAction, undefined);
  const [name, setName] = useState(state?.values?.name ?? "");
  const [slug, setSlug] = useState(state?.values?.slug ?? "");
  const [touched, setTouched] = useState(false);
  return (
    <form action={action} className="mt-8 grid gap-5" noValidate>
      <FormMessage state={state} />
      <Field label="Workspace name" name="name" error={state?.errors?.name}>
        <Input
          name="name"
          required
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!touched) setSlug(toSlug(e.target.value));
          }}
          className="h-10"
        />
      </Field>
      <Field label="Workspace address" name="slug" error={state?.errors?.slug} hint={`Your workspace will live at /w/${slug || "your-team"}`}>
        <Input
          name="slug"
          required
          value={slug}
          onChange={(e) => {
            setTouched(true);
            setSlug(e.target.value);
          }}
          className="h-10"
        />
      </Field>
      <SubmitButton pendingLabel="Creating workspace" className="h-10">
        Create workspace
      </SubmitButton>
    </form>
  );
}
