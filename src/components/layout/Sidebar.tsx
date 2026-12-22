"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { FormularioCerrarSesion } from "@/features/auth/components/FormularioCerrarSesion";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { esRutaActiva, NAVEGACION_TOTAL } from "@/components/layout/navegacion";

interface SidebarProps {
  nombreNegocio: string;
  rol: "owner" | "staff";
}

export function Sidebar({ nombreNegocio, rol }: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-border bg-background lg:flex">
      <div className="border-b border-border px-4 py-5">
        <Link
          href="/agenda"
          className="inline-flex min-h-11 items-center rounded-lg text-xl font-bold tracking-[-0.04em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Turno<span className="text-[#087c60]">Ya</span>
        </Link>
        <p className="mt-1 truncate text-sm font-medium" title={nombreNegocio}>
          {nombreNegocio}
        </p>
        <p className="text-xs text-muted-foreground">
          {rol === "owner" ? "Dueño del negocio" : "Profesional"}
        </p>
      </div>

      <nav
        aria-label="Secciones del panel"
        className="flex-1 overflow-y-auto p-3"
      >
        <ul className="grid gap-1">
          {NAVEGACION_TOTAL.map((item) => {
            const activo = esRutaActiva(pathname, item.href);
            const Icono = item.icono;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={activo ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    activo
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icono className="size-5 shrink-0" aria-hidden="true" />
                  {item.etiqueta}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-border p-3">
        <FormularioCerrarSesion>
          <Button
            type="submit"
            variant="outline"
            className="min-h-11 w-full justify-start gap-2"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Cerrar sesión
          </Button>
        </FormularioCerrarSesion>
      </div>
    </aside>
  );
}
