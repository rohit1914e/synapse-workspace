"use client";

import { useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, CornerDownRight, MessageSquareQuote, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PersonDot } from "@/components/app/people";
import { createCommentAction, deleteCommentAction, resolveCommentAction } from "@/app/w/[slug]/actions";
import { splitMentions } from "@/lib/mentions";
import { cn } from "@/lib/utils";

export type CommentView = {
  id: string;
  body: string;
  quote: string | null;
  createdAgo: string;
  resolved: boolean;
  author: { id: string; name: string; color: string };
  replies: Omit<CommentView, "replies" | "quote" | "resolved">[];
};

export type Member = { id: string; name: string; color: string };

/** Textarea with an @mention picker. Picked people are sent along; the server keeps those still named in the text. */
function Composer({
  members,
  placeholder,
  submitLabel,
  onSubmit,
  autoFocus,
  onCancel,
}: {
  members: Member[];
  placeholder: string;
  submitLabel: string;
  onSubmit: (body: string, mentions: string[]) => Promise<boolean>;
  autoFocus?: boolean;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState<{ start: number; text: string } | null>(null);
  const [active, setActive] = useState(0);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const labelId = useId();

  const matches = useMemo(
    () => (query ? members.filter((m) => m.name.toLowerCase().includes(query.text.toLowerCase())).slice(0, 6) : []),
    [query, members],
  );

  const detect = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const m = /(^|\s)@([^\s@]{0,30}(?: [^\s@]{0,30})?)$/.exec(before);
    if (m) {
      setQuery({ start: caret - m[2].length - 1, text: m[2] });
      setActive(0);
    } else setQuery(null);
  };

  const pick = (member: Member) => {
    if (!query) return;
    const caret = ref.current?.selectionStart ?? body.length;
    const next = `${body.slice(0, query.start)}@${member.name} ${body.slice(caret)}`;
    setBody(next);
    setPicked((p) => (p.includes(member.id) ? p : [...p, member.id]));
    setQuery(null);
    requestAnimationFrame(() => {
      const pos = query.start + member.name.length + 2;
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  };

  const submit = () => {
    if (!body.trim()) return;
    start(async () => {
      if (await onSubmit(body, picked)) {
        setBody("");
        setPicked([]);
      }
    });
  };

  return (
    <div className="relative">
      <span id={labelId} className="sr-only">
        {placeholder}. Type @ to mention someone.
      </span>
      <textarea
        ref={ref}
        value={body}
        autoFocus={autoFocus}
        rows={2}
        maxLength={4000}
        placeholder={placeholder}
        aria-labelledby={labelId}
        role="combobox"
        aria-expanded={matches.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={matches.length > 0 ? `${listId}-${matches[active]?.id}` : undefined}
        onChange={(e) => {
          setBody(e.target.value);
          detect(e.target.value, e.target.selectionStart);
        }}
        onKeyDown={(e) => {
          if (matches.length > 0) {
            if (e.key === "ArrowDown") return (e.preventDefault(), setActive((a) => (a + 1) % matches.length));
            if (e.key === "ArrowUp") return (e.preventDefault(), setActive((a) => (a - 1 + matches.length) % matches.length));
            if (e.key === "Enter" || e.key === "Tab") return (e.preventDefault(), pick(matches[active]));
            if (e.key === "Escape") return (e.preventDefault(), setQuery(null));
          }
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            submit();
          }
        }}
        className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      />
      {matches.length > 0 && (
        <ul id={listId} role="listbox" aria-label="People to mention" className="absolute right-0 left-0 z-30 mt-1 overflow-hidden rounded-md border border-border bg-popover shadow-lg">
          {matches.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${m.id}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(m);
              }}
              className={cn("flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm", i === active && "bg-raised")}
            >
              <PersonDot name={m.name} color={m.color} size="sm" /> {m.name}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="button" size="sm" disabled={pending || !body.trim()} onClick={submit}>
          {pending ? "Posting" : submitLabel}
        </Button>
      </div>
    </div>
  );
}

function Body({ text, names }: { text: string; names: string[] }) {
  return (
    <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap">
      {splitMentions(text, names).map((part, i) =>
        part.mention ? (
          <span key={i} className="rounded bg-pink/15 px-0.5 font-medium text-pink">
            {part.text}
          </span>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  );
}

export function CommentsPanel({
  slug,
  documentId,
  comments,
  members,
  me,
  isOwner,
  selectionText,
  onClose,
}: {
  slug: string;
  documentId: string;
  comments: CommentView[];
  members: Member[];
  me: { id: string };
  isOwner: boolean;
  selectionText: string;
  onClose?: () => void;
}) {
  const router = useRouter();
  const [showResolved, setShowResolved] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [quote, setQuote] = useState<string | null>(null);
  const names = members.map((m) => m.name);
  const open = comments.filter((c) => !c.resolved);
  const resolved = comments.filter((c) => c.resolved);
  const list = showResolved ? resolved : open;

  const post = async (body: string, mentions: string[], parentId?: string) => {
    const res = await createCommentAction(slug, { documentId, body, mentions, parentId, quote: parentId ? undefined : (quote ?? undefined) });
    if (!res.ok) {
      toast.error(res.message);
      return false;
    }
    toast.success(res.mentioned.length ? `Comment posted. Notified ${res.mentioned.join(", ")}.` : "Comment posted.");
    setQuote(null);
    setReplyTo(null);
    router.refresh();
    return true;
  };

  const act = async (fn: () => Promise<{ ok: boolean; message?: string }>, done: string) => {
    const res = await fn();
    if (!res.ok) toast.error(res.message ?? "That didn't work.");
    else {
      toast.success(done);
      router.refresh();
    }
  };

  return (
    <section aria-labelledby="comments-heading" className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 id="comments-heading" className="font-semibold">
          Comments
        </h2>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setShowResolved((v) => !v)} aria-pressed={showResolved} className="rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
            {showResolved ? `Open (${open.length})` : `Resolved (${resolved.length})`}
          </button>
          {onClose && (
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close comments">
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {!showResolved && (
          <div className="mb-5">
            {quote ? (
              <div className="mb-2 flex items-start gap-2 rounded-md border-l-2 border-amber bg-amber/10 px-2 py-1.5 text-xs">
                <span className="line-clamp-3 flex-1 font-serif italic">{quote}</span>
                <button type="button" onClick={() => setQuote(null)} aria-label="Remove quoted text" className="text-muted-foreground hover:text-foreground">
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              selectionText && (
                <button type="button" onClick={() => setQuote(selectionText)} className="mb-2 flex items-center gap-1.5 text-xs text-amber hover:underline">
                  <MessageSquareQuote className="size-3.5" aria-hidden="true" /> Quote the selected text
                </button>
              )
            )}
            <Composer members={members} placeholder="Add a comment" submitLabel="Comment" onSubmit={(b, m) => post(b, m)} />
          </div>
        )}

        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">{showResolved ? "No resolved comments." : "No open comments. Select some text to quote it in a comment, and type @ to mention someone."}</p>
        ) : (
          <ol className="grid gap-4">
            {list.map((c) => (
              <li key={c.id} className={cn("rounded-lg border border-border bg-card p-3", c.resolved && "opacity-75")} data-testid="comment-thread">
                {c.quote && <p className="mb-2 line-clamp-3 border-l-2 border-amber pl-2 font-serif text-xs text-muted-foreground italic">{c.quote}</p>}
                <div className="flex items-center gap-2">
                  <PersonDot name={c.author.name} color={c.author.color} size="sm" />
                  <span className="text-sm font-medium">{c.author.name}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{c.createdAgo}</span>
                </div>
                <Body text={c.body} names={names} />
                {c.replies.length > 0 && (
                  <ol className="mt-3 grid gap-3 border-l border-border pl-3">
                    {c.replies.map((r) => (
                      <li key={r.id}>
                        <div className="flex items-center gap-2">
                          <PersonDot name={r.author.name} color={r.author.color} size="sm" />
                          <span className="text-sm font-medium">{r.author.name}</span>
                          <span className="ml-auto text-xs text-muted-foreground">{r.createdAgo}</span>
                        </div>
                        <Body text={r.body} names={names} />
                        {(r.author.id === me.id || isOwner) && (
                          <button type="button" className="mt-1 text-xs text-muted-foreground hover:text-destructive" onClick={() => act(() => deleteCommentAction(slug, r.id), "Reply deleted.")}>
                            Delete reply
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
                {replyTo === c.id ? (
                  <div className="mt-3">
                    <Composer members={members} placeholder="Reply" submitLabel="Reply" autoFocus onCancel={() => setReplyTo(null)} onSubmit={(b, m) => post(b, m, c.id)} />
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {!c.resolved && (
                      <Button variant="ghost" size="xs" onClick={() => setReplyTo(c.id)}>
                        <CornerDownRight aria-hidden="true" /> Reply
                      </Button>
                    )}
                    <Button variant="ghost" size="xs" onClick={() => act(() => resolveCommentAction(slug, c.id, !c.resolved), c.resolved ? "Comment reopened." : "Comment resolved.")}>
                      {c.resolved ? <RotateCcw aria-hidden="true" /> : <Check aria-hidden="true" />} {c.resolved ? "Reopen" : "Resolve"}
                    </Button>
                    {(c.author.id === me.id || isOwner) && (
                      <Button variant="ghost" size="xs" className="text-muted-foreground hover:text-destructive" onClick={() => act(() => deleteCommentAction(slug, c.id), "Comment deleted.")}>
                        <Trash2 aria-hidden="true" /> Delete
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
