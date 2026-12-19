import { Suspense } from "react";
import { CalendarDays, Clock3, Link2, Sparkles } from "lucide-react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requerirContextoNegocio } from "@/features/negocio/queries";

async function ContenidoAgenda() {
  const { usuario, contexto } = await requerirContextoNegocio();

  return (
    <div className="grid gap-5">
      <div>
        <p className="text-sm text-muted-foreground">Hola, {usuario.nombre}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Agenda</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Este es el panel de tu negocio. La agenda diaria se habilitará cuando
          estén configurados los servicios y horarios.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarDays
                className="size-5 text-[#087c60]"
                aria-hidden="true"
              />
              <h2>Tu negocio</h2>
            </CardTitle>
            <CardDescription>
              Datos visibles en tu cuenta y en el enlace público.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Nombre</p>
              <p className="font-medium" data-testid="nombre-negocio">
                {contexto.nombreNegocio}
              </p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Link2 className="size-3.5" aria-hidden="true" />
                Enlace público
              </p>
              <p className="font-medium" data-testid="slug-negocio">
                /{contexto.slug}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Tu rol</p>
              <p className="font-medium">
                {contexto.rol === "owner" ? "Dueño del negocio" : "Profesional"}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-[#087c60]" aria-hidden="true" />
              <h2>Primeros pasos</h2>
            </CardTitle>
            <CardDescription>
              Tu cuenta y tu negocio ya están creados y protegidos.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm text-muted-foreground">
            <p className="flex items-start gap-2">
              <Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              En las siguientes fases podrás configurar servicios, equipo y
              horarios para empezar a recibir reservas.
            </p>
            <p>
              Mientras tanto, usa la navegación para conocer las secciones del
              panel.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function AgendaPage() {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoAgenda />
    </Suspense>
  );
}
