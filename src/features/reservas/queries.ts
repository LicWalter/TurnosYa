import { and, eq, gt, inArray, lt, ne } from "drizzle-orm";
import {
  appointments,
  businesses,
  memberServices,
  members,
  services,
  timeOff,
  workingHours,
} from "@/lib/db/schema";
import { conUsuario } from "@/lib/db/tenant";
import {
  fechaLocalHoraBogotaAUtc,
  horaLocalDesdeBd,
  sumarDiasFechaLocal,
} from "@/lib/fechas";
import { requerirContextoNegocio } from "@/features/negocio/queries";
import {
  calcularDisponibilidad,
  type DiaDisponible,
  type ProfesionalDisponibilidad,
} from "./disponibilidad";
import type { ConsultaDisponibilidad } from "./schemas";

/**
 * Capa de lectura interna de disponibilidad para el panel. Reúne únicamente
 * los datos del negocio de la sesión (RLS activa) y aplica el motor puro.
 *
 * No es la ruta pública de la Fase 9: el `staff` solo puede consultar su
 * propia disponibilidad y el `business_id` nunca se acepta del cliente.
 */
export interface DisponibilidadInterna {
  servicio: {
    id: string;
    nombre: string;
    duracionMin: number;
    precioCentavos: number;
  };
  profesionales: ProfesionalDisponibilidad[];
  dias: DiaDisponible[];
}

export async function obtenerDisponibilidadInterna(
  consulta: ConsultaDisponibilidad,
  ahora: Date = new Date(),
): Promise<DisponibilidadInterna | null> {
  const { usuario, contexto } = await requerirContextoNegocio();

  let miembroId = consulta.miembroId;
  if (contexto.rol === "staff") {
    if (miembroId && miembroId !== contexto.miembroId) {
      return null;
    }
    miembroId = contexto.miembroId;
  }

  const inicioRango = fechaLocalHoraBogotaAUtc(consulta.desde, "00:00");
  const siguiente = sumarDiasFechaLocal(consulta.hasta, 1);
  const finRango = siguiente
    ? fechaLocalHoraBogotaAUtc(siguiente, "00:00")
    : null;
  if (!inicioRango || !finRango) {
    return null;
  }

  return conUsuario(usuario.id, async (db) => {
    const [servicio] = await db
      .select({
        id: services.id,
        nombre: services.nombre,
        duracionMin: services.duracionMin,
        precioCentavos: services.precioCentavos,
      })
      .from(services)
      .where(
        and(
          eq(services.id, consulta.servicioId),
          eq(services.businessId, contexto.negocioId),
          eq(services.activo, true),
        ),
      )
      .limit(1);
    if (!servicio) {
      return null;
    }

    const [negocio] = await db
      .select({
        slotIntervalMin: businesses.slotIntervalMin,
        minAdvanceMin: businesses.minAdvanceMin,
        maxAdvanceDays: businesses.maxAdvanceDays,
      })
      .from(businesses)
      .where(eq(businesses.id, contexto.negocioId))
      .limit(1);
    if (!negocio) {
      return null;
    }

    const filasMiembros = await db
      .select({
        id: members.id,
        nombre: members.nombre,
        activo: members.activo,
        esAtendible: members.esAtendible,
      })
      .from(members)
      .innerJoin(
        memberServices,
        and(
          eq(memberServices.memberId, members.id),
          eq(memberServices.businessId, contexto.negocioId),
          eq(memberServices.serviceId, consulta.servicioId),
        ),
      )
      .where(
        and(
          eq(members.businessId, contexto.negocioId),
          eq(members.activo, true),
          eq(members.esAtendible, true),
          ...(miembroId ? [eq(members.id, miembroId)] : []),
        ),
      )
      .orderBy(members.id);

    if (filasMiembros.length === 0) {
      return {
        servicio,
        profesionales: [],
        dias: [],
      };
    }

    const idsMiembros = filasMiembros.map((miembro) => miembro.id);
    const [filasTramos, filasBloqueos, filasCitas] = await Promise.all([
      db
        .select({
          memberId: workingHours.memberId,
          diaSemana: workingHours.diaSemana,
          horaInicio: workingHours.horaInicio,
          horaFin: workingHours.horaFin,
        })
        .from(workingHours)
        .where(
          and(
            eq(workingHours.businessId, contexto.negocioId),
            inArray(workingHours.memberId, idsMiembros),
          ),
        )
        .orderBy(
          workingHours.memberId,
          workingHours.diaSemana,
          workingHours.horaInicio,
        ),
      db
        .select({
          memberId: timeOff.memberId,
          inicio: timeOff.inicio,
          fin: timeOff.fin,
        })
        .from(timeOff)
        .where(
          and(
            eq(timeOff.businessId, contexto.negocioId),
            inArray(timeOff.memberId, idsMiembros),
            lt(timeOff.inicio, finRango),
            gt(timeOff.fin, inicioRango),
          ),
        ),
      db
        .select({
          memberId: appointments.memberId,
          inicio: appointments.inicio,
          fin: appointments.fin,
        })
        .from(appointments)
        .where(
          and(
            eq(appointments.businessId, contexto.negocioId),
            inArray(appointments.memberId, idsMiembros),
            ne(appointments.estado, "cancelada"),
            lt(appointments.inicio, finRango),
            gt(appointments.fin, inicioRango),
          ),
        ),
    ]);

    const profesionales: ProfesionalDisponibilidad[] = filasMiembros.map(
      (miembro) => ({
        ...miembro,
        serviciosIds: [servicio.id],
        tramos: filasTramos
          .filter((tramo) => tramo.memberId === miembro.id)
          .map((tramo) => ({
            diaSemana: tramo.diaSemana,
            horaInicio: horaLocalDesdeBd(tramo.horaInicio),
            horaFin: horaLocalDesdeBd(tramo.horaFin),
          })),
        bloqueos: filasBloqueos
          .filter((bloqueo) => bloqueo.memberId === miembro.id)
          .map((bloqueo) => ({
            inicio: bloqueo.inicio,
            fin: bloqueo.fin,
          })),
        citas: filasCitas
          .filter((cita) => cita.memberId === miembro.id)
          .map((cita) => ({ inicio: cita.inicio, fin: cita.fin })),
      }),
    );

    const dias = calcularDisponibilidad({
      profesionales,
      servicio,
      desde: consulta.desde,
      hasta: consulta.hasta,
      miembroId,
      opciones: {
        ahora,
        pasoMinutos: negocio.slotIntervalMin,
        antelacionMinimaMinutos: negocio.minAdvanceMin,
        maximoDiasAdelanto: negocio.maxAdvanceDays,
      },
    });

    return { servicio, profesionales, dias };
  });
}
