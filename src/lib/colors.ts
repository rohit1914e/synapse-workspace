/** Marker colours for people: every cursor, presence tag and avatar uses one. */
export const PERSON_COLORS = ["#ff9cbb", "#ffc46b", "#7fe0b2", "#8ec9ff", "#c4a8ff", "#ff9f73", "#7ad8e0", "#e3e07a"] as const;

export function colorFor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PERSON_COLORS[h % PERSON_COLORS.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
