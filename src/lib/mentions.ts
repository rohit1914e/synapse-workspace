export type Mentionable = { id: string; name: string };

/**
 * The people a comment mentions: candidates picked in the composer whose
 * "@Name" is still in the text, limited to members of the workspace. Removing
 * the "@Name" from the text drops the mention, and nobody outside the
 * workspace can be notified however the request is crafted.
 */
export function resolveMentions(body: string, picked: string[], members: Mentionable[], authorId: string): Mentionable[] {
  const byId = new Map(members.map((m) => [m.id, m]));
  const out = new Map<string, Mentionable>();
  for (const id of picked) {
    const m = byId.get(id);
    if (!m || m.id === authorId) continue;
    if (body.includes(`@${m.name}`)) out.set(m.id, m);
  }
  return [...out.values()];
}

/** Splits a comment body into text and mention parts, for rendering highlights. */
export function splitMentions(body: string, names: string[]): { text: string; mention: boolean }[] {
  const sorted = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (sorted.length === 0) return [{ text: body, mention: false }];
  const escaped = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`@(?:${escaped.join("|")})`, "g");
  const parts: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const m of body.matchAll(re)) {
    if (m.index > last) parts.push({ text: body.slice(last, m.index), mention: false });
    parts.push({ text: m[0], mention: true });
    last = m.index + m[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last), mention: false });
  return parts;
}
