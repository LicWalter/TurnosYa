"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormSetError } from "react-hook-form";
import { aceptarInvitacion } from "@/features/equipo/actions";
import {
  esquemaAceptarInvitacion,
  type EntradaAceptarInvitacion,
} from "@/features/equipo/schemas";
import type {
  InvitacionPendiente,
  ResultadoAceptacion,
} from "@/features/equipo/types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface AceptarInvitacionFormularioProps {
  invitacion: InvitacionPendiente;
  correo: string;
  onAceptada: (negocioId: string) => void;
  onCancelar: () => void;
}

function aplicarErrores(
  resultado: Extract<ResultadoAceptacion, { ok: false }>,
  setError: UseFormSetError<EntradaAceptarInvitacion>,
): void {
  if (!resultado.campos) {
    return;
  }
  for (const campo of ["password", "confirmacionPassword"] as const) {
    const mensaje = resultado.campos[campo];
    if (mensaje) {
      setError(campo, { message: mensaje });
    }
  }
}

export function AceptarInvitacionFormulario({
  invitacion,
  correo,
  onAceptada,
  onCancelar,
}: AceptarInvitacionFormularioProps) {
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);

  const form = useForm<EntradaAceptarInvitacion>({
    resolver: zodResolver(esquemaAceptarInvitacion),
    defaultValues: {
      memberId: invitacion.memberId,
      password: "",
      confirmacionPassword: "",
    },
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const onSubmit = handleSubmit(async (valores) => {
    setErrorGeneral(null);
    const resultado = await aceptarInvitacion({
      ...valores,
      memberId: invitacion.memberId,
    });

    if (!resultado.ok) {
      setErrorGeneral(resultado.mensaje);
      aplicarErrores(resultado, setError);
      return;
    }

    onAceptada(resultado.negocioId);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 px-4 pb-4">
      {errorGeneral ? (
        <Alert variant="destructive">
          <AlertTitle>No pudimos aceptar la invitación</AlertTitle>
          <AlertDescription>{errorGeneral}</AlertDescription>
        </Alert>
      ) : null}

      <p className="text-sm text-muted-foreground">
        Aceptarás como profesional con la cuenta{" "}
        <span className="break-all font-medium text-foreground">{correo}</span>.
        Crea una contraseña para poder iniciar sesión cuando quieras.
      </p>

      <div className="grid gap-2">
        <Label htmlFor="aceptar-password">Contraseña</Label>
        <Input
          id="aceptar-password"
          type="password"
          autoComplete="new-password"
          maxLength={72}
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={
            errors.password
              ? "aceptar-password-error"
              : "aceptar-password-ayuda"
          }
          {...register("password")}
        />
        <p
          id="aceptar-password-ayuda"
          className="text-xs text-muted-foreground"
        >
          Entre 8 y 72 caracteres, con al menos una letra y un número.
        </p>
        {errors.password?.message ? (
          <p
            id="aceptar-password-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.password.message}
          </p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="aceptar-confirmacion">Repite la contraseña</Label>
        <Input
          id="aceptar-confirmacion"
          type="password"
          autoComplete="new-password"
          maxLength={72}
          className="min-h-11 text-base md:text-base"
          aria-invalid={errors.confirmacionPassword ? true : undefined}
          aria-describedby={
            errors.confirmacionPassword
              ? "aceptar-confirmacion-error"
              : undefined
          }
          {...register("confirmacionPassword")}
        />
        {errors.confirmacionPassword?.message ? (
          <p
            id="aceptar-confirmacion-error"
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.confirmacionPassword.message}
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
          {isSubmitting ? "Aceptando invitación." : "Aceptar y entrar al panel"}
        </Button>
      </div>
    </form>
  );
}
