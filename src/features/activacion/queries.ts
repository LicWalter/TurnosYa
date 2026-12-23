import { sql } from "drizzle-orm";
import type { SesionConNegocio } from "@/features/negocio/queries";
import { conUsuario } from "@/lib/db/tenant";
import {
  configuracionCompleta,
  pasosConfiguracion,
  type EstadoConfiguracion,
  type PasoConfiguracion,
} from "./pasos";

/** Pasos pendientes del dueño, o `null` si no aplica o ya terminó. */
export async function obtenerPasosPendientes({
  usuario,
  contexto,
}: SesionConNegocio): Promise<PasoConfiguracion[] | null> {
  if (contexto.rol !== "owner") {
    return null;
  }
  const negocio = sql`${contexto.negocioId}::uuid`;
  const profesional = sql`m.business_id = ${negocio} and m.activo and m.es_atendible and m.user_id is not null`;
  const filas = await conUsuario(usuario.id, (db) =>
    db.execute(sql`
      select
        exists (
          select 1 from public.services s
           where s.business_id = ${negocio} and s.activo
        ) as "servicioActivo",
        exists (
          select 1 from public.members m
            join public.member_services ms
              on ms.member_id = m.id and ms.business_id = m.business_id
            join public.services s
              on s.id = ms.service_id and s.business_id = m.business_id
           where ${profesional} and s.activo
        ) as "profesionalConServicio",
        exists (
          select 1 from public.members m
            join public.working_hours w
              on w.member_id = m.id and w.business_id = m.business_id
           where ${profesional}
        ) as "profesionalConHorario",
        exists (
          select 1 from public.appointments a where a.business_id = ${negocio}
        ) as "tieneCitas",
        (
          select m.id from public.members m
           where ${profesional} and m.id = ${contexto.miembroId}::uuid
        ) as "miembroPropioId"
    `),
  );
  const [estado] = Array.from(
    filas as unknown as readonly EstadoConfiguracion[],
  );
  if (!estado) {
    return null;
  }
  const pasos = pasosConfiguracion(estado);
  return configuracionCompleta(pasos) ? null : pasos;
}
