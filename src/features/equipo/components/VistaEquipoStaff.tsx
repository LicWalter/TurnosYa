import Link from "next/link";
import { Clock3 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { PerfilEquipoStaff } from "@/features/equipo/types";
import { cn } from "@/lib/utils";

interface VistaEquipoStaffProps {
  perfil: PerfilEquipoStaff;
}

/** Vista de solo lectura del equipo para el profesional (`staff`). */
export function VistaEquipoStaff({ perfil }: VistaEquipoStaffProps) {
  const { miembro, serviciosAsignados } = perfil;

  return (
    <div className="grid gap-5" data-testid="equipo-staff">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">Equipo</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Consulta tu membresía y los servicios que tienes asignados.
        </p>
      </div>

      <Alert>
        <AlertTitle>Vista de solo lectura</AlertTitle>
        <AlertDescription>
          Solo el dueño del negocio puede invitar, editar o desactivar miembros
          del equipo y asignar servicios.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle>
                <h2 className="text-base font-semibold break-words">
                  {miembro.nombre}
                </h2>
              </CardTitle>
              <CardDescription className="mt-1 break-all">
                {miembro.correo ?? "Sin correo registrado"}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                Profesional
              </span>
              <span className="inline-flex shrink-0 items-center rounded-full bg-[#087c60]/10 px-2.5 py-1 text-xs font-medium text-[#075c47] dark:text-[#8fe0c8]">
                Activo
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <div className="flex flex-wrap gap-x-2">
            <span className="text-muted-foreground">Atiende citas:</span>
            <span>{miembro.esAtendible ? "Sí" : "No"}</span>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <span className="text-muted-foreground">Servicios asignados:</span>
            <span className="min-w-0 break-words">
              {serviciosAsignados.length > 0
                ? serviciosAsignados
                    .map((servicio) =>
                      servicio.activo
                        ? servicio.nombre
                        : `${servicio.nombre} (Inactivo)`,
                    )
                    .join(", ")
                : "Aún no tienes servicios asignados."}
            </span>
          </div>
          <div className="flex justify-end pt-1">
            <Link
              href={`/equipo/${miembro.id}/horarios`}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "min-h-11 gap-1.5",
              )}
            >
              <Clock3 className="size-4" aria-hidden="true" />
              Horarios y bloqueos
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
