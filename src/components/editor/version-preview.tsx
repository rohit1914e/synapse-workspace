"use client";

import { useEffect, useState } from "react";
import * as Y from "yjs";
import { EditorContent, useEditor } from "@tiptap/react";
import { docExtensions } from "@/components/editor/doc-editor";
import { Whiteboard } from "@/components/board/whiteboard";

function DocPreview({ doc }: { doc: Y.Doc }) {
  const editor = useEditor({ immediatelyRender: false, editable: false, extensions: docExtensions(doc, null, null, "This version was empty."), editorProps: { attributes: { class: "prose-doc", "aria-label": "Version content", "aria-readonly": "true" } } }, [doc]);
  return <EditorContent editor={editor} />;
}

/** Loads one version's binary Yjs state into a detached Y.Doc and renders it read-only. */
export function VersionPreview({ url, kind }: { url: string; kind: "DOC" | "BOARD" }) {
  const [state, setState] = useState<{ url: string; doc: Y.Doc | null; error: string | null }>({ url, doc: null, error: null });
  useEffect(() => {
    let cancelled = false;
    let made: Y.Doc | null = null;
    fetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        made = new Y.Doc();
        Y.applyUpdate(made, new Uint8Array(await res.arrayBuffer()));
        if (!cancelled) setState({ url, doc: made, error: null });
      })
      .catch(() => {
        if (!cancelled) setState({ url, doc: null, error: "This version couldn't be loaded. It may have been deleted with its document." });
      });
    return () => {
      cancelled = true;
      made?.destroy();
    };
  }, [url]);

  if (state.url !== url || (!state.doc && !state.error)) return <div className="h-64 animate-pulse rounded-lg bg-muted/40" aria-label="Loading version" />;
  if (state.error) return <p role="alert" className="text-sm text-destructive">{state.error}</p>;
  return kind === "DOC" ? <DocPreview doc={state.doc!} /> : <Whiteboard doc={state.doc!} canEdit={false} peers={[]} className="h-[60vh] rounded-lg border border-border" />;
}
