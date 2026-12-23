import { Suspense } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { obtenerUsuarioActual } from "@/features/auth/queries";
import { listarInvitacionesPendientes } from "@/features/equipo/queries";
import { AceptarInvitacionPanel } from "@/features/equipo/components/AceptarInvitacionPanel";
import { AceptarInvitacionSinSesion } from "@/features/equipo/components/AceptarInvitacionSinSesion";

function CargandoInvitacion() {
  return (
    <Card className="w-full" aria-busy="true">
      <CardHeader>
        <div className="h-6 w-44 rounded bg-muted" />
        <div className="h-4 w-60 rounded bg-muted" />
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground" role="status">
          Cargando invitaciones pendientes.
        </p>
      </CardContent>
    </Card>
  );
}

async function ContenidoAceptarInvitacion() {
  const usuario = await obtenerUsuarioActual();
  if (!usuario) {
    return <AceptarInvitacionSinSesion />;
  }

  const invitaciones = await listarInvitacionesPendientes();
  return (
    <AceptarInvitacionPanel
      invitaciones={invitaciones}
      correo={usuario.email}
    />
  );
}

export default function AceptarInvitacionPage() {
  return (
    <Suspense fallback={<CargandoInvitacion />}>
      <ContenidoAceptarInvitacion />
    </Suspense>
  );
}
