"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, FileText, Plus } from "lucide-react";
import { PersonDot } from "@/components/app/people";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createTaskAction, moveTaskAction } from "@/app/w/[slug]/actions";
import { formatDue, isOverdue } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TaskDialog } from "./task-dialog";

export const STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { TODO: "To do", IN_PROGRESS: "In progress", IN_REVIEW: "In review", DONE: "Done" };
const STATUS_COLOR: Record<Status, string> = { TODO: "var(--sky)", IN_PROGRESS: "var(--amber)", IN_REVIEW: "var(--violet)", DONE: "var(--mint)" };

export type TaskCard = {
  id: string;
  number: number;
  title: string;
  description: string;
  status: Status;
  version: number;
  assignee: { id: string; name: string; color: string } | null;
  dueDate: string | null;
  docs: { id: string; title: string; kind: "DOC" | "BOARD" }[];
};

type Columns = Record<Status, string[]>;

function columnsOf(tasks: TaskCard[]): Columns {
  const cols: Columns = { TODO: [], IN_PROGRESS: [], IN_REVIEW: [], DONE: [] };
  for (const t of tasks) cols[t.status].push(t.id);
  return cols;
}

function Card({ task, slug, dragging, overlay }: { task: TaskCard; slug: string; dragging?: boolean; overlay?: boolean }) {
  const today = new Date();
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-card p-3 text-left shadow-sm",
        dragging && "opacity-40",
        overlay && "rotate-1 border-pink shadow-xl",
      )}
    >
      <div className="flex items-start gap-2">
        <span className="tabular mt-0.5 text-xs text-muted-foreground">SYN-{task.number}</span>
        <span className="min-w-0 flex-1 text-sm font-medium break-words">{task.title}</span>
      </div>
      {(task.assignee || task.dueDate || task.docs.length > 0) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          {task.dueDate && (
            <span className={cn("inline-flex items-center gap-1", task.status !== "DONE" && isOverdue(new Date(task.dueDate), today) && "text-destructive")}>
              <CalendarDays className="size-3.5" aria-hidden="true" />
              {task.status !== "DONE" && isOverdue(new Date(task.dueDate), today) ? "Overdue " : ""}
              {formatDue(new Date(task.dueDate))}
            </span>
          )}
          {task.docs.length > 0 && (
            <span className="inline-flex items-center gap-1" title={task.docs.map((d) => d.title).join(", ")}>
              <FileText className="size-3.5" aria-hidden="true" /> {task.docs.length} linked
            </span>
          )}
          {task.assignee && (
            <span className="ml-auto inline-flex items-center gap-1.5">
              <PersonDot name={task.assignee.name} color={task.assignee.color} size="sm" />
              <span className="sr-only">Assigned to {task.assignee.name}</span>
            </span>
          )}
        </div>
      )}
      {!overlay && (
        <Link href={`/w/${slug}/tasks?task=${task.id}`} scroll={false} className="absolute inset-0 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={`Open SYN-${task.number} ${task.title}`} />
      )}
    </div>
  );
}

function SortableCard({ task, slug, disabled }: { task: TaskCard; slug: string; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className="relative"
      data-testid="task-card"
      data-task-id={task.id}
      {...attributes}
      {...listeners}
      aria-roledescription={disabled ? undefined : "draggable task"}
      aria-describedby={disabled ? undefined : "dnd-instructions"}
    >
      <Card task={task} slug={slug} dragging={isDragging} />
    </li>
  );
}

