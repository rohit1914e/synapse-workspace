/**
 * Demo data: a fictional product team ("Orbit Labs") with a meeting-notes document, a whiteboard, a task
 * board, comments with a mention and a second member. Document and whiteboard content is written as real
 * Yjs state, exactly what the sync server would persist. Everything is invented.
 *   npm run db:seed
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import * as Y from "yjs";
import { db } from "../src/lib/db";
import { createComment } from "../src/lib/comments";
import { createDocument } from "../src/lib/documents";
import { createTask, updateTask } from "../src/lib/tasks";
import { createWorkspace } from "../src/lib/workspaces";
import { DOC_FIELD, addShape, stateOf } from "../src/lib/yjs-content";

const PASSWORD = process.env.DEMO_PASSWORD ?? "synapse-demo-2026";
const OWNER = "priya@example.com";
const EDITOR = "arjun@example.com";

function block(doc: Y.Doc, type: string, text: string, attrs: Record<string, unknown> = {}) {
  const el = new Y.XmlElement(type);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v as string);
  el.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment(DOC_FIELD).push([el]);
}

async function save(documentId: string, doc: Y.Doc) {
  const state = Buffer.from(stateOf(doc));
  await db.documentState.upsert({ where: { documentId }, update: { state }, create: { documentId, state } });
}

async function main() {
  await db.user.deleteMany({ where: { email: { in: [OWNER, EDITOR] } } });
  await db.workspace.deleteMany({ where: { slug: "orbit-labs" } });
  const passwordHash = await bcrypt.hash(PASSWORD, 12);
  const priya = await db.user.create({ data: { email: OWNER, name: "Priya Nair", passwordHash, color: "#8ec9ff" } });
  const arjun = await db.user.create({ data: { email: EDITOR, name: "Arjun Mehta", passwordHash, color: "#f4a6c8" } });
  const ws = await createWorkspace(priya, { name: "Orbit Labs", slug: "orbit-labs" });
  await db.membership.create({ data: { userId: arjun.id, workspaceId: ws.id, role: "EDITOR" } });
  const p = { userId: priya.id, userName: priya.name, workspaceId: ws.id };
  const a = { userId: arjun.id, userName: arjun.name, workspaceId: ws.id };

  // A meeting-notes document.
  const notes = await createDocument(p, { title: "Sprint 14 planning", kind: "DOC" });
  const d = new Y.Doc();
  block(d, "heading", "Sprint 14 planning", { level: 1 });
  block(d, "paragraph", "Goal: ship the onboarding checklist and cut p95 page load below 1.2 seconds.");
  block(d, "heading", "Decisions", { level: 2 });
  block(d, "paragraph", "We keep weekly releases. The checklist ships behind a flag first, then to everyone.");
  block(d, "paragraph", "Image uploads move to direct-to-storage; Arjun owns the migration.");
  block(d, "heading", "Open questions", { level: 2 });
  block(d, "paragraph", "Do we backfill the checklist for existing workspaces, or only new ones?");
  await save(notes.id, d);

  // A whiteboard.
  const board = await createDocument(p, { title: "Onboarding flow", kind: "BOARD" });
  const b = new Y.Doc();
  const shapes: [string, "sticky" | "rect" | "arrow" | "ellipse", number, number, number, number, string, string][] = [
    ["s1", "ellipse", 80, 120, 140, 70, "#8ec9ff", "Sign up"],
    ["s2", "rect", 320, 120, 160, 70, "#c9b8ff", "Create workspace"],
    ["s3", "rect", 580, 120, 160, 70, "#c9b8ff", "Invite team"],
    ["s4", "ellipse", 840, 120, 140, 70, "#9be0b0", "First doc"],
    ["a1", "arrow", 220, 155, 100, 0, "#e6e8ee", ""],
    ["a2", "arrow", 480, 155, 100, 0, "#e6e8ee", ""],
    ["a3", "arrow", 740, 155, 100, 0, "#e6e8ee", ""],
    ["n1", "sticky", 320, 290, 190, 120, "#ffe08a", "Show the checklist here, not in a modal"],
    ["n2", "sticky", 580, 290, 190, 120, "#ffb3c7", "Drop-off is highest at invite. Make skipping easy."],
  ];
  shapes.forEach(([id, type, x, y, w, h, color, text], z) => addShape(b, { id, type, x, y, w, h, color, text, z }));
  await save(board.id, b);

  // Tasks.
  const titles: [string, "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE"][] = [
    ["Backfill checklist for existing workspaces", "TODO"],
    ["Direct-to-storage image uploads", "IN_PROGRESS"],
    ["Checklist behind a feature flag", "IN_REVIEW"],
    ["Measure p95 page load", "DONE"],
    ["Write release notes", "TODO"],
  ];
  const tasks = [];
  for (const [title, status] of titles) tasks.push(await createTask(p, { title, status }));
  const due = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const meta: [number, string | null, string | null][] = [[0, priya.id, due(7)], [1, arjun.id, due(3)], [2, priya.id, due(1)], [3, arjun.id, null]];
  for (const [i, assigneeId, dueDate] of meta) {
    const t = await db.task.findUniqueOrThrow({ where: { id: tasks[i].id } });
    await updateTask(p, { taskId: t.id, version: t.version, title: t.title, description: "", assigneeId, dueDate, status: t.status, documentIds: i === 1 ? [notes.id] : [] });
  }

  // Comments, one with a mention.
  const c = await createComment(a, { documentId: notes.id, body: "I'd backfill, but only for workspaces active in the last 30 days.", quote: "Do we backfill the checklist for existing workspaces, or only new ones?", mentions: [priya.id] });
  await createComment(p, { documentId: notes.id, body: "Agreed. I'll add the 30-day rule to the task.", parentId: c.comment.id, mentions: [] });

  console.log(`Seeded workspace "Orbit Labs". Sign in as ${OWNER} (owner) or ${EDITOR} (editor) with password ${PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
