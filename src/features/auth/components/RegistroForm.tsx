"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { registrarCuenta } from "@/features/auth/actions";
import {
  esquemaRegistro,
  rutaInternaSegura,
  type EntradaRegistro,
} from "@/lib/validaciones";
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

export function RegistroForm() {
  const router = useRouter();
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);

  const form = useForm<EntradaRegistro>({
    resolver: zodResolver(esquemaRegistro),
    defaultValues: { nombre: "", email: "", password: "" },
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    setMensajeExito(null);
    const resultado = await registrarCuenta(valores);

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      if (resultado.campos) {
        for (const [campo, mensaje] of Object.entries(resultado.campos)) {
          if (campo === "nombre" || campo === "email" || campo === "password") {
            setError(campo, { message: mensaje });
          }
        }
      }
      return;
    }

    if (resultado.redirigirA) {
      router.replace(rutaInternaSegura(resultado.redirigirA, "/onboarding"));
      router.refresh();
      return;
    }

    setMensajeExito(
      resultado.mensaje ??
        "Revisa tu correo para confirmar tu cuenta antes de iniciar sesión.",
    );
    form.reset();
  });

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">Crea tu cuenta</h1>
        </CardTitle>
        <CardDescription>
          Empieza gratis y configura tu negocio en pocos minutos.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          {errorGeneral ? (
            <Alert variant="destructive">
              <AlertTitle>No pudimos crear la cuenta</AlertTitle>
              <AlertDescription>{errorGeneral}</AlertDescription>
            </Alert>
          ) : null}

          {mensajeExito ? (
            <Alert className="border-emerald-600/30 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100">
              <AlertTitle>Revisa tu correo</AlertTitle>
              <AlertDescription>{mensajeExito}</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor="registro-nombre">Tu nombre</Label>
            <Input
              id="registro-nombre"
              type="text"
              autoComplete="name"
              placeholder="Ana María Pérez"
              className="min-h-11 text-base md:text-base"
              aria-invalid={errors.nombre ? true : undefined}
              aria-describedby={
                errors.nombre ? "registro-nombre-error" : undefined
              }
              {...register("nombre")}
            />
            {errors.nombre?.message ? (
              <p
                id="registro-nombre-error"
                className="text-sm text-destructive"
                role="alert"
              >
                {errors.nombre.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="registro-email">Correo electrónico</Label>
            <Input
              id="registro-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="tu@negocio.com"
              className="min-h-11 text-base md:text-base"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={
                errors.email ? "registro-email-error" : undefined
              }
              {...register("email")}
            />
            {errors.email?.message ? (
              <p
                id="registro-email-error"
                className="text-sm text-destructive"
                role="alert"
              >
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="registro-password">Contraseña</Label>
            <Input
              id="registro-password"
              type="password"
              autoComplete="new-password"
              className="min-h-11 text-base md:text-base"
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={
                errors.password
                  ? "registro-password-error"
                  : "registro-password-ayuda"
              }
              {...register("password")}
            />
            <p
              id="registro-password-ayuda"
              className="text-xs text-muted-foreground"
            >
              Entre 8 y 72 caracteres, con al menos una letra y un número.
            </p>
            {errors.password?.message ? (
              <p
                id="registro-password-error"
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
            {isSubmitting ? "Creando cuenta…" : "Crear cuenta"}
          </Button>

          <p className="text-center text-sm text-muted-foreground">
            ¿Ya tienes cuenta?{" "}
            <Link
              href="/login"
              className="rounded font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
            >
              Inicia sesión
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
