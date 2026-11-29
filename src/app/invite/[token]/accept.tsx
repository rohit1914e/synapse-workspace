"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { acceptInviteAction } from "./actions";

export function AcceptInvite({ token }: { token: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-6">
      {error && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button disabled={pending} onClick={() => start(async () => setError((await acceptInviteAction(token))?.message ?? null))}>
        {pending ? "Joining" : "Accept and join"}
      </Button>
    </div>
  );
}
