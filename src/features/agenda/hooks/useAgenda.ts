"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { crearClienteSupabaseNavegador } from "@/lib/supabase/client";
import { cambiarEstadoCita } from "../actions";
import { aplicarCambioOptimista } from "../estado";
import type {
  CitaAgenda,
  DatosCambioEstadoCita,
  ResultadoCambioEstado,
  RespuestaAgenda,
  VistaAgenda,
} from "../types";

const CLAVE_AGENDA = ["agenda"] as const;

export async function consultarAgendaCliente(
  fecha: string,
  vista: VistaAgenda,
  signal?: AbortSignal,
): Promise<RespuestaAgenda> {
  const busqueda = new URLSearchParams({ fecha, vista });
  const respuesta = await fetch(`/api/agenda/citas?${busqueda.toString()}`, {
    signal,
    credentials: "same-origin",
    cache: "no-store",
  });
  if (respuesta.status === 401) {
    throw new Error("Tu sesión expiró. Inicia sesión de nuevo.");
  }
  if (respuesta.status === 403) {
    throw new Error("Tu cuenta no tiene un negocio activo.");
  }
  if (!respuesta.ok) {
    throw new Error(
      "No pudimos cargar la agenda. Revisa tu conexión e inténtalo de nuevo.",
    );
  }
  const datos = (await respuesta.json()) as RespuestaAgenda;
  if (!datos || !Array.isArray(datos.citas)) {
    throw new Error("No pudimos cargar la agenda. Inténtalo de nuevo.");
  }
  return datos;
}

/**
 * Estado de la agenda con TanStack Query. La carga inicial viene del
 * servidor; al cambiar de día o de vista se consulta la API del panel y la
 * caché se comparte con Realtime y las mutaciones optimistas.
 */
export function useAgenda(agendaInicial: RespuestaAgenda, usuarioId: string) {
  const [fecha, setFecha] = useState(agendaInicial.fecha);
  const [vista, setVista] = useState<VistaAgenda>(agendaInicial.vista);

  const consulta = useQuery({
    // Con el usuario: la caché sobrevive al cierre de sesión en la pestaña.
    queryKey: [...CLAVE_AGENDA, usuarioId, fecha, vista],
    queryFn: ({ signal }) => consultarAgendaCliente(fecha, vista, signal),
    initialData:
      fecha === agendaInicial.fecha && vista === agendaInicial.vista
        ? agendaInicial
        : undefined,
    staleTime: 30_000,
  });

  return {
    fecha,
    setFecha,
    vista,
    setVista,
    consulta,
  };
}

export type EstadoCanalRealtime = "conectando" | "en_vivo" | "error";

/**
 * Suscripcion autenticada de Realtime a las citas del negocio de la sesion.
 * El filtro por `business_id` y la RLS de la publicacion impiden recibir
 * eventos de otro negocio. Ante cualquier cambio se invalidan las consultas
 * de agenda para volver a leer los datos completos desde la API protegida.
 */
export function useRealtimeAgenda(negocioId: string): EstadoCanalRealtime {
  const queryClient = useQueryClient();
  const [estado, setEstado] = useState<EstadoCanalRealtime>("conectando");

  useEffect(() => {
    let cancelado = false;
    const supabase = crearClienteSupabaseNavegador();
    let canal: ReturnType<typeof supabase.channel> | null = null;

    const iniciar = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (cancelado) {
          return;
        }
        if (data.session?.access_token) {
          await supabase.realtime.setAuth(data.session.access_token);
        }
        if (cancelado) {
          return;
        }

        canal = supabase
          .channel(`agenda:${negocioId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "appointments",
              filter: `business_id=eq.${negocioId}`,
            },
            (payload) => {
              const nuevo = payload.new as { business_id?: string } | null;
              const anterior = payload.old as { business_id?: string } | null;
              const negocioEvento = nuevo?.business_id ?? anterior?.business_id;
              if (negocioEvento && negocioEvento !== negocioId) {
                return;
              }
              void queryClient.invalidateQueries({ queryKey: CLAVE_AGENDA });
            },
          )
          .subscribe((estadoCanal) => {
            if (cancelado) {
              return;
            }
            if (estadoCanal === "SUBSCRIBED") {
              setEstado("en_vivo");
              void queryClient.invalidateQueries({ queryKey: CLAVE_AGENDA });
            } else if (
              estadoCanal === "CHANNEL_ERROR" ||
              estadoCanal === "TIMED_OUT" ||
              estadoCanal === "CLOSED"
            ) {
              setEstado("error");
            }
          });
      } catch {
        if (!cancelado) {
          setEstado("error");
        }
      }
    };

    void iniciar();

    return () => {
      cancelado = true;
      if (canal) {
        void supabase.removeChannel(canal);
      }
    };
  }, [negocioId, queryClient]);

  return estado;
}

export class ErrorCambioCita extends Error {
  readonly resultado: Extract<ResultadoCambioEstado, { ok: false }>;

  constructor(resultado: Extract<ResultadoCambioEstado, { ok: false }>) {
    super(resultado.mensaje);
    this.name = "ErrorCambioCita";
    this.resultado = resultado;
  }
}

interface ContextoMutacionAgenda {
  anteriores: Array<[QueryKey, RespuestaAgenda | undefined]>;
}

/**
 * Cambia el estado de una cita con actualizacion optimista: la UI refleja el
 * nuevo estado de inmediato; si el servidor rechaza el cambio o falla la red,
 * se restaura la instantanea anterior y se vuelve a consultar la agenda.
 */
export function useCambiarEstadoCita() {
  const queryClient = useQueryClient();

  return useMutation<
    CitaAgenda,
    Error,
    DatosCambioEstadoCita,
    ContextoMutacionAgenda
  >({
    mutationFn: async (datos) => {
      const resultado = await cambiarEstadoCita(datos);
      if (!resultado.ok) {
        throw new ErrorCambioCita(resultado);
      }
      return resultado.cita;
    },
    onMutate: async (datos) => {
      await queryClient.cancelQueries({ queryKey: CLAVE_AGENDA });
      const anteriores = queryClient.getQueriesData<RespuestaAgenda>({
        queryKey: CLAVE_AGENDA,
      });
      queryClient.setQueriesData<RespuestaAgenda>(
        { queryKey: CLAVE_AGENDA },
        (actual) =>
          actual
            ? {
                ...actual,
                citas: actual.citas.map((cita) =>
                  cita.id === datos.id
                    ? aplicarCambioOptimista(cita, datos)
                    : cita,
                ),
              }
            : actual,
      );
      return { anteriores };
    },
    onError: (_error, _datos, contexto) => {
      if (contexto) {
        for (const [clave, anterior] of contexto.anteriores) {
          queryClient.setQueryData(clave, anterior);
        }
      }
      void queryClient.invalidateQueries({ queryKey: CLAVE_AGENDA });
    },
    onSuccess: (cita) => {
      queryClient.setQueriesData<RespuestaAgenda>(
        { queryKey: CLAVE_AGENDA },
        (actual) =>
          actual
            ? {
                ...actual,
                citas: actual.citas.map((item) =>
                  item.id === cita.id ? cita : item,
                ),
              }
            : actual,
      );
      void queryClient.invalidateQueries({ queryKey: CLAVE_AGENDA });
    },
  });
}
