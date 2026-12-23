import { LogOut } from "lucide-react";
import { FormularioCerrarSesion } from "@/features/auth/components/FormularioCerrarSesion";
import { Button } from "@/components/ui/button";

interface HeaderProps {
  nombreNegocio: string;
  slug: string;
  rol: "owner" | "staff";
}

export function Header({ nombreNegocio, slug, rol }: HeaderProps) {
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="mx-auto flex min-h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="min-w-0">
          <p
            className="truncate text-sm font-semibold sm:text-base"
            title={nombreNegocio}
          >
            {nombreNegocio}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            <span>/{slug}</span>
            <span aria-hidden="true"> · </span>
            <span>{rol === "owner" ? "Dueño" : "Profesional"}</span>
          </p>
        </div>

        <FormularioCerrarSesion className="shrink-0">
          <Button
            type="submit"
            variant="outline"
            className="min-h-11 gap-1.5 px-3"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Cerrar sesión
          </Button>
        </FormularioCerrarSesion>
      </div>
    </header>
  );
}
