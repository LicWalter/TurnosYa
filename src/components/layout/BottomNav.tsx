"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis, LogOut } from "lucide-react";
import { FormularioCerrarSesion } from "@/features/auth/components/FormularioCerrarSesion";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  esRutaActiva,
  NAVEGACION_PRINCIPAL,
  NAVEGACION_SECUNDARIA,
} from "@/components/layout/navegacion";

export function BottomNav() {
  const pathname = usePathname();
  const [masAbierto, setMasAbierto] = useState(false);
  const masActivo = NAVEGACION_SECUNDARIA.some((item) =>
    esRutaActiva(pathname, item.href),
  );

  return (
    <>
      <nav
        aria-label="Navegación del panel"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-backdrop-filter:bg-background/85 lg:hidden"
      >
        <ul className="grid grid-cols-4">
          {NAVEGACION_PRINCIPAL.map((item) => {
            const activo = esRutaActiva(pathname, item.href);
            const Icono = item.icono;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={activo ? "page" : undefined}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring",
                    activo
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icono
                    className={cn("size-5", activo && "text-[#087c60]")}
                    aria-hidden="true"
                  />
                  {item.etiqueta}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setMasAbierto(true)}
              aria-haspopup="dialog"
              aria-expanded={masAbierto}
              className={cn(
                "flex min-h-14 w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring",
                masActivo
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Ellipsis
                className={cn("size-5", masActivo && "text-[#087c60]")}
                aria-hidden="true"
              />
              Más
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={masAbierto} onOpenChange={setMasAbierto}>
        <SheetContent
          side="bottom"
          className="rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>Más opciones</SheetTitle>
            <SheetDescription>
              Gestiona tu equipo, revisa reportes o ajusta tu cuenta.
            </SheetDescription>
          </SheetHeader>

          <nav aria-label="Más secciones" className="grid gap-1 px-4">
            {NAVEGACION_SECUNDARIA.map((item) => {
              const activo = esRutaActiva(pathname, item.href);
              const Icono = item.icono;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMasAbierto(false)}
                  aria-current={activo ? "page" : undefined}
                  className={cn(
                    "flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    activo
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icono className="size-5 shrink-0" aria-hidden="true" />
                  {item.etiqueta}
                </Link>
              );
            })}
          </nav>

          <div className="px-4 pt-2">
            <FormularioCerrarSesion>
              <Button
                type="submit"
                variant="outline"
                className="min-h-11 w-full justify-center gap-2"
              >
                <LogOut className="size-4" aria-hidden="true" />
                Cerrar sesión
              </Button>
            </FormularioCerrarSesion>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
