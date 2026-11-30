"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as Y from "yjs";
import { ArrowUpRight, BringToFront, Circle, Hand, Maximize, Minus, MousePointer2, Plus, Redo2, Square, StickyNote, Trash2, Type, Undo2 } from "lucide-react";
import { PERSON_COLORS } from "@/lib/colors";
import { readShape, readShapes, shapesMap, type Shape, type ShapeType } from "@/lib/yjs-content";
import type { Peer } from "@/components/sync/connection";
import { cn } from "@/lib/utils";

type Tool = "select" | "pan" | ShapeType;
type View = { x: number; y: number; zoom: number };
type Point = { x: number; y: number };

const SWATCHES = [...PERSON_COLORS.slice(0, 6), "#e6edf7"];
const DEFAULT_SIZE: Record<ShapeType, { w: number; h: number }> = {
  rect: { w: 180, h: 110 },
  ellipse: { w: 160, h: 110 },
  sticky: { w: 180, h: 160 },
  text: { w: 220, h: 48 },
  arrow: { w: 160, h: 0 },
};
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;

/** Shapes as a React-friendly snapshot that changes identity only when the Y.Map does. */
function useShapes(doc: Y.Doc): Shape[] {
  const ref = useRef<{ doc: Y.Doc; shapes: Shape[] } | null>(null);
  const subscribe = useCallback(
    (cb: () => void) => {
      const map = shapesMap(doc);
      const handler = () => {
        ref.current = { doc, shapes: readShapes(doc) };
        cb();
      };
      map.observeDeep(handler);
      return () => map.unobserveDeep(handler);
    },
    [doc],
  );
  const get = useCallback(() => {
    if (!ref.current || ref.current.doc !== doc) ref.current = { doc, shapes: readShapes(doc) };
    return ref.current.shapes;
  }, [doc]);
  return useSyncExternalStore(subscribe, get, () => EMPTY);
}
const EMPTY: Shape[] = [];

function bounds(s: Shape) {
  const x1 = Math.min(s.x, s.x + s.w);
  const y1 = Math.min(s.y, s.y + s.h);
  return { x: x1, y: y1, w: Math.abs(s.w), h: Math.abs(s.h) };
}

function ToolbarButton({ label, active, onClick, disabled, children, shortcut }: { label: string; active?: boolean; onClick: () => void; disabled?: boolean; children: React.ReactNode; shortcut?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn("grid size-9 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-raised hover:text-foreground disabled:opacity-40", active && "bg-pink text-primary-foreground hover:bg-pink hover:text-primary-foreground")}
    >
      {children}
    </button>
  );
}

/**
 * An infinite canvas over a Y.Map of shapes. Each shape is its own Y.Map, so
 * concurrent moves, resizes, recolours and text edits of the same shape by
 * different people all survive. Undo only undoes your own changes.
 */
