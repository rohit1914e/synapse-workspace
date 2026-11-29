"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="grid min-h-[60dvh] place-items-center px-6">
      <div className="max-w-md text-center">
        <h1 className="text-3xl font-semibold">This page couldn&apos;t load</h1>
        <p className="mt-3 text-muted-foreground">
          Something failed on the server. Nothing you entered was lost. Try again, and if it keeps happening, check the server log
          {error.digest ? ` for error ${error.digest}` : ""}.
        </p>
        <Button onClick={reset} className="mt-6">
          Try again
        </Button>
      </div>
    </div>
  );
}
