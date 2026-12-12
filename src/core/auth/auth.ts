import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import { getDb, getMongoClient } from "@/src/core/db/client";
import { sendEmail } from "@/src/integrations/email/smtp";
import { activateAccountPurge, enqueueAccountPurge } from "@/src/core/account/purge";

function authSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith("replace-")) {
    throw new Error("BETTER_AUTH_SECRET must be a high-entropy secret of at least 32 characters");
  }
  return secret;
}

function authBaseUrl(): string {
  const url = process.env.BETTER_AUTH_URL;
  if (url) return url;
  if (process.env.NODE_ENV === "production") throw new Error("BETTER_AUTH_URL is required in production");
  return "http://localhost:3000";
}

export const auth = betterAuth({
  database: mongodbAdapter(getDb(), { client: getMongoClient() }),
  baseURL: authBaseUrl(),
  secret: authSecret(),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    autoSignIn: false,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail(user.email, "LifeOS password reset", `Reset your password: ${url}`);
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail(user.email, "LifeOS email verification", `Verify your email: ${url}`);
    },
  },
  user: { deleteUser: { enabled: true,
    beforeDelete: async (user) => { await enqueueAccountPurge(user.id); },
    afterDelete: async (user) => { await activateAccountPurge(user.id); },
  } },
  rateLimit: { enabled: true, storage: "database", window: 60, max: 100 },
  advanced: { ipAddress: {
    ipAddressHeaders: process.env.AUTH_CLIENT_IP_HEADER ? [process.env.AUTH_CLIENT_IP_HEADER] : [],
    trustedProxies: process.env.AUTH_TRUSTED_PROXIES?.split(",").map((item) => item.trim()).filter(Boolean),
  } },
});
