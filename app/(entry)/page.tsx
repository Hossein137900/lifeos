import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const instant = false;

export default async function Index() {
  const locale = (await cookies()).get("lifeos_locale")?.value === "en" ? "en" : "fa";
  redirect(`/${locale}`);
}
