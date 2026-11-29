import { Brand } from "@/components/brand";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,32rem)]">
      <aside className="blueprint relative hidden flex-col justify-between overflow-hidden border-r border-border p-10 lg:flex">
        <Brand />
        <figure className="max-w-md">
          <blockquote className="font-serif text-2xl leading-snug">
            Two people typed into the same sentence at the same moment. Both words are still there.
          </blockquote>
          <figcaption className="mt-4 text-sm text-muted-foreground">
            Every document and whiteboard is a Yjs CRDT, so simultaneous edits merge instead of overwriting each other.
          </figcaption>
        </figure>
      </aside>
      <main className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mb-10 lg:hidden">
          <Brand />
        </div>
        {children}
      </main>
    </div>
  );
}
