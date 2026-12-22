import { Suspense } from "react";
import { CargandoSeccion } from "@/components/layout/EstadosCarga";
import { AgendaPanel } from "@/features/agenda/components/AgendaPanel";
import { consultarAgenda } from "@/features/agenda/queries";
import { esquemaConsultaAgenda } from "@/features/agenda/schemas";
import { Novedades } from "@/features/notificaciones/components/Novedades";
import { listarNovedades } from "@/features/notificaciones/queries";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import { fechaLocalBogota } from "@/lib/fechas";

interface AgendaPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function ContenidoAgenda({ searchParams }: AgendaPageProps) {
  const { usuario, contexto } = await requerirContextoNegocio();
  const parametros = await searchParams;
  const fechaParam =
    typeof parametros.fecha === "string" ? parametros.fecha : undefined;
  const vistaParam =
    typeof parametros.vista === "string" ? parametros.vista : undefined;
  const validado = esquemaConsultaAgenda.safeParse({
    fecha: fechaParam,
    vista: vistaParam,
  });
  const fecha = validado.success
    ? validado.data.fecha
    : fechaLocalBogota(new Date());
  const vista = validado.success ? validado.data.vista : "dia";

  const [agendaInicial, novedades] = await Promise.all([
    consultarAgenda(usuario.id, contexto, fecha, vista),
    listarNovedades(usuario.id, contexto),
  ]);

  return (
    <>
      <Novedades novedades={novedades} />
      <AgendaPanel
        agendaInicial={agendaInicial}
        contextoAgenda={{
          negocioId: contexto.negocioId,
          rol: contexto.rol,
          nombreNegocio: contexto.nombreNegocio,
          slug: contexto.slug,
        }}
        nombreUsuario={usuario.nombre}
      />
    </>
  );
}

export default function AgendaPage({ searchParams }: AgendaPageProps) {
  return (
    <Suspense fallback={<CargandoSeccion />}>
      <ContenidoAgenda searchParams={searchParams} />
    </Suspense>
  );
}
