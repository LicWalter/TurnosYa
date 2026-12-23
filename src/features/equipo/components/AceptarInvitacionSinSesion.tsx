"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { crearClienteSupabaseNavegador } from "@/lib/supabase/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

type EstadoValidacion = "validando" | "sin-sesion" | "error";

/**
 * Fallback para enlaces de invitación que llegan con tokens en el fragmento
 * (`#access_token=...&refresh_token=...`, flujo implícito de Supabase Auth).
 * El fragmento no llega al servidor; aquí se canjea con `setSession`, que
 * guarda la sesión en cookies, y se recarga la página para que el servidor
 * muestre las invitaciones pendientes. Con la plantilla personalizada de
 * `token_hash` este paso no se usa.
 */
export function AceptarInvitacionSinSesion() {
  const [estado, setEstado] = useState<EstadoValidacion>("validando");
  const procesando = useRef(false);

  useEffect(() => {
    if (procesando.current) {
      return;
    }
    procesando.current = true;

    const hash = window.location.hash.replace(/^#/, "");
    const parametros = new URLSearchParams(hash);
    const accessToken = parametros.get("access_token");
    const refreshToken = parametros.get("refresh_token");

    let activo = true;

    if (!accessToken || !refreshToken) {
      queueMicrotask(() => {
        if (activo) {
          setEstado("sin-sesion");
        }
      });
      return () => {
        activo = false;
      };
    }

    const supabase = crearClienteSupabaseNavegador();
    void supabase.auth
      .setSession({ access_token: accessToken, refresh_token: refreshToken })
      .then(({ error }) => {
        if (!activo) {
          return;
        }
        if (error) {
          setEstado("error");
          return;
        }
        // Recarga completa para que el servidor lea la sesión desde las
        // cookies y muestre las invitaciones pendientes.
        window.location.replace("/aceptar-invitacion");
      });

    return () => {
      activo = false;
    };
  }, []);

  if (estado === "validando") {
    return (
      <Card className="w-full">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">Acepta tu invitación</h1>
          </CardTitle>
          <CardDescription>Validando tu enlace de invitación.</CardDescription>
        </CardHeader>
        <CardContent>
          <p role="status" className="text-sm text-muted-foreground">
            Un momento, estamos comprobando el enlace de tu correo.
          </p>
        </CardContent>
      </Card>
    );
  }

  const enlaceLogin = cn(
    buttonVariants({ variant: "default" }),
    "min-h-11 w-full",
  );

  return (
    <div className="grid gap-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">Acepta tu invitación</h1>
          </CardTitle>
          <CardDescription>
            Para aceptar una invitación necesitas una sesión activa con el
            correo invitado.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {estado === "error" ? (
            <Alert variant="destructive">
              <AlertTitle>El enlace no es válido o venció</AlertTitle>
              <AlertDescription>
                Inicia sesión con el correo invitado para ver tus invitaciones
                pendientes o pide al dueño que te envíe una nueva.
              </AlertDescription>
            </Alert>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Abre el enlace que llegó a tu correo. Si ya tienes cuenta en
            TurnoYa, inicia sesión con el correo invitado y vuelve a esta página
            para aceptar.
          </p>
          <Link href="/login?next=/aceptar-invitacion" className={enlaceLogin}>
            Iniciar sesión
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
