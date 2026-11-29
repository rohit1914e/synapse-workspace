"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Activity, Bell, ChevronsUpDown, Files, House, KanbanSquare, LogOut, Menu, Plus, Settings, Users } from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PersonDot } from "@/components/app/people";
import { logoutAction } from "@/app/(auth)/actions";
import { ROLE_LABEL } from "@/lib/permissions";
import type { Role } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";

const HereNow = dynamic(() => import("@/components/app/channel").then((m) => m.HereNow), { ssr: false });
const ChannelSync = dynamic(() => import("@/components/app/channel").then((m) => m.ChannelSync), { ssr: false });

type Props = {
  workspace: { id: string; slug: string; name: string };
  workspaces: { slug: string; name: string }[];
  user: { id: string; name: string; email: string; color: string };
  role: Role;
  unread: number;
  children: React.ReactNode;
};

function navItems(role: Role) {
  return [
    { href: "", label: "Home", icon: House },
    { href: "/pages", label: "Documents and boards", icon: Files },
    { href: "/tasks", label: "Tasks", icon: KanbanSquare },
    { href: "/activity", label: "Activity", icon: Activity },
    { href: "/notifications", label: "Notifications", icon: Bell, badge: true },
    { href: "/members", label: "Members", icon: Users },
    ...(role === "OWNER" ? [{ href: "/settings", label: "Settings", icon: Settings }] : []),
  ];
}

function Nav({ slug, role, unread, onNavigate }: { slug: string; role: Role; unread: number; onNavigate?: () => void }) {
  const pathname = usePathname();
  const base = `/w/${slug}`;
  return (
    <nav aria-label="Workspace">
      <ul className="grid gap-0.5">
        {navItems(role).map((item) => {
          const href = base + item.href;
          const active = item.href === "" ? pathname === base : pathname.startsWith(href) || (item.href === "/pages" && pathname.startsWith(`${base}/d/`));
          return (
            <li key={item.label}>
              <Link
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-1.5 text-sm transition-colors",
                  active ? "bg-raised text-foreground" : "text-muted-foreground hover:bg-raised/60 hover:text-foreground",
                )}
              >
                <item.icon className={cn("size-4", active && "text-pink")} aria-hidden="true" />
                <span className="flex-1">{item.label}</span>
                {"badge" in item && unread > 0 && (
                  <span className="tabular rounded-full bg-pink px-1.5 text-xs font-semibold text-primary-foreground" aria-label={`${unread} unread`}>
                    {unread}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function WorkspaceSwitcher({ workspace, workspaces }: Pick<Props, "workspace" | "workspaces">) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-left text-sm hover:bg-raised">
          <span className="truncate font-medium">{workspace.name}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Switch workspace</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>Your workspaces</DropdownMenuLabel>
        {workspaces.map((w) => (
          <DropdownMenuItem key={w.slug} asChild>
            <Link href={`/w/${w.slug}`}>{w.name}</Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/onboarding">
            <Plus aria-hidden="true" /> New workspace
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user, role }: Pick<Props, "user" | "role">) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-raised" aria-label={`Account: ${user.name}`}>
          <PersonDot name={user.name} color={user.color} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{user.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{ROLE_LABEL[role]}</span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel className="truncate font-normal text-muted-foreground">{user.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <form action={logoutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut aria-hidden="true" /> Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarBody(props: Omit<Props, "children"> & { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col gap-6 p-3">
      <div className="px-2 pt-1">
        <Brand href={`/w/${props.workspace.slug}`} />
      </div>
      <WorkspaceSwitcher workspace={props.workspace} workspaces={props.workspaces} />
      <Nav slug={props.workspace.slug} role={props.role} unread={props.unread} onNavigate={props.onNavigate} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <HereNow workspaceId={props.workspace.id} me={{ id: props.user.id }} />
      </div>
      <UserMenu user={props.user} role={props.role} />
    </div>
  );
}

export function Shell(props: Props) {
  const [open, setOpen] = useState(false);
  const { children, ...rest } = props;
  return (
    <div className="flex min-h-dvh">
      <ChannelSync workspaceId={props.workspace.id} />
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-border bg-card/40 lg:block">
        <SidebarBody {...rest} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-2 backdrop-blur lg:hidden">
          <Brand href={`/w/${props.workspace.slug}`} />
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open menu">
                <Menu aria-hidden="true" />
                {props.unread > 0 && <span className="absolute top-1 right-1 size-2 rounded-full bg-pink" aria-hidden="true" />}
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-0">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SidebarBody {...rest} onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
        </header>
        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
