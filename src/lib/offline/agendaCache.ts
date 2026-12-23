import { z } from "zod";
import { ESTADOS_CITA, type RespuestaAgenda } from "@/features/agenda/types";
import { fechaLocalBogota } from "@/lib/fechas";

/**
 * Copia de la agenda de hoy en este navegador, para leerla sin conexión.
 *
 * Hay a lo sumo una copia: guardar la de una cuenta borra la de cualquier
 * otra. Solo vale el día en que se guardó y se elimina al cerrar sesión y al
 * mostrar el inicio de sesión. Todo falla en silencio: sin almacenamiento, el
 * panel funciona igual.
 */
const PREFIJO = "turnoya:agenda:";

const esquemaCopia = z.object({
  negocio: z.string(),
  fecha: z.string(),
  guardadaEn: z.string(),
  citas: z.array(
    z.object({
      inicio: z.string(),
      fin: z.string(),
      estado: z.enum(ESTADOS_CITA),
      servicio: z.string(),
      profesional: z.string(),
      cliente: z.string().nullable(),
      telefono: z.string().nullable(),
    }),
  ),
});

export type CopiaAgenda = z.infer<typeof esquemaCopia>;

function almacen(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function clavesDeCopias(storage: Storage): string[] {
  return Array.from({ length: storage.length }, (_, i) =>
    storage.key(i),
  ).filter((clave): clave is string => clave?.startsWith(PREFIJO) ?? false);
}

/** Citas de hoy de una respuesta del panel; `null` si no incluye el día. */
export function construirCopiaAgenda(
  agenda: RespuestaAgenda,
  negocio: string,
  guardadaEn: Date,
): CopiaAgenda | null {
  const hoy = fechaLocalBogota(guardadaEn);
  if (!agenda.dias.includes(hoy)) {
    return null;
  }
  return {
    negocio,
    fecha: hoy,
    guardadaEn: guardadaEn.toISOString(),
    citas: agenda.citas
      .filter((cita) => fechaLocalBogota(new Date(cita.inicio)) === hoy)
      .map((cita) => ({
        inicio: cita.inicio,
        fin: cita.fin,
        estado: cita.estado,
        servicio: cita.servicioNombre,
        profesional: cita.profesionalNombre,
        cliente: cita.clienteNombre,
        telefono: cita.clienteTelefono,
      })),
  };
}

export function borrarCopiasAgenda(excepto?: string): void {
  const storage = almacen();
  if (!storage) {
    return;
  }
  for (const clave of clavesDeCopias(storage)) {
    if (clave !== `${PREFIJO}${excepto ?? ""}`) {
      storage.removeItem(clave);
    }
  }
}

export function guardarCopiaAgenda(
  usuarioId: string,
  copia: CopiaAgenda,
): void {
  borrarCopiasAgenda(usuarioId);
  try {
    almacen()?.setItem(`${PREFIJO}${usuarioId}`, JSON.stringify(copia));
  } catch {
    // Sin espacio o almacenamiento bloqueado.
  }
}

/** Copia vigente. Las de otro día o ilegibles se eliminan. */
export function leerCopiaAgenda(ahora: Date): CopiaAgenda | null {
  const storage = almacen();
  if (!storage) {
    return null;
  }
  let vigente: CopiaAgenda | null = null;
  for (const clave of clavesDeCopias(storage)) {
    let copia: CopiaAgenda | null = null;
    try {
      copia =
        esquemaCopia.safeParse(JSON.parse(storage.getItem(clave) ?? "")).data ??
        null;
    } catch {
      copia = null;
    }
    if (copia?.fecha === fechaLocalBogota(ahora)) {
      vigente = copia;
    } else {
      storage.removeItem(clave);
    }
  }
  return vigente;
}
