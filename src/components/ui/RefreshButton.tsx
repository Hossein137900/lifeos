"use client";

import { RefreshCcw } from "lucide-react";
import { useRouter } from "next/navigation";

export function RefreshButton({ label }: { label: string }) {
  const router = useRouter();
  return <button type="button" className="text-link" onClick={() => router.refresh()}><RefreshCcw size={15}/>{label}</button>;
}