export function Whiteboard({
  doc,
  canEdit,
  peers,
  onAwareness,
  className,
}: {
  doc: Y.Doc;
  canEdit: boolean;
  peers: Peer[];
  onAwareness?: (field: "pointer" | "selection", value: unknown) => void;
  className?: string;
}) {
  const shapes = useShapes(doc);
  const origin = useMemo(() => ({ local: true }), []);
  const undo = useMemo(() => new Y.UndoManager(shapesMap(doc), { trackedOrigins: new Set([origin]), captureTimeout: 400 }), [doc, origin]);
  useEffect(() => () => undo.destroy(), [undo]);

  const [tool, setTool] = useState<Tool>("select");
  const [view, setView] = useState<View>({ x: 80, y: 60, zoom: 1 });
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [color, setColor] = useState<string>(PERSON_COLORS[3]);
  const surface = useRef<HTMLDivElement>(null);
  const gesture = useRef<
    | { kind: "pan"; start: Point; view: View }
    | { kind: "move"; id: string; start: Point; orig: Point }
    | { kind: "resize"; id: string; handle: "se" | "start" | "end"; start: Point; orig: Shape }
    | { kind: "create"; id: string; type: ShapeType; start: Point }
    | null
  >(null);
  const spaceDown = useRef(false);

  const selectedShape = shapes.find((s) => s.id === selected) ?? null;
  const selectedExists = selectedShape !== null;

  useEffect(() => {
    onAwareness?.("selection", selectedExists && selected ? [selected] : []);
  }, [selected, selectedExists, onAwareness]);

  const toWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const r = surface.current!.getBoundingClientRect();
      return { x: (clientX - r.left - view.x) / view.zoom, y: (clientY - r.top - view.y) / view.zoom };
    },
    [view],
  );

  const write = useCallback((fn: (map: Y.Map<Y.Map<unknown>>) => void) => doc.transact(() => fn(shapesMap(doc)), origin), [doc, origin]);
  const patch = useCallback(
    (id: string, values: Partial<Omit<Shape, "id" | "type">>) =>
      write((map) => {
        const m = map.get(id);
        if (!m) return;
        for (const [k, v] of Object.entries(values)) if (m.get(k) !== v) m.set(k, typeof v === "number" ? Math.round(v * 10) / 10 : v);
      }),
    [write],
  );
  const topZ = useCallback(() => shapes.reduce((z, s) => Math.max(z, s.z), 0) + 1, [shapes]);

  const remove = useCallback(
    (id: string) => {
      write((map) => map.delete(id));
      setSelected(null);
      setEditing(null);
    },
    [write],
  );

  const zoomAt = useCallback((factor: number, at?: Point) => {
    setView((v) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
      const r = surface.current?.getBoundingClientRect();
      const cx = at?.x ?? (r ? r.width / 2 : 0);
      const cy = at?.y ?? (r ? r.height / 2 : 0);
      // Keep the point under the cursor still while zooming.
      return { zoom, x: cx - ((cx - v.x) / v.zoom) * zoom, y: cy - ((cy - v.y) / v.zoom) * zoom };
    });
  }, []);

  const fitAll = useCallback(() => {
    const r = surface.current?.getBoundingClientRect();
    if (!r || shapes.length === 0) return setView({ x: 80, y: 60, zoom: 1 });
    const bs = shapes.map(bounds);
    const minX = Math.min(...bs.map((b) => b.x));
    const minY = Math.min(...bs.map((b) => b.y));
    const maxX = Math.max(...bs.map((b) => b.x + b.w));
    const maxY = Math.max(...bs.map((b) => b.y + b.h));
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((r.width - 80) / Math.max(1, maxX - minX), (r.height - 80) / Math.max(1, maxY - minY), 1.5)));
    setView({ zoom, x: (r.width - (maxX - minX) * zoom) / 2 - minX * zoom, y: (r.height - (maxY - minY) * zoom) / 2 - minY * zoom });
  }, [shapes]);

  // Wheel: pan, or zoom with Ctrl/⌘ (also what trackpad pinch sends). Non-passive so the page doesn't scroll.
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        zoomAt(Math.exp(-e.deltaY * 0.0015), { x: e.clientX - r.left, y: e.clientY - r.top });
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const lastPointerSent = useRef(0);
  const sendPointer = (p: Point | null, now: number) => {
    if (p && now - lastPointerSent.current < 33) return;
    lastPointerSent.current = now;
    onAwareness?.("pointer", p ? { x: Math.round(p.x), y: Math.round(p.y) } : null);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (editing) return;
    if (e.button !== 0 && e.button !== 1) return;
    surface.current?.focus();
    const p = toWorld(e.clientX, e.clientY);
    const target = e.target as HTMLElement;
    const handle = target.closest<HTMLElement>("[data-handle]")?.dataset.handle as "se" | "start" | "end" | undefined;
    const shapeId = target.closest<HTMLElement>("[data-shape-id]")?.dataset.shapeId;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    if (tool === "pan" || e.button === 1 || spaceDown.current) {
      gesture.current = { kind: "pan", start: { x: e.clientX, y: e.clientY }, view };
      return;
    }
    if (canEdit && handle && selectedShape) {
      gesture.current = { kind: "resize", id: selectedShape.id, handle, start: p, orig: selectedShape };
      return;
    }
    if (tool === "select") {
      if (shapeId) {
        setSelected(shapeId);
        const s = shapes.find((x) => x.id === shapeId);
        if (s && canEdit) gesture.current = { kind: "move", id: shapeId, start: p, orig: { x: s.x, y: s.y } };
      } else {
        setSelected(null);
        gesture.current = { kind: "pan", start: { x: e.clientX, y: e.clientY }, view };
      }
      return;
    }
    if (!canEdit) return;
    // Drawing a new shape: it exists (and other people see it) from the first pointer move.
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const type = tool;
    const init: Shape = { id, type, x: p.x, y: p.y, w: 1, h: type === "arrow" ? 0 : 1, color: type === "text" ? "#e6edf7" : color, text: "", z: topZ() };
    write((map) => {
      const m = new Y.Map<unknown>();
      for (const [k, v] of Object.entries(init)) if (k !== "id") m.set(k, v);
      map.set(id, m);
    });
    gesture.current = { kind: "create", id, type, start: p };
    setSelected(id);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = toWorld(e.clientX, e.clientY);
    sendPointer(p, e.timeStamp);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pan") {
      setView({ ...g.view, x: g.view.x + (e.clientX - g.start.x), y: g.view.y + (e.clientY - g.start.y) });
    } else if (g.kind === "move") {
      patch(g.id, { x: g.orig.x + (p.x - g.start.x), y: g.orig.y + (p.y - g.start.y) });
    } else if (g.kind === "create") {
      if (g.type === "arrow") patch(g.id, { w: p.x - g.start.x, h: p.y - g.start.y });
      else patch(g.id, { x: Math.min(p.x, g.start.x), y: Math.min(p.y, g.start.y), w: Math.abs(p.x - g.start.x), h: Math.abs(p.y - g.start.y) });
    } else if (g.kind === "resize") {
      const o = g.orig;
      const dx = p.x - g.start.x;
      const dy = p.y - g.start.y;
      if (g.handle === "end") patch(g.id, { w: o.w + dx, h: o.h + dy });
      else if (g.handle === "start") patch(g.id, { x: o.x + dx, y: o.y + dy, w: o.w - dx, h: o.h - dy });
      else patch(g.id, { w: Math.max(24, o.w + dx), h: Math.max(24, o.h + dy) });
    }
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.kind === "create") {
      const m = shapesMap(doc).get(g.id);
      const s = m ? readShape(g.id, m) : null;
      const tiny = s && (s.type === "arrow" ? Math.hypot(s.w, s.h) < 8 : s.w < 12 || s.h < 12);
      if (s && tiny) {
        // A click (no drag) drops a shape of the default size.
        const d = DEFAULT_SIZE[s.type];
        patch(g.id, { w: d.w, h: d.h, x: s.type === "arrow" ? g.start.x : g.start.x - d.w / 2, y: s.type === "arrow" ? g.start.y : g.start.y - d.h / 2 });
      }
      setTool("select");
      if (s && (s.type === "text" || s.type === "sticky")) setEditing(g.id);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) undo.redo();
      else undo.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      undo.redo();
      return;
    }
    if (e.key === " ") {
      spaceDown.current = true;
      return;
    }
    if (e.key === "Escape") {
      setSelected(null);
      setTool("select");
      return;
    }
    if (!canEdit || !selectedShape) {
      const keys: Record<string, Tool> = { v: "select", h: "pan" };
      if (keys[e.key]) setTool(keys[e.key]);
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove(selectedShape.id);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selectedShape.type !== "arrow") setEditing(selectedShape.id);
    } else if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const step = e.shiftKey ? 40 : 8;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
      patch(selectedShape.id, { x: selectedShape.x + d[0], y: selectedShape.y + d[1] });
    }
  };

  const tools: { tool: Tool; label: string; icon: React.ReactNode; key: string; edit?: boolean }[] = [
    { tool: "select", label: "Select and move", icon: <MousePointer2 className="size-4" aria-hidden="true" />, key: "V" },
    { tool: "pan", label: "Pan", icon: <Hand className="size-4" aria-hidden="true" />, key: "H" },
    { tool: "rect", label: "Rectangle", icon: <Square className="size-4" aria-hidden="true" />, key: "R", edit: true },
    { tool: "ellipse", label: "Ellipse", icon: <Circle className="size-4" aria-hidden="true" />, key: "O", edit: true },
    { tool: "sticky", label: "Sticky note", icon: <StickyNote className="size-4" aria-hidden="true" />, key: "S", edit: true },
    { tool: "arrow", label: "Arrow", icon: <ArrowUpRight className="size-4" aria-hidden="true" />, key: "A", edit: true },
    { tool: "text", label: "Text", icon: <Type className="size-4" aria-hidden="true" />, key: "T", edit: true },
  ];

  const remoteSelections = new Map<string, string>();
  for (const p of peers) for (const id of p.selection ?? []) remoteSelections.set(id, p.user.color);

  const gridSize = 24 * view.zoom;

  return (
    <div className={cn("relative flex min-h-0 flex-col", className)}>
      <div className="absolute top-3 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-0.5 rounded-lg border border-border bg-popover/95 p-1 shadow-lg backdrop-blur" role="toolbar" aria-label="Whiteboard tools">
        {tools
          .filter((t) => canEdit || !t.edit)
          .map((t) => (
            <ToolbarButton key={t.tool} label={t.label} shortcut={t.key} active={tool === t.tool} onClick={() => setTool(t.tool)}>
              {t.icon}
            </ToolbarButton>
          ))}
        {canEdit && (
          <>
            <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
            <ToolbarButton label="Undo your last change" onClick={() => undo.undo()}>
              <Undo2 className="size-4" aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton label="Redo" onClick={() => undo.redo()}>
              <Redo2 className="size-4" aria-hidden="true" />
            </ToolbarButton>
          </>
        )}
      </div>

      {canEdit && (
        <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-1 rounded-lg border border-border bg-popover/95 p-1.5 shadow-lg" role="group" aria-label={selectedShape ? "Colour of the selected shape" : "Colour for new shapes"}>
          {SWATCHES.map((c) => {
            const active = selectedShape ? selectedShape.color === c : color === c;
            return (
              <button
                key={c}
                type="button"
                aria-label={`Colour ${c}`}
                aria-pressed={active}
                onClick={() => {
                  setColor(c);
                  if (selectedShape) patch(selectedShape.id, { color: c });
                }}
                className={cn("size-6 rounded-[3px_8px_8px_8px] ring-offset-2 ring-offset-popover", active && "ring-2 ring-foreground")}
                style={{ backgroundColor: c }}
              />
            );
          })}
          {selectedShape && (
            <>
              <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
              <ToolbarButton label="Bring to front" onClick={() => patch(selectedShape.id, { z: topZ() })}>
                <BringToFront className="size-4" aria-hidden="true" />
              </ToolbarButton>
              <ToolbarButton label="Delete shape" onClick={() => remove(selectedShape.id)}>
                <Trash2 className="size-4" aria-hidden="true" />
              </ToolbarButton>
            </>
          )}
        </div>
      )}

      <div className="absolute right-3 bottom-3 z-20 flex items-center gap-0.5 rounded-lg border border-border bg-popover/95 p-1 shadow-lg">
        <ToolbarButton label="Zoom out" onClick={() => zoomAt(1 / 1.2)}>
          <Minus className="size-4" aria-hidden="true" />
        </ToolbarButton>
        <button type="button" onClick={() => setView((v) => ({ ...v, zoom: 1 }))} className="tabular w-12 text-center text-xs text-muted-foreground hover:text-foreground" aria-label="Reset zoom to 100%">
          {Math.round(view.zoom * 100)}%
        </button>
        <ToolbarButton label="Zoom in" onClick={() => zoomAt(1.2)}>
          <Plus className="size-4" aria-hidden="true" />
        </ToolbarButton>
        <ToolbarButton label="Fit everything in view" onClick={fitAll}>
          <Maximize className="size-4" aria-hidden="true" />
        </ToolbarButton>
      </div>

      <div
        ref={surface}
        tabIndex={0}
        role="application"
        aria-label={`Whiteboard canvas with ${shapes.length} ${shapes.length === 1 ? "shape" : "shapes"}. ${canEdit ? "Pick a tool and drag to draw. Arrow keys move the selected shape, Enter edits its text, Delete removes it." : "Read only."}`}
        aria-roledescription="whiteboard"
        data-testid="board-surface"
        className={cn("relative min-h-0 flex-1 touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", tool === "pan" ? "cursor-grab" : tool === "select" ? "cursor-default" : "cursor-crosshair")}
        style={{
          backgroundColor: "var(--background)",
          backgroundImage: "radial-gradient(rgb(142 201 255 / 0.18) 1px, transparent 1.2px)",
          backgroundSize: `${gridSize}px ${gridSize}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={(e) => sendPointer(null, e.timeStamp)}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => {
          if (e.key === " ") spaceDown.current = false;
        }}
        onDoubleClick={(e) => {
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-shape-id]")?.dataset.shapeId;
          const s = shapes.find((x) => x.id === id);
          if (canEdit && s && s.type !== "arrow") setEditing(s.id);
        }}
      >
        <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden="true">
            <defs>
              {[...new Set([...SWATCHES, ...PERSON_COLORS])].map((c) => (
                <marker key={c} id={`head-${c.slice(1)}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M0 0 L10 5 L0 10 z" fill={c} />
                </marker>
              ))}
            </defs>
          </svg>
          {shapes.map((s) => {
            const isSel = s.id === selected;
            const remote = remoteSelections.get(s.id);
            if (s.type === "arrow") {
              const b = bounds(s);
              const pad = 12;
              return (
                <svg
                  key={s.id}
                  data-shape-id={s.id}
                  data-shape-type="arrow"
                  className="absolute overflow-visible"
                  style={{ left: b.x - pad, top: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, zIndex: s.z }}
                  aria-hidden="true"
                >
                  <line x1={s.x - b.x + pad} y1={s.y - b.y + pad} x2={s.x + s.w - b.x + pad} y2={s.y + s.h - b.y + pad} stroke="transparent" strokeWidth={16} style={{ pointerEvents: "stroke" }} />
                  <line
                    x1={s.x - b.x + pad}
                    y1={s.y - b.y + pad}
                    x2={s.x + s.w - b.x + pad}
                    y2={s.y + s.h - b.y + pad}
                    stroke={s.color}
                    strokeWidth={isSel || remote ? 3.5 : 2.5}
                    strokeLinecap="round"
                    markerEnd={`url(#head-${s.color.slice(1)})`}
                    style={{ pointerEvents: "none", filter: remote && !isSel ? `drop-shadow(0 0 3px ${remote})` : undefined }}
                  />
                </svg>
              );
            }
            const base = "absolute flex items-center justify-center overflow-hidden p-2 text-center break-words whitespace-pre-wrap";
            const style: React.CSSProperties = { left: s.x, top: s.y, width: s.w, height: s.h, zIndex: s.z };
            let look = "";
            if (s.type === "rect") {
              look = "rounded-md border-2 text-sm";
              Object.assign(style, { borderColor: s.color, backgroundColor: `${s.color}1f`, color: "var(--foreground)" });
            } else if (s.type === "ellipse") {
              look = "rounded-[50%] border-2 text-sm";
              Object.assign(style, { borderColor: s.color, backgroundColor: `${s.color}1f`, color: "var(--foreground)" });
            } else if (s.type === "sticky") {
              look = "items-start justify-start rounded-[3px_3px_14px_3px] text-left font-serif text-[15px] leading-snug shadow-[0_6px_18px_rgb(0_0_0/0.35)]";
              Object.assign(style, { backgroundColor: s.color, color: "#13202f" });
            } else {
              look = "justify-start p-1 text-left text-xl font-semibold";
              Object.assign(style, { color: s.color });
            }
            return (
              <div key={s.id} data-shape-id={s.id} data-shape-type={s.type} className={cn(base, look)} style={style}>
                {editing === s.id ? null : s.text || (s.type === "text" ? <span className="opacity-50">Text</span> : null)}
              </div>
            );
          })}

          {/* Other people's selections */}
          {shapes
            .filter((s) => remoteSelections.has(s.id) && s.id !== selected && s.type !== "arrow")
            .map((s) => {
              const b = bounds(s);
              return <div key={`r-${s.id}`} className="pointer-events-none absolute rounded-md border-2 border-dashed" style={{ left: b.x - 5, top: b.y - 5, width: b.w + 10, height: b.h + 10, borderColor: remoteSelections.get(s.id), zIndex: 9998 }} aria-hidden="true" />;
            })}

          {/* Your selection and its handles */}
          {selectedShape && (
            <>
              {selectedShape.type !== "arrow" && (
                <div className="pointer-events-none absolute rounded-md border-2 border-pink" style={{ ...(() => { const b = bounds(selectedShape); return { left: b.x - 4, top: b.y - 4, width: b.w + 8, height: b.h + 8 }; })(), zIndex: 9999 }} aria-hidden="true" />
              )}
              {canEdit &&
                (selectedShape.type === "arrow"
                  ? (["start", "end"] as const).map((h) => (
                      <div
                        key={h}
                        data-handle={h}
                        className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full border-2 border-pink bg-background"
                        style={{ left: h === "start" ? selectedShape.x : selectedShape.x + selectedShape.w, top: h === "start" ? selectedShape.y : selectedShape.y + selectedShape.h, zIndex: 10000 }}
                        aria-hidden="true"
                      />
                    ))
                  : (
                      <div
                        data-handle="se"
                        data-testid="resize-handle"
                        className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize rounded-[3px] border-2 border-pink bg-background"
                        style={{ left: selectedShape.x + selectedShape.w + 4, top: selectedShape.y + selectedShape.h + 4, zIndex: 10000 }}
                        aria-hidden="true"
                      />
                    ))}
            </>
          )}

          {/* Inline text editing */}
          {editing &&
            (() => {
              const s = shapes.find((x) => x.id === editing);
              if (!s) return null;
              return (
                <textarea
                  key={s.id}
                  autoFocus
                  defaultValue={s.text}
                  aria-label="Shape text"
                  maxLength={2000}
                  className="absolute resize-none rounded-md border-2 border-pink bg-popover p-2 text-sm text-foreground outline-none"
                  style={{ left: s.x, top: s.y, width: Math.max(140, s.w), height: Math.max(60, s.h), zIndex: 10001 }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) (e.target as HTMLTextAreaElement).blur();
                  }}
                  onBlur={(e) => {
                    patch(s.id, { text: e.target.value });
                    setEditing(null);
                    surface.current?.focus();
                  }}
                />
              );
            })()}

          {/* Live cursors */}
          {peers
            .filter((p) => p.pointer)
            .map((p) => (
              <div
                key={p.clientId}
                className="pointer-events-none absolute transition-transform duration-75 ease-linear"
                style={{ transform: `translate(${p.pointer!.x}px, ${p.pointer!.y}px) scale(${1 / view.zoom})`, transformOrigin: "0 0", zIndex: 20000 }}
                data-testid="remote-cursor"
                aria-hidden="true"
              >
                <svg width="18" height="20" viewBox="0 0 18 20" className="drop-shadow">
                  <path d="M1 1 L1 16 L5.5 12 L9 19 L12 17.5 L8.6 10.8 L15 10.5 Z" fill={p.user.color} stroke="#0f1a2b" strokeWidth="1.2" />
                </svg>
                <span className="marker-tag absolute top-4 left-3 px-1.5 py-1 text-[11px] whitespace-nowrap" style={{ backgroundColor: p.user.color }}>
                  {p.user.name}
                </span>
              </div>
            ))}
        </div>

        {shapes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
            <p className="max-w-xs text-sm text-muted-foreground">
              {canEdit ? "Empty board. Pick a sticky note or a shape above and click anywhere to place it." : "Nothing on this board yet."}
            </p>
          </div>
        )}
      </div>

      {/* A text alternative: every shape, reachable without a pointer. */}
      <ul className="sr-only" aria-label="Shapes on this board">
        {shapes.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => { setSelected(s.id); surface.current?.focus(); }}>
              {s.type === "sticky" ? "Sticky note" : s.type === "rect" ? "Rectangle" : s.type === "ellipse" ? "Ellipse" : s.type === "arrow" ? "Arrow" : "Text"}
              {s.text ? `: ${s.text}` : ""}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
