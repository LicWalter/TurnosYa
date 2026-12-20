/**
 * Días de la semana para `working_hours.dia_semana`.
 *
 * Se usa la convención de PostgreSQL (`EXTRACT(DOW FROM ...)`): 0 = domingo,
 * 1 = lunes, ..., 6 = sábado. La interfaz los presenta de lunes a domingo.
 */
export interface DiaSemanaInfo {
  valor: number;
  nombre: string;
}

export const DIAS_SEMANA: readonly DiaSemanaInfo[] = [
  { valor: 1, nombre: "Lunes" },
  { valor: 2, nombre: "Martes" },
  { valor: 3, nombre: "Miércoles" },
  { valor: 4, nombre: "Jueves" },
  { valor: 5, nombre: "Viernes" },
  { valor: 6, nombre: "Sábado" },
  { valor: 0, nombre: "Domingo" },
];

const ORDEN_POR_DIA = new Map(
  DIAS_SEMANA.map((dia, indice) => [dia.valor, indice]),
);

/** Nombre visible del día; devuelve un texto seguro si el valor no es 0-6. */
export function nombreDiaSemana(valor: number): string {
  return (
    DIAS_SEMANA.find((dia) => dia.valor === valor)?.nombre ?? "Día no válido"
  );
}

/**
 * Ordena tramos de lunes a domingo, por hora de inicio y luego por id. No
 * modifica el arreglo original.
 */
export function ordenarTramosPorDia<
  TTramo extends {
    id?: string;
    diaSemana: number;
    horaInicio: string;
    horaFin: string;
  },
>(tramos: readonly TTramo[]): TTramo[] {
  const ordenDeDia = (dia: number): number => ORDEN_POR_DIA.get(dia) ?? 99;
  return [...tramos].sort(
    (a, b) =>
      ordenDeDia(a.diaSemana) - ordenDeDia(b.diaSemana) ||
      a.horaInicio.localeCompare(b.horaInicio) ||
      a.horaFin.localeCompare(b.horaFin) ||
      (a.id ?? "").localeCompare(b.id ?? ""),
  );
}
