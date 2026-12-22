import type { ReactNode } from "react";
import { RESPONSABLE, VERSION_POLITICA } from "@/config/legal";
import { formatearFechaLocalLegible } from "@/lib/fechas";

export function DocumentoLegal({
  titulo,
  children,
}: {
  titulo: string;
  children: ReactNode;
}) {
  return (
    <article className="max-w-prose pt-8 lg:pt-14 [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
      <h1 className="text-4xl font-bold tracking-[-0.03em]">{titulo}</h1>
      <p className="text-sm text-[#41635b]">
        Versión del {formatearFechaLocalLegible(VERSION_POLITICA)} de{" "}
        {VERSION_POLITICA.slice(0, 4)}
      </p>
      {children}
    </article>
  );
}

export function DatosResponsable() {
  const { nombre, identificacion, correo } = RESPONSABLE;
  if (!nombre || !identificacion || !correo) {
    return (
      <p>
        TurnoYa está en desarrollo. Aquí publicaremos el nombre, la
        identificación y el correo del responsable antes de abrir el servicio.
      </p>
    );
  }
  return (
    <p>
      {nombre}, identificado con {identificacion}. Correo:{" "}
      <a href={`mailto:${correo}`}>{correo}</a>.
    </p>
  );
}
