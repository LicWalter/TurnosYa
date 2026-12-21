import { z } from "zod";

export const BUSQUEDA_CLIENTE_MAX = 80;
export const NOTAS_CLIENTE_MAX = 2000;

const MENSAJE_BUSQUEDA_LARGA = "La búsqueda no puede superar 80 caracteres.";
const MENSAJE_NOTAS_LARGO = "Las notas no pueden superar 2000 caracteres.";

export const esquemaIdCliente = z.uuid({
  error: "El cliente indicado no es válido.",
});

export const esquemaBusquedaClientes = z.object({
  q: z
    .string({ error: "Escribe un nombre o teléfono para buscar." })
    .trim()
    .max(BUSQUEDA_CLIENTE_MAX, { error: MENSAJE_BUSQUEDA_LARGA })
    .optional(),
});

const notasCliente = z
  .string({ error: "Las notas deben ser texto." })
  .trim()
  .max(NOTAS_CLIENTE_MAX, { error: MENSAJE_NOTAS_LARGO });

export const esquemaFormularioNotas = z.object({
  notas: notasCliente,
});

export const esquemaNotasCliente = z.object({
  id: esquemaIdCliente,
  notas: notasCliente,
});

export type EntradaBusquedaClientes = z.input<typeof esquemaBusquedaClientes>;
export type DatosBusquedaClientes = z.output<typeof esquemaBusquedaClientes>;
export type EntradaFormularioNotas = z.input<typeof esquemaFormularioNotas>;
export type DatosFormularioNotas = z.output<typeof esquemaFormularioNotas>;
export type EntradaNotasCliente = z.input<typeof esquemaNotasCliente>;
export type DatosNotasCliente = z.output<typeof esquemaNotasCliente>;
