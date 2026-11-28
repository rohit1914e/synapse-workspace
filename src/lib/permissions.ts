import type { Role } from "@/generated/prisma/enums";

/**
 * Who may do what. Checked in every server action and, for document content,
 * by the sync server itself; the UI only hides what a role can't use.
 */
const MATRIX = {
  "workspace.manage": ["OWNER"],
  "members.manage": ["OWNER"],
  "content.edit": ["OWNER", "EDITOR"],
  "comments.write": ["OWNER", "EDITOR", "VIEWER"],
  "tasks.edit": ["OWNER", "EDITOR"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof MATRIX;

export function can(role: Role, permission: Permission): boolean {
  return (MATRIX[permission] as readonly Role[]).includes(role);
}

export const ROLES: Role[] = ["OWNER", "EDITOR", "VIEWER"];

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Owner",
  EDITOR: "Editor",
  VIEWER: "Viewer",
};

export const ROLE_DESCRIPTION: Record<Role, string> = {
  OWNER: "Everything, including members, invitations and workspace settings.",
  EDITOR: "Edit documents, whiteboards and tasks, and save or restore versions.",
  VIEWER: "Read documents and boards, follow live edits and comment. Can't change content.",
};
