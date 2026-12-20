import { sql } from "drizzle-orm";
import { normalizarSlug, esSlugReservado } from "@/config/slugs";
import { conAnonimo } from "@/lib/db/tenant";
import { horaLocalDesdeBd } from "@/lib/fechas";
import {
  calcularDisponibilidad,
  type ProfesionalDisponibilidad,
} from "./disponibilidad";
import type { ConsultaDisponibilidad } from "./schemas";
import type {
  DatosDisponibilidadPublica,
  DatosNegocioPublico,
  RespuestaDisponibilidadPublica,
} from "./types";

/**
 * Acceso público de solo lectura. Usa `conAnonimo` y exclusivamente las RPC
 * `SECURITY DEFINER` de la migración 0012; las tablas no son accesibles para
 * `anon`. El slug se valida antes de consultar y nunca se acepta un
 * `business_id` del cliente.
 */

export function esSlugPublicoValido(slug: string): boolean {
  return (
    slug.length >= 3 &&
    slug.length <= 48 &&
    slug === normalizarSlug(slug) &&
    !esSlugReservado(slug)
  );
}

export async function obtenerNegocioPublico(
  slug: string,
): Promise<DatosNegocioPublico | null> {
  if (!esSlugPublicoValido(slug)) {
    return null;
  }

  return conAnonimo(async (db) => {
    const filas = await db.execute(
      sql`select public.negocio_publico(${slug}) as datos`,
    );
    const fila = Array.from(
      filas as unknown as readonly {
        datos: DatosNegocioPublico | null;
      }[],
    )[0];
    return fila?.datos ?? null;
  });
}

function mapearProfesional(
  datos: DatosDisponibilidadPublica,
  profesional: DatosDisponibilidadPublica["profesionales"][number],
): ProfesionalDisponibilidad {
  return {
    id: profesional.id,
    nombre: profesional.nombre,
    activo: true,
    esAtendible: true,
    serviciosIds: [datos.servicio.id],
    tramos: profesional.tramos.map((tramo) => ({
      diaSemana: tramo.diaSemana,
      horaInicio: horaLocalDesdeBd(tramo.horaInicio),
      horaFin: horaLocalDesdeBd(tramo.horaFin),
    })),
    bloqueos: profesional.bloqueos.map((bloqueo) => ({
      inicio: new Date(bloqueo.inicio),
      fin: new Date(bloqueo.fin),
    })),
    citas: profesional.citas.map((cita) => ({
      inicio: new Date(cita.inicio),
      fin: new Date(cita.fin),
    })),
  };
}

/**
 * Calcula la disponibilidad pública con el mismo motor puro que usa el panel.
 * La RPC devuelve horarios, bloqueos y citas ocupadas, pero no clientes ni
 * datos personales; la respuesta final solo contiene horas y el profesional
 * asignado.
 */
export async function obtenerDisponibilidadPublica(
  slug: string,
  consulta: ConsultaDisponibilidad,
  ahora: Date = new Date(),
): Promise<RespuestaDisponibilidadPublica | null> {
  if (!esSlugPublicoValido(slug)) {
    return null;
  }

  const datos = await conAnonimo(async (db) => {
    const filas = await db.execute(
      sql`select public.disponibilidad_publica(
        ${slug},
        ${consulta.servicioId},
        ${consulta.miembroId ?? null},
        ${consulta.desde}::date,
        ${consulta.hasta}::date
      ) as datos`,
    );
    const fila = Array.from(
      filas as unknown as readonly {
        datos: DatosDisponibilidadPublica | null;
      }[],
    )[0];
    return fila?.datos ?? null;
  });

  if (!datos) {
    return null;
  }

  const profesionales = datos.profesionales.map((profesional) =>
    mapearProfesional(datos, profesional),
  );
  const dias = calcularDisponibilidad({
    profesionales,
    servicio: datos.servicio,
    desde: consulta.desde,
    hasta: consulta.hasta,
    miembroId: consulta.miembroId,
    opciones: {
      ahora,
      pasoMinutos: datos.negocio.slotIntervalMin,
      antelacionMinimaMinutos: datos.negocio.minAdvanceMin,
      maximoDiasAdelanto: datos.negocio.maxAdvanceDays,
    },
  });

  return {
    servicio: datos.servicio,
    dias: dias.map((dia) => ({
      fecha: dia.fecha,
      huecos: dia.huecos.map((hueco) => ({
        inicio: hueco.inicio.toISOString(),
        fin: hueco.fin.toISOString(),
        miembroId: hueco.memberId,
      })),
    })),
  };
}
