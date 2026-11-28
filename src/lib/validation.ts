import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: emailSchema,
  password: z.string().min(10, "Use at least 10 characters").max(128),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(128),
});

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Use at least 3 characters")
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens");

export const workspaceSchema = z.object({
  name: z.string().trim().min(2, "Enter a workspace name").max(60),
  slug: slugSchema,
});

export const idSchema = z.string().regex(/^[a-z0-9]{20,40}$/, "Invalid id");

export const titleSchema = z.string().trim().min(1, "Enter a title").max(120);

export const documentSchema = z.object({ title: titleSchema, kind: z.enum(["DOC", "BOARD"]) });

export const versionNameSchema = z.string().trim().min(1, "Name this version").max(80);

export const commentSchema = z.object({
  documentId: idSchema,
  body: z.string().trim().min(1, "Write a comment").max(4000),
  quote: z.string().trim().max(500).optional().transform((v) => v || undefined),
  parentId: idSchema.optional(),
  mentions: z.array(idSchema).max(20).default([]),
});

export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"] as const;

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "Use a valid date");

export const taskCreateSchema = z.object({
  title: titleSchema,
  status: z.enum(TASK_STATUSES).default("TODO"),
});

export const taskUpdateSchema = z.object({
  taskId: idSchema,
  version: z.number().int().positive(),
  title: titleSchema,
  description: z.string().max(10_000).default(""),
  assigneeId: idSchema.nullable(),
  dueDate: dateString.nullable(),
  status: z.enum(TASK_STATUSES),
  documentIds: z.array(idSchema).max(10).default([]),
});

export const taskMoveSchema = z.object({
  taskId: idSchema,
  status: z.enum(TASK_STATUSES),
  /** The task that should end up directly above it, or null for the top. */
  afterId: idSchema.nullable(),
});

export const inviteSchema = z.object({
  role: z.enum(["EDITOR", "VIEWER"]),
  email: z.union([z.literal(""), emailSchema]).optional().transform((v) => v || undefined),
});

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    out[key] ??= issue.message;
  }
  return out;
}
