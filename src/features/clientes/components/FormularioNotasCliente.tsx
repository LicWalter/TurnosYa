"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Save } from "lucide-react";
import { useForm } from "react-hook-form";
import { guardarNotasCliente } from "../actions";
import {
  esquemaFormularioNotas,
  NOTAS_CLIENTE_MAX,
  type EntradaFormularioNotas,
} from "../schemas";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface FormularioNotasClienteProps {
  clienteId: string;
  notasIniciales: string | null;
}

interface Aviso {
  tipo: "exito" | "error";
  texto: string;
}

/** Edición de las notas privadas de un cliente. */
export function FormularioNotasCliente({
  clienteId,
  notasIniciales,
}: FormularioNotasClienteProps) {
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EntradaFormularioNotas>({
    resolver: zodResolver(esquemaFormularioNotas),
    defaultValues: { notas: notasIniciales ?? "" },
  });

  const onSubmit = handleSubmit(async (valores) => {
    setAviso(null);
    const resultado = await guardarNotasCliente({
      id: clienteId,
      notas: valores.notas,
    });

    if (!resultado.ok) {
      if (resultado.campos?.notas) {
        setError("notas", { message: resultado.campos.notas });
      }
      setAviso({ tipo: "error", texto: resultado.mensaje });
      return;
    }

    reset({ notas: resultado.cliente.notas ?? "" });
    setAviso({ tipo: "exito", texto: "Notas guardadas." });
  });

  const idCampo = `notas-cliente-${clienteId}`;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      {aviso ? (
        aviso.tipo === "exito" ? (
          <Alert role="status" aria-live="polite">
            <AlertTitle>Listo</AlertTitle>
            <AlertDescription>{aviso.texto}</AlertDescription>
          </Alert>
        ) : (
          <Alert variant="destructive">
            <AlertTitle>No pudimos guardar las notas</AlertTitle>
            <AlertDescription>{aviso.texto}</AlertDescription>
          </Alert>
        )
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor={idCampo}>Notas del cliente</Label>
        <Textarea
          id={idCampo}
          rows={4}
          maxLength={NOTAS_CLIENTE_MAX}
          placeholder="Ej.: Prefiere citas por la tarde o tiene alguna preferencia de atención."
          className="min-h-28"
          aria-invalid={errors.notas ? true : undefined}
          aria-describedby={
            errors.notas ? `${idCampo}-error` : `${idCampo}-ayuda`
          }
          {...register("notas")}
        />
        <p id={`${idCampo}-ayuda`} className="text-xs text-muted-foreground">
          Máximo {NOTAS_CLIENTE_MAX} caracteres. Déjalo vacío para borrar las
          notas. Solo tú puedes ver este texto.
        </p>
        {errors.notas?.message ? (
          <p
            id={`${idCampo}-error`}
            className="text-sm text-destructive"
            role="alert"
          >
            {errors.notas.message}
          </p>
        ) : null}
      </div>

      <div className="sm:flex sm:justify-end">
        <Button
          type="submit"
          className="min-h-11 w-full gap-1.5 sm:w-auto"
          disabled={isSubmitting}
        >
          <Save className="size-4" aria-hidden="true" />
          {isSubmitting ? "Guardando." : "Guardar notas"}
        </Button>
      </div>
    </form>
  );
}
