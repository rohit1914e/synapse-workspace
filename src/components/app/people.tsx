import { initials } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** A person's marker-coloured initials. */
export function PersonDot({ name, color, size = "md", className, title }: { name: string; color: string; size?: "sm" | "md"; className?: string; title?: string }) {
  return (
    <span
      title={title ?? name}
      className={cn(
        "marker-tag inline-grid shrink-0 place-items-center",
        size === "sm" ? "size-6 text-[0.65rem]" : "size-8 text-xs",
        className,
      )}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

/** Overlapping stack of the people currently on a page, with their names for screen readers. */
export function PeopleStack({ people, max = 4, label }: { people: { id: string; name: string; color: string }[]; max?: number; label: string }) {
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  return (
    <div className="flex items-center" role="group" aria-label={`${label}: ${people.map((p) => p.name).join(", ")}`}>
      {shown.map((p, i) => (
        <PersonDot key={p.id} name={p.name} color={p.color} className={cn("ring-2 ring-background", i > 0 && "-ml-2")} />
      ))}
      {people.length > max && <span className="ml-1.5 text-xs text-muted-foreground">+{people.length - max}</span>}
    </div>
  );
}
