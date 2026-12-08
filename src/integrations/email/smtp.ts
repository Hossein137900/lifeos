import nodemailer from "nodemailer";

function configuration() {
  const configured = Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
  if (!configured && process.env.NODE_ENV === "production") {
    throw new Error("Email delivery is not configured");
  }
  return {
    host: process.env.SMTP_HOST || "127.0.0.1",
    port: Number(process.env.SMTP_PORT || 1025),
    from: process.env.SMTP_FROM || "LifeOS <no-reply@lifeos.local>",
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  };
}

function transport() {
  const config = configuration();
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: process.env.SMTP_REQUIRE_TLS === "true",
    auth: config.user && config.pass ? { user: config.user, pass: config.pass } : undefined,
    connectionTimeout: 3000,
  });
}

export async function verifyEmailTransport(): Promise<boolean> {
  try {
    await transport().verify();
    return true;
  } catch {
    return false;
  }
}

export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const config = configuration();
  await transport().sendMail({ from: config.from, to, subject, text });
}
