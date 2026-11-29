import Link from "next/link";
import { cn } from "@/lib/utils";

/** Two marker strokes meeting at a node: two people, one shared thing. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)}>
      <path d="M4 25 C 10 24, 12 17, 16 16" fill="none" stroke="#8ec9ff" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M28 7 C 22 8, 20 15, 16 16" fill="none" stroke="#ff9cbb" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="16" cy="16" r="3.6" fill="#e6edf7" />
    </svg>
  );
}

export function Brand({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 rounded-md", className)}>
      <BrandMark />
      <span className="text-lg font-bold tracking-tight [font-variation-settings:'wdth'_88]">Synapse</span>
    </Link>
  );
}
