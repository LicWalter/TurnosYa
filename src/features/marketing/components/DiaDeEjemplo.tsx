const CITAS = [
  { hora: "9:00", servicio: "Corte de cabello", detalle: "Laura · confirmó" },
  { hora: "10:00", servicio: "Barba", detalle: "Andrés · confirmó" },
  {
    hora: "11:00",
    servicio: null,
    detalle: "Se canceló y volvió a quedar libre",
  },
  {
    hora: "14:00",
    servicio: "Corte y barba",
    detalle: "Julián · reservó anoche",
  },
] as const;

/** Un día de agenda inventado, para mostrar el producto sin capturas. */
export function DiaDeEjemplo() {
  return (
    <figure className="rounded-2xl bg-[#113e37] p-4 text-white sm:p-6">
      <figcaption className="text-sm text-[#bfe3d5]">
        Ejemplo: un sábado en la barbería
      </figcaption>
      <ol className="mt-4 grid gap-2">
        {CITAS.map((cita) => (
          <li
            key={cita.hora}
            className={
              cita.servicio
                ? "grid grid-cols-[3.5rem_1fr] rounded-lg bg-white px-3 py-3 text-[#113e37]"
                : "grid grid-cols-[3.5rem_1fr] rounded-lg bg-[#ffda76] px-3 py-3 text-[#113e37]"
            }
          >
            <span className="font-semibold tabular-nums">{cita.hora}</span>
            <span>
              <span className="block font-medium">
                {cita.servicio ?? "Hora libre"}
              </span>
              <span className="block text-sm">{cita.detalle}</span>
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
