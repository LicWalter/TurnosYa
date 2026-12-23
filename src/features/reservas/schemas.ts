import { z } from "zod";
import { diferenciaDiasFechaLocal, esFechaLocalValida } from "@/lib/fechas";
import { normalizarTelefonoColombiano } from "@/lib/telefono";

const MENSAJE_FECHA =
  "Ingresa una fecha válida en formato AAAA-MM-DD (hora de Colombia).";
const MENSAJE_RANGO_FECHAS =
  "La fecha final debe ser igual o posterior a la fecha inicial.";

export const MAX_DIAS_CONSULTA_DISPONIBILIDAD = 60;

const fechaLocal = z
  .string({ error: MENSAJE_FECHA })
  .trim()
  .refine(esFechaLocalValida, { error: MENSAJE_FECHA });

const miembroId = z.uuid({ error: "El profesional no es válido." });
const servicioId = z.uuid({ error: "El servicio no es válido." });

/**
 * Consulta interna de disponibilidad. El rango se expresa en fechas locales
 * de Colombia; el servidor lo recorta además a `max_advance_days`.
 */
export const esquemaConsultaDisponibilidad = z
  .object({
    servicioId,
    miembroId: miembroId.optional(),
    desde: fechaLocal,
    hasta: fechaLocal,
  })
  .superRefine((datos, contexto) => {
    const diferencia = diferenciaDiasFechaLocal(datos.desde, datos.hasta);
    if (diferencia === null || diferencia < 0) {
      contexto.addIssue({
        code: "custom",
        message: MENSAJE_RANGO_FECHAS,
        path: ["hasta"],
      });
      return;
    }
    if (diferencia > MAX_DIAS_CONSULTA_DISPONIBILIDAD) {
      contexto.addIssue({
        code: "custom",
        message: `Puedes consultar como máximo ${MAX_DIAS_CONSULTA_DISPONIBILIDAD} días.`,
        path: ["hasta"],
      });
    }
  });

export type ConsultaDisponibilidad = z.infer<
  typeof esquemaConsultaDisponibilidad
>;

/** Datos mínimos de un servicio para calcular huecos. */
export const esquemaServicioReservable = z.object({
  id: servicioId,
  duracionMin: z
    .number({ error: "La duración del servicio no es válida." })
    .int({ error: "La duración del servicio no es válida." })
    .positive({ error: "La duración del servicio debe ser mayor que cero." }),
});

/** Opciones del motor de disponibilidad (inyectables en pruebas). */
export const esquemaOpcionesDisponibilidad = z.object({
  ahora: z.date({ error: "La hora actual no es válida." }),
  pasoMinutos: z
    .number({ error: "El paso entre huecos no es válido." })
    .int({ error: "El paso entre huecos no es válido." })
    .positive({ error: "El paso entre huecos debe ser mayor que cero." }),
  antelacionMinimaMinutos: z
    .number({ error: "La antelación mínima no es válida." })
    .int({ error: "La antelación mínima no es válida." })
    .nonnegative({ error: "La antelación mínima no puede ser negativa." }),
  maximoDiasAdelanto: z
    .number({ error: "El máximo de días de adelanto no es válido." })
    .int({ error: "El máximo de días de adelanto no es válido." })
    .positive({
      error: "El máximo de días de adelanto debe ser mayor que cero.",
    }),
});

export type OpcionesDisponibilidadEntrada = z.infer<
  typeof esquemaOpcionesDisponibilidad
>;

const PATRON_INSTANTE_ISO =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

/** Instante ISO con zona explícita. */
export const instanteIso = z
  .string({ error: "La hora de la cita no es válida." })
  .refine(
    (valor) =>
      PATRON_INSTANTE_ISO.test(valor) && !Number.isNaN(Date.parse(valor)),
    { error: "La hora de la cita no es válida." },
  );

const MENSAJE_TELEFONO =
  "Escribe un número de teléfono colombiano de 10 dígitos.";
const MENSAJE_NOMBRE_CLIENTE =
  "Escribe el nombre de la persona que asistirá a la cita.";
const MENSAJE_CORREO = "Ingresa un correo válido o déjalo vacío.";
const MENSAJE_CONSENTIMIENTO =
  "Debes autorizar el uso de tus datos para confirmar la cita.";

/**
 * Datos mínimos del cliente para reservar. El teléfono se valida en formato
 * colombiano flexible y se normaliza a E.164 antes de llamar a la RPC. El
 * correo es opcional (cadena vacía si no se suministra).
 */
export const esquemaDatosClienteReserva = z.object({
  nombre: z
    .string({ error: MENSAJE_NOMBRE_CLIENTE })
    .trim()
    .min(2, { error: MENSAJE_NOMBRE_CLIENTE })
    .max(120, { error: "El nombre no puede superar 120 caracteres." }),
  telefono: z
    .string({ error: MENSAJE_TELEFONO })
    .trim()
    .min(1, { error: MENSAJE_TELEFONO })
    .max(30, { error: MENSAJE_TELEFONO })
    .refine((valor) => normalizarTelefonoColombiano(valor) !== null, {
      error: MENSAJE_TELEFONO,
    }),
  correo: z
    .string()
    .trim()
    .max(254, { error: "El correo es demasiado largo." })
    .refine((valor) => valor === "" || z.email().safeParse(valor).success, {
      error: MENSAJE_CORREO,
    }),
  autorizaDatos: z
    .boolean()
    .refine((valor) => valor === true, { error: MENSAJE_CONSENTIMIENTO }),
  autorizaWhatsapp: z.boolean(),
});

export type DatosClienteReserva = z.infer<typeof esquemaDatosClienteReserva>;

/** Cuerpo de la solicitud de reserva pública (API interna de la app). */
export const esquemaCrearReserva = z.object({
  servicioId,
  miembroId: miembroId.nullable().optional(),
  inicio: instanteIso,
  cliente: esquemaDatosClienteReserva,
  idempotencia: z
    .string({ error: "La clave de idempotencia no es válida." })
    .trim()
    .min(8, { error: "La clave de idempotencia no es válida." })
    .max(128, { error: "La clave de idempotencia no es válida." }),
});

export type CrearReservaSolicitud = z.infer<typeof esquemaCrearReserva>;

/** Normaliza un token opaco de 64 hex; devuelve `null` si no es válido. */
export function normalizarTokenConfirmacion(valor: string): string | null {
  const token = valor.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(token) ? token : null;
}
