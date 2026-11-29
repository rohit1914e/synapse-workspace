import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, safeNext } from "@/lib/auth";
import { RegisterForm } from "../auth-forms";

export const metadata: Metadata = { title: "Create an account" };

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const { next } = await searchParams;
  const target = safeNext(next);
  if (await getCurrentUser()) redirect(target);
  return (
    <div className="w-full max-w-sm">
      <h1 className="text-3xl font-bold">Create an account</h1>
      <p className="mt-2 text-muted-foreground">You&apos;ll get a marker colour: it&apos;s how teammates see your cursor.</p>
      <RegisterForm next={target} />
      <p className="mt-8 text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href={`/login?next=${encodeURIComponent(target)}`} className="text-pink underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
