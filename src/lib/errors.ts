/** A user-facing failure with a message that is safe to show. */
export class ActionError extends Error {
  constructor(
    message: string,
    public code: "not_found" | "conflict" | "forbidden" | "invalid" | "unavailable" = "invalid",
  ) {
    super(message);
    this.name = "ActionError";
  }
}

export type Actor = { userId: string; userName: string; workspaceId: string };
