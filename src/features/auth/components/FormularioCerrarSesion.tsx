"use client";

import type { ReactNode } from "react";
import { limpiarDispositivo } from "@/lib/offline/limpiarDispositivo";
import { cerrarSesion } from "../actions";

/** Cierra sesión y borra lo que la sesión dejó en este dispositivo. */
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
      onSubmit={limpiarDispositivo}
    >
      {children}
    </form>
  );
}
