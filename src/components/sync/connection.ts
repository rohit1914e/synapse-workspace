"use client";

import { useEffect, useSyncExternalStore } from "react";
import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";

export type ConnectionStatus = "connecting" | "connected" | "offline" | "denied";

export type Peer = {
  clientId: number;
  user: { id: string; name: string; color: string; role?: string };
  pointer?: { x: number; y: number } | null;
  location?: { title: string; path: string } | null;
  selection?: string[] | null;
};

const SYNC_URL = process.env.NEXT_PUBLIC_SYNC_URL ?? "ws://localhost:3161";

async function fetchToken(name: string): Promise<string> {
  const res = await fetch("/api/sync-token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`token request failed (${res.status})`);
  return ((await res.json()) as { token: string }).token;
}

/**
 * One live Yjs document and its WebSocket provider, plus small observable
 * snapshots (status, peers) for React to subscribe to.
 */
export class LiveDoc {
  readonly doc = new Y.Doc();
  readonly provider: HocuspocusProvider;
  status: ConnectionStatus = "connecting";
  synced = false;
  peers: Peer[] = [];
  private listeners = new Set<() => void>();
  private stateless = new Set<(payload: string) => void>();

  constructor(readonly name: string) {
    this.provider = new HocuspocusProvider({
      url: SYNC_URL,
      name,
      document: this.doc,
      token: () => fetchToken(name),
      onStatus: ({ status }) => {
        if (this.status === "denied" && status !== "connected") return;
        this.set({ status: status === "connected" ? "connected" : status === "connecting" ? "connecting" : "offline" });
      },
      onSynced: ({ state }) => this.set({ synced: state }),
      onAuthenticationFailed: () => this.set({ status: "denied" }),
      onAuthenticated: () => this.set({ status: "connected" }),
      onStateless: ({ payload }) => this.stateless.forEach((fn) => fn(payload)),
      onAwarenessChange: ({ states }) => {
        const self = this.doc.clientID;
        this.set({
          peers: states
            .filter((s) => s.clientId !== self && s.user && typeof s.user === "object")
            .map((s) => ({ clientId: s.clientId, user: s.user, pointer: s.pointer ?? null, location: s.location ?? null, selection: s.selection ?? null }) as Peer),
        });
      },
    });
  }

  private set(patch: Partial<Pick<LiveDoc, "status" | "synced" | "peers">>) {
    Object.assign(this, patch);
    this.listeners.forEach((l) => l());
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  onStateless(fn: (payload: string) => void) {
    this.stateless.add(fn);
    return () => this.stateless.delete(fn);
  }

  setAwareness(field: string, value: unknown) {
    this.provider.setAwarenessField(field, value);
  }

  destroy() {
    this.provider.destroy();
    this.doc.destroy();
  }
}

/*
 * A small cache so React's development double-mount (and quick navigations
 * back and forth) reuse one connection instead of opening two. A document is
 * destroyed a moment after its last user unmounts.
 */
const cache = new Map<string, { live: LiveDoc; refs: number; timer: ReturnType<typeof setTimeout> | null }>();

function getLive(name: string): LiveDoc {
  let entry = cache.get(name);
  if (!entry) {
    entry = { live: new LiveDoc(name), refs: 0, timer: null };
    cache.set(name, entry);
  }
  return entry.live;
}

function retain(name: string) {
  const entry = cache.get(name);
  if (!entry) return;
  entry.refs++;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
}

function release(name: string) {
  const entry = cache.get(name);
  if (!entry) return;
  entry.refs--;
  if (entry.refs <= 0) {
    entry.timer = setTimeout(() => {
      if (entry.refs <= 0) {
        entry.live.destroy();
        cache.delete(name);
      }
    }, 1500);
  }
}

/** The live document for a name. Client-only: render the caller with ssr disabled. */
export function useLiveDoc(name: string): LiveDoc {
  const live = getLive(name);
  useEffect(() => {
    retain(name);
    return () => release(name);
  }, [name]);
  return live;
}

export function useLiveStatus(live: LiveDoc) {
  const status = useSyncExternalStore(live.subscribe, () => live.status, () => "connecting" as ConnectionStatus);
  const synced = useSyncExternalStore(live.subscribe, () => live.synced, () => false);
  return { status, synced };
}

export function usePeers(live: LiveDoc): Peer[] {
  return useSyncExternalStore(live.subscribe, () => live.peers, () => EMPTY);
}
const EMPTY: Peer[] = [];
