"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AceptarInvitacionFormulario } from "./AceptarInvitacionFormulario";
import type { InvitacionPendiente } from "@/features/equipo/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

interface AceptarInvitacionPanelProps {
  invitaciones: InvitacionPendiente[];
  correo: string;
}

const formatoFecha = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Bogota",
});

function formatearFecha(fecha: Date): string {
  return formatoFecha.format(fecha instanceof Date ? fecha : new Date(fecha));
}

export function AceptarInvitacionPanel({
  invitaciones,
  correo,
}: AceptarInvitacionPanelProps) {
  const router = useRouter();
  const [seleccionada, setSeleccionada] = useState<InvitacionPendiente | null>(
    null,
  );

  function manejarAceptada() {
    setSeleccionada(null);
    router.replace("/agenda");
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">Acepta tu invitación</h1>
          </CardTitle>
          <CardDescription>
            La cuenta{" "}
            <span className="break-all font-medium text-foreground">
              {correo}
            </span>{" "}
            tiene invitaciones pendientes para unirse a un equipo.
          </CardDescription>
        </CardHeader>
      </Card>

      {invitaciones.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-base font-semibold">
                No tienes invitaciones pendientes
              </h2>
            </CardTitle>
            <CardDescription>
              Cuando el dueño de un negocio te invite con este correo, la
              invitación aparecerá aquí. Si ya perteneces a un negocio, entra a
              tu panel.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              href="/agenda"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "min-h-11 w-full",
              )}
            >
              Ir a mi panel
            </Link>
          </CardContent>
        </Card>
      ) : (
        <ul className="grid gap-3" aria-label="Invitaciones pendientes">
          {invitaciones.map((invitacion) => (
            <li key={invitacion.memberId} data-testid="invitacion-pendiente">
              <Card>
                <CardHeader className="gap-1">
                  <CardTitle>
                    <h2 className="text-base font-semibold break-words">
                      {invitacion.negocioNombre}
                    </h2>
                  </CardTitle>
                  <CardDescription>
                    Te invitaron como{" "}
                    {invitacion.rol === "owner" ? "dueño" : "profesional"} ·{" "}
                    {formatearFecha(invitacion.creadoEn)}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    type="button"
                    className="min-h-11 w-full"
                    onClick={() => setSeleccionada(invitacion)}
                  >
                    Aceptar invitación
                  </Button>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {invitaciones.length > 0 ? (
        <Alert>
          <AlertTitle>Antes de aceptar</AlertTitle>
          <AlertDescription>
            Por ahora cada cuenta puede pertenecer a un solo negocio activo. Al
            aceptar, podrás entrar al panel como profesional del negocio que te
            invitó.
          </AlertDescription>
        </Alert>
      ) : null}

      <Sheet
        open={seleccionada !== null}
        onOpenChange={(abierto) => {
          if (!abierto) {
            setSeleccionada(null);
          }
        }}
      >
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>Aceptar invitación</SheetTitle>
            <SheetDescription>
              {seleccionada
                ? `Crea tu contraseña para unirte a ${seleccionada.negocioNombre} como profesional.`
                : "Crea tu contraseña para aceptar la invitación."}
            </SheetDescription>
          </SheetHeader>
          {seleccionada ? (
            <AceptarInvitacionFormulario
              key={seleccionada.memberId}
              invitacion={seleccionada}
              correo={correo}
              onAceptada={manejarAceptada}
              onCancelar={() => setSeleccionada(null)}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
