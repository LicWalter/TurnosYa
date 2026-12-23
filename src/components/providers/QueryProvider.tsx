"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

/**
 * Proveedor de TanStack Query para las pantallas que consultan datos por API
 * (disponibilidad pública y, más adelante, agenda del panel). El cliente se
 * crea una vez por montaje del árbol para no compartir caché entre usuarios.
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [cliente] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
            staleTime: 0,
          },
        },
      }),
  );

  return <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
}
