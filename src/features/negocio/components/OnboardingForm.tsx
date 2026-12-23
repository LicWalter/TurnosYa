"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { normalizarSlug } from "@/config/slugs";
import { crearNegocio } from "@/features/negocio/actions";
import {
  esquemaAltaNegocio,
  type EntradaAltaNegocio,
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

interface OnboardingFormProps {
  nombreUsuario: string;
  correoUsuario: string;
}

export function OnboardingForm({
  nombreUsuario,
  correoUsuario,
}: OnboardingFormProps) {
  const router = useRouter();
  const [slugEditado, setSlugEditado] = useState(false);
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const form = useForm<EntradaAltaNegocio>({
    resolver: zodResolver(esquemaAltaNegocio),
    defaultValues: { nombre: "", slug: "", aceptaTerminos: false },
  });

  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = form;

  const slugActual = useWatch({ control, name: "slug" });

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    const resultado = await crearNegocio(valores);

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      if (resultado.campos) {
        for (const [campo, mensaje] of Object.entries(resultado.campos)) {
          if (campo === "nombre" || campo === "slug") {
            setError(campo, { message: mensaje });
          }
        }
      }
      return;
    }

    router.replace("/agenda");
    router.refresh();
  });

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">Configura tu negocio</h1>
        </CardTitle>
        <CardDescription>
          Hola, {nombreUsuario}. Con estos datos crearemos tu panel. La cuenta
          usa {correoUsuario}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          {errorGeneral ? (
            <Alert variant="destructive">
              <AlertTitle>No pudimos crear el negocio</AlertTitle>
              <AlertDescription>{errorGeneral}</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor="negocio-nombre">Nombre del negocio</Label>
            <Input
              id="negocio-nombre"
              type="text"
              autoComplete="organization"
              placeholder="Ej.: Peluquería Luna"
              className="min-h-11 text-base md:text-base"
              aria-invalid={errors.nombre ? true : undefined}
              aria-describedby={
                errors.nombre ? "negocio-nombre-error" : undefined
              }
              {...register("nombre", {
                onChange: (evento) => {
                  if (!slugEditado) {
                    setValue(
                      "slug",
                      normalizarSlug(String(evento.target.value ?? "")),
                      { shouldValidate: true },
                    );
                  }
                },
              })}
            />
            {errors.nombre?.message ? (
              <p
                id="negocio-nombre-error"
                className="text-sm text-destructive"
                role="alert"
              >
                {errors.nombre.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="negocio-slug">Enlace de tu negocio</Label>
            <Controller
              control={control}
              name="slug"
              render={({ field }) => (
                <div className="flex items-stretch">
                  <span
                    aria-hidden="true"
                    className="flex min-h-11 items-center rounded-l-lg border border-r-0 border-input bg-muted px-3 text-sm text-muted-foreground"
                  >
                    /
                  </span>
                  <Input
                    id="negocio-slug"
                    ref={field.ref}
                    name={field.name}
                    value={field.value}
                    onBlur={field.onBlur}
                    onChange={(evento) => {
                      setSlugEditado(true);
                      field.onChange(normalizarSlug(evento.target.value));
                    }}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    inputMode="url"
                    placeholder="peluqueria-luna"
                    className="min-h-11 rounded-l-none text-base md:text-base"
                    aria-invalid={errors.slug ? true : undefined}
                    aria-describedby={
                      errors.slug ? "negocio-slug-error" : "negocio-slug-ayuda"
                    }
                  />
                </div>
              )}
            />
            <p
              id="negocio-slug-ayuda"
              className="text-xs text-muted-foreground"
            >
              Será el enlace público de tu negocio: /
              {slugActual || "tu-negocio"}. Usa letras minúsculas, números y
              guiones.
            </p>
            {errors.slug?.message ? (
              <p
                id="negocio-slug-error"
                className="text-sm text-destructive"
                role="alert"
              >
                {errors.slug.message}
              </p>
            ) : null}
          </div>

          <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            Empiezas en el plan{" "}
            <strong className="text-foreground">Gratis</strong> con 1
            profesional y 30 citas al mes.
          </div>

          <div className="grid gap-1">
            <div className="flex min-h-11 items-start gap-3 py-1 text-sm">
              <input
                id="acepta-terminos"
                type="checkbox"
                className="mt-0.5 size-5 shrink-0 accent-[#087c60]"
                aria-invalid={errors.aceptaTerminos ? true : undefined}
                aria-describedby={
                  errors.aceptaTerminos ? "acepta-terminos-error" : undefined
                }
                {...register("aceptaTerminos")}
              />
              <label htmlFor="acepta-terminos">
                Acepto los{" "}
                <Link
                  href="/terminos"
                  target="_blank"
                  className="underline underline-offset-4"
                >
                  términos de uso
                </Link>{" "}
                y la{" "}
                <Link
                  href="/privacidad"
                  target="_blank"
                  className="underline underline-offset-4"
                >
                  política de privacidad
                </Link>
                .
              </label>
            </div>
            {errors.aceptaTerminos?.message ? (
              <p
                id="acepta-terminos-error"
                className="text-sm text-destructive"
                role="alert"
              >
                {errors.aceptaTerminos.message}
              </p>
            ) : null}
          </div>

          <Button
            type="submit"
            className="min-h-11 w-full"
            disabled={isSubmitting}
          >
            {isSubmitting
              ? "Creando tu negocio…"
              : "Crear negocio y entrar al panel"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
