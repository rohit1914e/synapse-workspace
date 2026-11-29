"use client";

import { useEffect } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Placeholder } from "@tiptap/extensions";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Undo2,
} from "lucide-react";
import type * as Y from "yjs";
import type { HocuspocusProvider } from "@hocuspocus/provider";
import { DOC_FIELD } from "@/lib/yjs-content";
import { cn } from "@/lib/utils";

export type EditorUser = { name: string; color: string };

/** The extensions for a Yjs-bound document. The read-only version preview uses the same schema. */
export function docExtensions(doc: Y.Doc, provider: HocuspocusProvider | null, user: EditorUser | null, placeholder: string) {
  return [
    // History comes from Yjs (per-user undo), not ProseMirror's own.
    StarterKit.configure({ undoRedo: false, link: { openOnClick: false, autolink: true } }),
    Placeholder.configure({ placeholder }),
    Collaboration.configure({ document: doc, field: DOC_FIELD }),
    ...(provider && user ? [CollaborationCaret.configure({ provider, user })] : []),
  ];
}

function ToolButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-raised hover:text-foreground disabled:opacity-40",
        active && "bg-raised text-pink",
      )}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      editable: e.isEditable,
    }),
  });
  const c = () => editor.chain().focus();
  const off = !s.editable;
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5">
      <ToolButton label="Undo" disabled={off} onClick={() => c().undo().run()}>
        <Undo2 className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Redo" disabled={off} onClick={() => c().redo().run()}>
        <Redo2 className="size-4" aria-hidden="true" />
      </ToolButton>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <ToolButton label="Heading 1" active={s.h1} disabled={off} onClick={() => c().toggleHeading({ level: 1 }).run()}>
        <Heading1 className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Heading 2" active={s.h2} disabled={off} onClick={() => c().toggleHeading({ level: 2 }).run()}>
        <Heading2 className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Heading 3" active={s.h3} disabled={off} onClick={() => c().toggleHeading({ level: 3 }).run()}>
        <Heading3 className="size-4" aria-hidden="true" />
      </ToolButton>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <ToolButton label="Bold" active={s.bold} disabled={off} onClick={() => c().toggleBold().run()}>
        <Bold className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Italic" active={s.italic} disabled={off} onClick={() => c().toggleItalic().run()}>
        <Italic className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Strikethrough" active={s.strike} disabled={off} onClick={() => c().toggleStrike().run()}>
        <Strikethrough className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Inline code" active={s.code} disabled={off} onClick={() => c().toggleCode().run()}>
        <Code className="size-4" aria-hidden="true" />
      </ToolButton>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <ToolButton label="Bulleted list" active={s.bullet} disabled={off} onClick={() => c().toggleBulletList().run()}>
        <List className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Numbered list" active={s.ordered} disabled={off} onClick={() => c().toggleOrderedList().run()}>
        <ListOrdered className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Quote" active={s.quote} disabled={off} onClick={() => c().toggleBlockquote().run()}>
        <Quote className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Code block" active={s.codeBlock} disabled={off} onClick={() => c().toggleCodeBlock().run()}>
        <SquareCode className="size-4" aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Divider" disabled={off} onClick={() => c().setHorizontalRule().run()}>
        <Minus className="size-4" aria-hidden="true" />
      </ToolButton>
    </div>
  );
}

/**
 * The collaborative editor: ProseMirror state bound to the Y.XmlFragment, so
 * every keystroke is a CRDT operation the sync server relays and stores.
 */
export function DocEditor({
  doc,
  provider,
  user,
  canEdit,
  synced,
  onSelectionText,
}: {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  user: EditorUser;
  canEdit: boolean;
  synced: boolean;
  onSelectionText?: (text: string) => void;
}) {
  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: false,
      extensions: docExtensions(doc, provider, user, canEdit ? "Start writing. Everyone here sees it as you type." : "This document is empty."),
      editorProps: {
        attributes: { class: "prose-doc min-h-[55vh] pb-24", "aria-label": "Document text" },
      },
      onSelectionUpdate: ({ editor: e }) => {
        const { from, to } = e.state.selection;
        onSelectionText?.(from === to ? "" : e.state.doc.textBetween(from, to, " ").slice(0, 500));
      },
    },
    [doc, provider],
  );

  // Editing opens once the server's copy has arrived, and never for viewers.
  useEffect(() => {
    editor?.setEditable(canEdit && synced);
  }, [editor, canEdit, synced]);

  if (!editor) return <div className="min-h-[55vh] animate-pulse rounded-md bg-muted/40" aria-label="Loading editor" />;
  return (
    <div>
      {canEdit && (
        <div className="sticky top-0 z-20 -mx-2 mb-6 border-b border-border bg-background/95 px-2 py-1.5 backdrop-blur lg:top-0">
          <Toolbar editor={editor} />
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
