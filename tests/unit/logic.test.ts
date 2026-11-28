import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { positionBetween } from "@/lib/positions";
import { resolveMentions, splitMentions } from "@/lib/mentions";
import { can } from "@/lib/permissions";
import { DOC_FIELD, addShape, docPlainText, readShapes, restoreContent, shapesMap } from "@/lib/yjs-content";
import { describeActivity } from "@/lib/activity";

describe("positionBetween", () => {
  it("places between, above and below neighbours", () => {
    expect(positionBetween(null, null)).toBe(1024);
    expect(positionBetween(1024, null)).toBe(2048);
    expect(positionBetween(null, 1024)).toBe(0);
    expect(positionBetween(1, 2)).toBe(1.5);
  });
  it("reports when two neighbours can't be split", () => {
    expect(positionBetween(1, 1)).toBeNull();
    expect(positionBetween(1, 1 + Number.EPSILON)).toBeNull();
  });
});

describe("mentions", () => {
  const members = [
    { id: "u1", name: "Asha" },
    { id: "u2", name: "Asha Rao" },
  ];
  it("keeps only picked members whose @name is in the text, never the author", () => {
    expect(resolveMentions("hi @Asha Rao", ["u2", "u1"], members, "u9").map((m) => m.id)).toEqual(["u2", "u1"]);
    expect(resolveMentions("hi there", ["u2"], members, "u9")).toEqual([]);
    expect(resolveMentions("@Asha", ["u1"], members, "u1")).toEqual([]);
    expect(resolveMentions("@Asha", ["zz"], members, "u9")).toEqual([]);
  });
  it("splits text so the longest name wins", () => {
    expect(splitMentions("ping @Asha Rao now", ["Asha", "Asha Rao"])).toEqual([
      { text: "ping ", mention: false },
      { text: "@Asha Rao", mention: true },
      { text: " now", mention: false },
    ]);
    expect(splitMentions("a (b)", ["(b"])).toEqual([{ text: "a (b)", mention: false }]);
  });
});

describe("permissions", () => {
  it("lets viewers comment but not edit", () => {
    expect(can("VIEWER", "comments.write")).toBe(true);
    expect(can("VIEWER", "content.edit")).toBe(false);
    expect(can("EDITOR", "members.manage")).toBe(false);
    expect(can("OWNER", "members.manage")).toBe(true);
  });
});

describe("restoreContent", () => {
  const para = (doc: Y.Doc, text: string) => {
    const p = new Y.XmlElement("paragraph");
    p.insert(0, [new Y.XmlText(text)]);
    doc.getXmlFragment(DOC_FIELD).insert(doc.getXmlFragment(DOC_FIELD).length, [p]);
  };

  it("brings a document back to a snapshot as a change that merges on other replicas", () => {
    const live = new Y.Doc();
    para(live, "one");
    const snapshot = Y.encodeStateAsUpdate(live);
    para(live, "two");
    const replica = new Y.Doc();
    Y.applyUpdate(replica, Y.encodeStateAsUpdate(live));
    const before = Y.encodeStateVector(replica);
    restoreContent("DOC", live, snapshot);
    expect(docPlainText(live)).toBe("one");
    Y.applyUpdate(replica, Y.encodeStateAsUpdate(live, before));
    expect(docPlainText(replica)).toBe("one");
  });

  it("restores whiteboard shapes, removing new ones and reverting changed properties", () => {
    const live = new Y.Doc();
    addShape(live, { id: "a", type: "rect", x: 0, y: 0, w: 10, h: 10, color: "#fff", text: "", z: 1 });
    const snapshot = Y.encodeStateAsUpdate(live);
    shapesMap(live).get("a")!.set("x", 99);
    addShape(live, { id: "b", type: "ellipse", x: 5, y: 5, w: 10, h: 10, color: "#000", text: "", z: 2 });
    restoreContent("BOARD", live, snapshot);
    expect(readShapes(live)).toEqual([{ id: "a", type: "rect", x: 0, y: 0, w: 10, h: 10, color: "#fff", text: "", z: 1 }]);
  });

  it("ignores malformed shapes", () => {
    const d = new Y.Doc();
    const m = new Y.Map();
    m.set("type", "virus");
    shapesMap(d).set("x", m as Y.Map<unknown>);
    expect(readShapes(d)).toEqual([]);
  });
});

describe("describeActivity", () => {
  it("writes plain sentences", () => {
    expect(describeActivity({ verb: "task.moved", actorName: "A", data: { number: 4, title: "Ship", to: "DONE" } })).toBe("moved SYN-4 Ship to Done");
    expect(describeActivity({ verb: "document.created", actorName: "A", data: { title: "Board", kind: "BOARD" } })).toBe("created the whiteboard Board");
  });
});
