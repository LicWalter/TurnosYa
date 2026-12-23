import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function EnlaceAccion({
  href,
  secundario = false,
  children,
}: {
  href: string;
  secundario?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex min-h-12 items-center justify-center rounded-lg px-5 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087c60]",
        secundario
          ? "border border-[#113e37] hover:bg-[#e6f2ec]"
          : "bg-[#087c60] text-white hover:bg-[#066a52]",
      )}
    >
      {children}
    </Link>
  );
}
