"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { iniciarSesion, iniciarSesionConGoogle } from "@/features/auth/actions";
import {
  esquemaInicioSesion,
  rutaInternaSegura,
  type EntradaInicioSesion,
} from "@/lib/validaciones";
import { limpiarDispositivo } from "@/lib/offline/limpiarDispositivo";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface LoginFormProps {
  siguiente: string;
  mensajeInicial?: string;
  googleHabilitado: boolean;
}

export function LoginForm({
  siguiente,
  mensajeInicial,
  googleHabilitado,
}: LoginFormProps) {
  const router = useRouter();
  const [errorGeneral, setErrorGeneral] = useState<string | null>(
    mensajeInicial ?? null,
  );
  const [googleCargando, setGoogleCargando] = useState(false);

  // Esta página solo se muestra sin sesión: no debe quedar nada de otra.
  useEffect(() => limpiarDispositivo(), []);

  const form = useForm<EntradaInicioSesion>({
    resolver: zodResolver(esquemaInicioSesion),
    defaultValues: { email: "", password: "" },
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    const resultado = await iniciarSesion(valores);

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      if (resultado.campos) {
        for (const [campo, mensaje] of Object.entries(resultado.campos)) {
          if (campo === "email" || campo === "password") {
            setError(campo, { message: mensaje });
          }
        }
      }
      return;
    }

    router.replace(rutaInternaSegura(siguiente, "/onboarding"));
    router.refresh();
  });

  async function entrarConGoogle() {
    setErrorGeneral(null);
    setGoogleCargando(true);
    try {
      const resultado = await iniciarSesionConGoogle();
      if (!resultado.ok || !resultado.url) {
        setErrorGeneral(
          resultado.ok
            ? "No pudimos iniciar sesión con Google."
            : resultado.mensaje,
        );
        return;
      }
      window.location.assign(resultado.url);
    } finally {
      setGoogleCargando(false);
    }
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">Inicia sesión</h1>
        </CardTitle>
        <CardDescription>
          Entra para gestionar la agenda de tu negocio.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          {errorGeneral ? (
            <Alert variant="destructive">
              <AlertTitle>No pudimos iniciar sesión</AlertTitle>
              <AlertDescription>{errorGeneral}</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor="login-email">Correo electrónico</Label>
            <Input
              id="login-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="tu@negocio.com"
              className="min-h-11 text-base md:text-base"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? "login-email-error" : undefined}
              {...register("email")}
            />
            {errors.email?.message ? (
              <p
                id="login-email-error"
                className="text-sm text-destructive"
                role="alert"
              >
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="login-password">Contraseña</Label>
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              className="min-h-11 text-base md:text-base"
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={
                errors.password ? "login-password-error" : undefined
              }
              {...register("password")}
            />
            {errors.password?.message ? (
              <p
                id="login-password-error"
                className="text-sm text-destructive"
                role="alert"
              >
                {errors.password.message}
              </p>
            ) : null}
          </div>

          <Button
            type="submit"
            className="min-h-11 w-full"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Ingresando…" : "Iniciar sesión"}
          </Button>

          {googleHabilitado ? (
            <>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                o
                <span className="h-px flex-1 bg-border" />
              </div>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full"
                disabled={googleCargando || isSubmitting}
                onClick={entrarConGoogle}
              >
                {googleCargando ? "Conectando…" : "Continuar con Google"}
              </Button>
            </>
          ) : null}

          <p className="text-center text-sm text-muted-foreground">
            ¿Aún no tienes cuenta?{" "}
            <Link
              href="/registro"
              className="rounded font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
            >
              Regístrate
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
