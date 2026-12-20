"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormSetError } from "react-hook-form";
import { invitarMiembro } from "@/features/equipo/actions";
import {
  esquemaInvitacion,
  type EntradaInvitacion,
} from "@/features/equipo/schemas";
import type {
  MiembroEquipo,
  ResultadoInvitacion,
} from "@/features/equipo/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface InvitacionFormularioProps {
  onInvitada: (miembro: MiembroEquipo, mensaje: string) => void;
  onCancelar: () => void;
}

function aplicarErrores(
  resultado: Extract<ResultadoInvitacion, { ok: false }>,
  setError: UseFormSetError<EntradaInvitacion>,
): void {
  if (!resultado.campos) {
    return;
  }
  for (const campo of ["nombre", "correo"] as const) {
    const mensaje = resultado.campos[campo];
    if (mensaje) {
      setError(campo, { message: mensaje });
    }
  }
}

export function InvitacionFormulario({
  onInvitada,
  onCancelar,
}: InvitacionFormularioProps) {
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const form = useForm<EntradaInvitacion>({
    resolver: zodResolver(esquemaInvitacion),
    defaultValues: { nombre: "", correo: "" },
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    const resultado = await invitarMiembro(valores);

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      aplicarErrores(resultado, setError);
      return;
    }

    onInvitada(resultado.miembro, resultado.mensaje);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 px-4 pb-4">
      {errorGeneral ? (
        <Alert variant="destructive">
          <AlertTitle>No pudimos enviar la invitación</AlertTitle>
          <AlertDescription>{errorGeneral}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor="invitacion-nombre">Nombre</Label>
        <Input
          id="invitacion-nombre"
          type="text"
          autoComplete="off"
          maxLength={80}
          placeholder="Ej.: Laura Gómez"
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.nombre ? true : undefined}
          aria-describedby={
            errors.nombre ? "invitacion-nombre-error" : undefined
          }
          {...register("nombre")}
        />
        {errors.nombre?.message ? (
          <p
            id="invitacion-nombre-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.nombre.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="invitacion-correo">Correo electrónico</Label>
        <Input
          id="invitacion-correo"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="persona@correo.com"
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.correo ? true : undefined}
          aria-describedby={
            errors.correo
              ? "invitacion-correo-error"
              : "invitacion-correo-ayuda"
          }
          {...register("correo")}
        />
        <p
          id="invitacion-correo-ayuda"
          className="text-xs text-muted-foreground"
        >
          Le enviaremos un enlace para crear su contraseña y aceptar la
          invitación. La persona ocupará un cupo de profesional cuando la
          acepte.
        </p>
        {errors.correo?.message ? (
          <p
            id="invitacion-correo-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.correo.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2 pt-1 sm:grid-cols-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full"
          onClick={onCancelar}
          disabled={isSubmitting}
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          className="min-h-11 w-full"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Enviando invitación." : "Enviar invitación"}
        </Button>
      </div>
    </form>
  );
}
