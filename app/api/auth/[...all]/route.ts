import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/src/core/auth/auth";
import { connectDb } from "@/src/core/db/client";
import { authIndexesReady } from "@/src/core/db/indexes";
import { verifyEmailTransport } from "@/src/integrations/email/smtp";

const handler = toNextJsHandler(auth);

export async function GET(request: Request): Promise<Response> {
  await connectDb();
  return handler.GET(request);
}

export async function POST(request: Request): Promise<Response> {
  await connectDb();
  const path = new URL(request.url).pathname;
  if (path.endsWith("/sign-up/email") || path.endsWith("/request-password-reset") || path.endsWith("/forget-password")) {
    if (!(await verifyEmailTransport())) {
      return Response.json({ code: "EMAIL_NOT_CONFIGURED", message: "Email delivery is not configured" }, { status: 503 });
    }
    if (path.endsWith("/sign-up/email") && !(await authIndexesReady())) {
      return Response.json({ code: "DATABASE_NOT_READY", message: "Database indexes are not ready" }, { status: 503 });
    }
  }
  return handler.POST(request);
}
