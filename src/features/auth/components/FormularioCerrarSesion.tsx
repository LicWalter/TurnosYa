"use client";

import type { ReactNode } from "react";
import { borrarCopiasAgenda } from "@/lib/offline/agendaCache";
import { cerrarSesion } from "../actions";

/** Cierra sesión y borra la agenda guardada en este dispositivo. */
export function FormularioCerrarSesion({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <form
      action={cerrarSesion}
      className={className}
      onSubmit={() => borrarCopiasAgenda()}
    >
      {children}
    </form>
  );
}
