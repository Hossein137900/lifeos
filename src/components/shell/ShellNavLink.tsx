"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";

type Props = { href: string; className: string; children: ReactNode; activeOn?: string[] };

function CurrentLink({ href, className, children, activeOn }: Props) {
  const pathname = usePathname();
  const home = /^\/(fa|en)$/.test(href);
  const current = pathname === href || (!home && pathname.startsWith(`${href}/`)) ||
    activeOn?.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  return <Link href={href} className={className} aria-current={current ? "page" : undefined}>{children}</Link>;
}

export function ShellNavLink(props: Props) {
  return <Suspense fallback={<Link href={props.href} className={props.className}>{props.children}</Link>}>
    <CurrentLink {...props} />
  </Suspense>;
}
