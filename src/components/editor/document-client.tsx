"use client";

import dynamic from "next/dynamic";
import type { DocumentViewProps } from "./document-view";

// Yjs, the WebSocket provider and ProseMirror only run in the browser.
const DocumentView = dynamic(() => import("./document-view").then((m) => m.DocumentView), {
  ssr: false,
  loading: () => (
    <div className="flex h-dvh flex-col" aria-busy="true" aria-label="Opening">
      <div className="h-14 border-b border-border" />
      <div className="mx-auto mt-10 w-full max-w-[44rem] space-y-3 px-8">
        <div className="h-8 w-2/3 animate-pulse rounded bg-muted" />
        <div className="h-4 w-full animate-pulse rounded bg-muted" />
        <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
      </div>
    </div>
  ),
});

export function DocumentClient(props: DocumentViewProps) {
  return <DocumentView {...props} />;
}
