import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connectDb } from "@/src/core/db/client";
import { auth } from "./auth";

export async function currentUser() {
  await connectDb();
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

export async function requireUser(locale: "fa" | "en") {
  const user = await currentUser();
  if (!user) redirect(`/${locale}/login`);
  return user;
}

export async function requestOwner(request: Request): Promise<string | null> {
  await connectDb();
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user.id ?? null;
}
