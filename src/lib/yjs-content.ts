import * as Y from "yjs";

/**
 * Where content lives inside each kind of Y.Doc. Shared by the editor, the
 * whiteboard, the sync server (restore) and the seed script, so every one of
 * them reads and writes the same structure.
 */
export const DOC_FIELD = "default"; // Tiptap's Collaboration extension default
export const SHAPES_FIELD = "shapes";

export type ShapeType = "rect" | "ellipse" | "sticky" | "arrow" | "text";
export const SHAPE_TYPES: ShapeType[] = ["rect", "ellipse", "sticky", "arrow", "text"];

/**
 * One whiteboard shape. Each shape is its own Y.Map inside the "shapes" map, so
 * two people changing different properties of the same shape at once (one
 * drags it, the other recolours it) both keep their change.
 * Arrows run from (x, y) to (x + w, y + h); w and h may be negative.
 */
export type Shape = {
  id: string;
  type: ShapeType;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  text: string;
  z: number;
};

export function shapesMap(doc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return doc.getMap<Y.Map<unknown>>(SHAPES_FIELD);
}

export function readShape(id: string, m: Y.Map<unknown>): Shape | null {
  const type = m.get("type");
  if (typeof type !== "string" || !SHAPE_TYPES.includes(type as ShapeType)) return null;
  const num = (k: string, d = 0) => {
    const v = m.get(k);
    return typeof v === "number" && Number.isFinite(v) ? v : d;
  };
  const str = (k: string, d = "") => {
    const v = m.get(k);
    return typeof v === "string" ? v : d;
  };
  return { id, type: type as ShapeType, x: num("x"), y: num("y"), w: num("w", 100), h: num("h", 80), color: str("color", "#8ec9ff"), text: str("text"), z: num("z") };
}

export function readShapes(doc: Y.Doc): Shape[] {
  const out: Shape[] = [];
  shapesMap(doc).forEach((m, id) => {
    if (m instanceof Y.Map) {
      const s = readShape(id, m);
      if (s) out.push(s);
    }
  });
  return out.sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
}

export function addShape(doc: Y.Doc, shape: Shape) {
  const m = new Y.Map<unknown>();
  for (const [k, v] of Object.entries(shape)) if (k !== "id") m.set(k, v);
  shapesMap(doc).set(shape.id, m);
}

/**
 * Makes the live document's content equal to a snapshot's, as one ordinary
 * Yjs change. Because it is a change (not a reset), every connected client
 * merges it like any other edit and nobody has to reload.
 */
export function restoreContent(kind: "DOC" | "BOARD", live: Y.Doc, snapshotState: Uint8Array) {
  const snap = new Y.Doc();
  Y.applyUpdate(snap, snapshotState);
  live.transact(() => {
    if (kind === "DOC") {
      const target = live.getXmlFragment(DOC_FIELD);
      const source = snap.getXmlFragment(DOC_FIELD);
      if (target.length > 0) target.delete(0, target.length);
      const clones = source.toArray().map((node) => node.clone());
      if (clones.length > 0) target.insert(0, clones as (Y.XmlElement | Y.XmlText)[]);
    } else {
      const target = shapesMap(live);
      const source = shapesMap(snap);
      for (const id of Array.from(target.keys())) if (!source.has(id)) target.delete(id);
      source.forEach((srcShape, id) => {
        const existing = target.get(id);
        if (existing instanceof Y.Map) {
          // Only touch properties that differ, so the restore is a minimal change.
          for (const k of Array.from(existing.keys())) if (!srcShape.has(k)) existing.delete(k);
          srcShape.forEach((v, k) => {
            if (existing.get(k) !== v) existing.set(k, v);
          });
        } else {
          const m = new Y.Map<unknown>();
          srcShape.forEach((v, k) => m.set(k, v));
          target.set(id, m);
        }
      });
    }
  });
  snap.destroy();
}

/** Plain text of a document, for previews and tests. */
export function docPlainText(doc: Y.Doc): string {
  const walk = (node: Y.XmlElement | Y.XmlText | Y.XmlFragment): string => {
    if (node instanceof Y.XmlText) return node.toString().replace(/<[^>]+>/g, "");
    const inner = node.toArray().map((c) => walk(c as Y.XmlElement | Y.XmlText)).join("");
    return node instanceof Y.XmlElement && ["paragraph", "heading", "listItem", "blockquote", "codeBlock", "taskItem"].includes(node.nodeName) ? `${inner}\n` : inner;
  };
  return walk(doc.getXmlFragment(DOC_FIELD)).trim();
}

export function stateOf(doc: Y.Doc): Uint8Array {
  return Y.encodeStateAsUpdate(doc);
}
