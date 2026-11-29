"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { channelName } from "@/lib/sync-token";
import { useLiveDoc, useLiveStatus, usePeers } from "@/components/sync/connection";
import { PersonDot } from "@/components/app/people";

/**
 * The workspace channel: one read-only Yjs connection per tab that carries
 * presence (who is where) and change notices from the server, so task boards,
 * comment threads, the feed and the notification count refresh live.
 */
export function ChannelSync({ workspaceId }: { workspaceId: string }) {
  const live = useLiveDoc(channelName(workspaceId));
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    // Titles are set by the page; wait a tick so the new page's title is in place.
    const t = setTimeout(() => live.setAwareness("location", { path: pathname, title: document.title.replace(/ \| Synapse$/, "") }), 300);
    return () => clearTimeout(t);
  }, [live, pathname]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = live.onStateless(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 250);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [live, router]);
  return null;
}

/** Who else is in the workspace right now, and on which page. */
export function HereNow({ workspaceId, me }: { workspaceId: string; me: { id: string } }) {
  const live = useLiveDoc(channelName(workspaceId));
  const { status } = useLiveStatus(live);
  const peers = usePeers(live);

  const others = useMemo(() => {
    const byUser = new Map<string, (typeof peers)[number]>();
    for (const p of peers) if (p.user.id !== me.id) byUser.set(p.user.id, p);
    return [...byUser.values()];
  }, [peers, me.id]);

  return (
    <section aria-labelledby="here-now" className="px-3">
      <h2 id="here-now" className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground [font-variation-settings:normal]">
        <span
          className={status === "connected" ? "size-1.5 rounded-full bg-mint" : "size-1.5 rounded-full bg-muted-foreground/50"}
          aria-hidden="true"
        />
        {status === "connected" ? "Here now" : status === "denied" ? "Live updates unavailable" : "Connecting to live updates"}
      </h2>
      {status === "connected" && others.length === 0 && <p className="text-xs text-muted-foreground">Only you right now.</p>}
      <ul className="grid gap-1.5">
        {others.map((p) => (
          <li key={p.user.id} className="flex min-w-0 items-center gap-2 text-sm">
            <PersonDot name={p.user.name} color={p.user.color} size="sm" />
            <span className="min-w-0 flex-1 truncate">
              {p.user.name}
              {p.location?.path && p.location.path.startsWith("/w/") && (
                <Link href={p.location.path} className="block truncate text-xs text-muted-foreground hover:text-foreground">
                  {p.location.title || "Somewhere here"}
                </Link>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
