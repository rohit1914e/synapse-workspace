import Link from "next/link";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="blueprint grid min-h-dvh place-items-center px-6">
      <div className="max-w-md text-center">
        <Brand className="justify-center" />
        <h1 className="mt-10 text-4xl font-bold">Nothing on this sheet</h1>
        <p className="mt-3 text-muted-foreground">The page doesn&apos;t exist, or it belongs to a workspace you&apos;re not a member of.</p>
        <Button asChild className="mt-8">
          <Link href="/w">Go to your workspace</Link>
        </Button>
      </div>
    </div>
  );
}
