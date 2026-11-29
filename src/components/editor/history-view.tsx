"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { restoreVersionAction } from "@/app/w/[slug]/actions";
import { cn } from "@/lib/utils";

const VersionPreview = dynamic(() => import("./version-preview").then((m) => m.VersionPreview), { ssr: false });

export type VersionRow = { id: string; label: string; kindLabel: string; when: string; by: string | null; size: string };

export function HistoryView({ slug, document: d, versions, canRestore }: { slug: string; document: { id: string; title: string; kind: "DOC" | "BOARD" }; versions: VersionRow[]; canRestore: boolean }) {
  const [selected, setSelected] = useState<string | null>(versions[0]?.id ?? null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const current = versions.find((v) => v.id === selected) ?? null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8">
      <Link href={`/w/${slug}/d/${d.id}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to {d.title}
      </Link>
      <h1 className="mt-3 text-2xl font-bold sm:text-3xl">Version history</h1>
      <p className="mt-1.5 max-w-2xl text-muted-foreground">
        Named versions are saved by people; autosaves are taken every few minutes while someone edits. Restoring replaces the live content for everyone and keeps the replaced content as a version of its own.
      </p>
      {versions.length === 0 ? (
        <p className="mt-8 rounded-xl border border-dashed border-input p-8 text-center text-sm text-muted-foreground">
          No versions yet. Use Save version on the document, or keep editing and an autosave will appear here.
        </p>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <ol className="grid content-start gap-1" aria-label="Versions">
            {versions.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => setSelected(v.id)}
                  aria-current={v.id === selected ? "true" : undefined}
                  className={cn("w-full rounded-md border px-3 py-2 text-left", v.id === selected ? "border-pink bg-pink/10" : "border-transparent hover:bg-raised")}
                >
                  <span className="block truncate text-sm font-medium">{v.label}</span>
                  <span className="block text-xs text-muted-foreground">
                    {v.kindLabel}, {v.when}
                    {v.by ? ` by ${v.by}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {current && (
            <section aria-label={`Preview of ${current.label}`} className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{current.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {current.when}, {current.size}
                  </p>
                </div>
                {canRestore && (
                  <Button onClick={() => setConfirm(true)} disabled={pending}>
                    <RotateCcw aria-hidden="true" /> {pending ? "Restoring" : "Restore this version"}
                  </Button>
                )}
              </div>
              <VersionPreview url={`/api/w/${slug}/versions/${current.id}`} kind={d.kind} />
            </section>
          )}
        </div>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore {current?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              Everyone with the {d.kind === "DOC" ? "document" : "whiteboard"} open sees it change right away. What&apos;s there now is saved first as a version called &quot;Before restoring …&quot;, so you can go back.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                start(async () => {
                  const res = await restoreVersionAction(slug, d.id, current!.id);
                  if (!res.ok) return void toast.error(res.message);
                  toast.success(`Restored ${current!.label}.`);
                  router.push(`/w/${slug}/d/${d.id}`);
                })
              }
            >
              Restore
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
