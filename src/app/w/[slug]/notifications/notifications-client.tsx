"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { markNotificationsReadAction } from "../actions";

export function MarkAllRead({ slug, disabled }: { slug: string; disabled: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="outline"
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          const res = await markNotificationsReadAction(slug, "all");
          if (!res.ok) toast.error(res.message);
          router.refresh();
        })
      }
    >
      Mark all as read
    </Button>
  );
}

/** Opens what the notification is about and marks it read. */
export function NotificationLink({ slug, id, unread, href, className, children }: { slug: string; id: string; unread: boolean; href: string; className?: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        void (unread ? markNotificationsReadAction(slug, [id]) : Promise.resolve()).finally(() => router.push(href));
      }}
    >
      {children}
    </a>
  );
}