function Column({ status, ids, tasks, slug, canEdit }: { status: Status; ids: string[]; tasks: Map<string, TaskCard>; slug: string; canEdit: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}` });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <section aria-labelledby={`col-${status}`} className="flex w-[18.5rem] shrink-0 flex-col rounded-xl border border-border bg-card/40" data-testid={`column-${status}`}>
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <span className="size-2.5 rounded-[2px_6px_6px_6px]" style={{ backgroundColor: STATUS_COLOR[status] }} aria-hidden="true" />
        <h2 id={`col-${status}`} className="text-sm font-semibold">
          {STATUS_LABEL[status]}
        </h2>
        <span className="tabular text-xs text-muted-foreground">{ids.length}</span>
        {canEdit && (
          <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label={`Add a task to ${STATUS_LABEL[status]}`} onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" />
          </Button>
        )}
      </header>
      {adding && (
        <form
          className="px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            start(async () => {
              const res = await createTaskAction(slug, { title, status });
              if (!res.ok) return void toast.error(res.message);
              setTitle("");
              router.refresh();
            });
          }}
        >
          <label className="sr-only" htmlFor={`new-${status}`}>
            New task title
          </label>
          <Input id={`new-${status}`} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="What needs doing?" onKeyDown={(e) => e.key === "Escape" && setAdding(false)} />
          <div className="mt-2 flex gap-2">
            <Button type="submit" size="sm" disabled={pending || !title.trim()}>
              {pending ? "Adding" : "Add task"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      <SortableContext id={status} items={ids} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className={cn("grid min-h-24 flex-1 content-start gap-2 rounded-b-xl p-3 pt-1 transition-colors", isOver && "bg-raised/50")}>
          {ids.map((id) => {
            const t = tasks.get(id);
            return t ? <SortableCard key={id} task={t} slug={slug} disabled={!canEdit} /> : null;
          })}
          {ids.length === 0 && <li className="py-6 text-center text-xs text-muted-foreground">{canEdit ? "Drop tasks here" : "No tasks"}</li>}
        </ul>
      </SortableContext>
    </section>
  );
}

/**
 * The kanban. Dragging reorders locally right away; the server then places
 * the card between its new neighbours (or reports why it couldn't), and every
 * other open board refreshes through the workspace channel.
 */
export function Kanban({
  slug,
  tasks,
  canEdit,
  members,
  documents,
}: {
  slug: string;
  tasks: TaskCard[];
  canEdit: boolean;
  members: { id: string; name: string; color: string }[];
  documents: { id: string; title: string; kind: "DOC" | "BOARD" }[];
}) {
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const [cols, setCols] = useState<Columns>(() => columnsOf(tasks));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [fromStatus, setFromStatus] = useState<Status | null>(null);
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const openId = params.get("task");
  const openTask = openId ? byId.get(openId) : undefined;

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const findColumn = (id: string): Status | null => {
    if (id.startsWith("col:")) return id.slice(4) as Status;
    return (STATUSES.find((s) => cols[s].includes(id)) as Status | undefined) ?? null;
  };

  const onDragStart = (e: DragStartEvent) => {
    setActiveId(String(e.active.id));
    setFromStatus(findColumn(String(e.active.id)));
  };

  const onDragOver = (e: DragOverEvent) => {
    const active = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    if (!over) return;
    const from = findColumn(active);
    const to = findColumn(over);
    if (!from || !to || from === to) return;
    setCols((c) => {
      const target = [...c[to]];
      const overIndex = over.startsWith("col:") ? target.length : Math.max(0, target.indexOf(over));
      target.splice(overIndex, 0, active);
      return { ...c, [from]: c[from].filter((x) => x !== active), [to]: target };
    });
  };

  const onDragEnd = (e: DragEndEvent) => {
    const active = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    setActiveId(null);
    const col = findColumn(active);
    if (!over || !col) return setCols(columnsOf(tasks));
    let ids = cols[col];
    if (!over.startsWith("col:") && findColumn(over) === col) {
      const oldIndex = ids.indexOf(active);
      const newIndex = ids.indexOf(over);
      if (oldIndex !== newIndex) ids = arrayMove(ids, oldIndex, newIndex);
    }
    const original = columnsOf(tasks);
    if (col === fromStatus && ids.join() === original[col].join()) return;
    setCols((c) => ({ ...c, [col]: ids }));
    const index = ids.indexOf(active);
    const afterId = index > 0 ? ids[index - 1] : null;
    void moveTaskAction(slug, { taskId: active, status: col, afterId }).then((res) => {
      if (!res.ok) {
        toast.error(res.message);
        setCols(original);
      } else if (col !== fromStatus) {
        toast.success(`Moved to ${STATUS_LABEL[col]}.`);
      }
      router.refresh();
    });
  };

  const activeTask = activeId ? byId.get(activeId) : null;

  return (
    <>
      <p id="dnd-instructions" className="sr-only">
        Press space or enter to pick up a task, use the arrow keys to move it between columns, and press space or enter again to drop it.
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActiveId(null);
          setCols(columnsOf(tasks));
        }}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${byId.get(String(active.id))?.title ?? "task"}.`,
            onDragOver: ({ over }) => (over ? `Over ${STATUS_LABEL[(findColumn(String(over.id)) ?? "TODO") as Status]}.` : "Not over a column."),
            onDragEnd: ({ over }) => (over ? `Dropped in ${STATUS_LABEL[(findColumn(String(over.id)) ?? "TODO") as Status]}.` : "Dropped back where it was."),
            onDragCancel: () => "Move cancelled.",
          },
        }}
      >
        <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:px-8">
          <div className="flex gap-4">
            {STATUSES.map((s) => (
              <Column key={s} status={s} ids={cols[s]} tasks={byId} slug={slug} canEdit={canEdit} />
            ))}
          </div>
        </div>
        <DragOverlay>{activeTask ? <Card task={activeTask} slug={slug} overlay /> : null}</DragOverlay>
      </DndContext>
      {openTask && <TaskDialog key={openTask.id} slug={slug} task={openTask} canEdit={canEdit} members={members} documents={documents} onClose={() => router.push(pathname, { scroll: false })} />}
    </>
  );
}
