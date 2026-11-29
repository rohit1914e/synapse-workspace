import Link from "next/link";
import { describeActivity } from "@/lib/activity";
import { timeAgo } from "@/lib/format";
import { colorFor } from "@/lib/colors";
import { PersonDot } from "@/components/app/people";

export type ActivityRow = {
  id: bigint;
  actorId: string | null;
  actorName: string;
  verb: string;
  targetType: string;
  targetId: string;
  data: unknown;
  createdAt: Date;
};

/** Where an event links to, if its target still exists. */
function hrefFor(slug: string, row: ActivityRow, live: Set<string>): string | null {
  if (row.targetType === "document" && live.has(row.targetId)) return `/w/${slug}/d/${row.targetId}`;
  if (row.targetType === "task") return `/w/${slug}/tasks?task=${row.targetId}`;
  if (row.targetType === "member" || row.targetType === "invitation") return `/w/${slug}/members`;
  return null;
}

export function ActivityList({ slug, rows, liveDocs, colors }: { slug: string; rows: ActivityRow[]; liveDocs: Set<string>; colors: Map<string, string> }) {
  const now = new Date();
  return (
    <ol className="grid gap-0.5" data-testid="activity-feed">
      {rows.map((row) => {
        const href = hrefFor(slug, row, liveDocs);
        const text = describeActivity(row);
        return (
          <li key={row.id.toString()} className="flex items-start gap-3 rounded-md px-2 py-2 hover:bg-raised/40">
            <PersonDot name={row.actorName} color={(row.actorId && colors.get(row.actorId)) || colorFor(row.actorName)} size="sm" className="mt-0.5" />
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{row.actorName}</span>{" "}
              {href ? (
                <Link href={href} className="text-muted-foreground hover:text-foreground hover:underline">
                  {text}
                </Link>
              ) : (
                <span className="text-muted-foreground">{text}</span>
              )}
            </p>
            <time dateTime={row.createdAt.toISOString()} className="shrink-0 text-xs text-muted-foreground">
              {timeAgo(row.createdAt, now)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
