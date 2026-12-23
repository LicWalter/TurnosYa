import Link from "next/link";
import { Search, Users } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatearTelefonoCliente, textoCantidadCitas } from "../formato";
import { BUSQUEDA_CLIENTE_MAX } from "../schemas";
import type { ClienteResumen } from "../types";
import { cn } from "@/lib/utils";

interface ListaClientesProps {
  clientes: ClienteResumen[];
  busqueda: string;
}

function textoResumen(total: number, busqueda: string): string {
  if (busqueda) {
    if (total === 0) {
      return "Sin resultados";
    }
    return total === 1
      ? "1 cliente encontrado"
      : `${total} clientes encontrados`;
  }
  if (total === 0) {
    return "Aún no tienes clientes";
  }
  return total === 1 ? "1 cliente registrado" : `${total} clientes registrados`;
}

/** Lista y búsqueda de clientes del negocio (solo dueño). */
export function ListaClientes({ clientes, busqueda }: ListaClientesProps) {
  const hayBusqueda = busqueda.length > 0;

  return (
    <div className="grid gap-5" data-testid="clientes-panel">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">Clientes</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Consulta a tus clientes, su historial de citas y tus notas privadas.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Buscar clientes</h2>
          </CardTitle>
          <CardDescription>
            Busca por nombre o por teléfono. Puedes escribir el número con
            espacios o con el prefijo +57.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            method="get"
            action="/clientes"
            role="search"
            className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end"
          >
            <div className="grid min-w-0 gap-2">
              <Label htmlFor="buscar-clientes">Nombre o teléfono</Label>
              <Input
                id="buscar-clientes"
                name="q"
                type="search"
                inputMode="search"
                autoComplete="off"
                maxLength={BUSQUEDA_CLIENTE_MAX}
                defaultValue={busqueda}
                placeholder="Ej.: Ana o 300 123 4567"
                className="min-h-11 text-base md:text-base"
              />
            </div>
            <Button type="submit" className="min-h-11 gap-1.5">
              <Search className="size-4" aria-hidden="true" />
              Buscar
            </Button>
            {hayBusqueda ? (
              <Link
                href="/clientes"
                className={cn(
                  buttonVariants({ variant: "outline" }),
                  "min-h-11",
                )}
              >
                Limpiar
              </Link>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          className="text-sm text-muted-foreground"
          data-testid="resumen-clientes"
          role="status"
          aria-live="polite"
        >
          {textoResumen(clientes.length, busqueda)}
          {hayBusqueda ? (
            <>
              {" "}
              para <span className="font-medium break-words">“{busqueda}”</span>
            </>
          ) : null}
        </p>
      </div>

      {clientes.length === 0 ? (
        <Card
          className="border-dashed border-border bg-background/70"
          data-testid="clientes-vacio"
        >
          <CardHeader>
            <CardTitle>
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Users className="size-4 shrink-0" aria-hidden="true" />
                {hayBusqueda
                  ? "No encontramos clientes con ese dato"
                  : "Aún no tienes clientes"}
              </h2>
            </CardTitle>
            <CardDescription>
              {hayBusqueda
                ? "Prueba con otro nombre o con parte del teléfono. También puedes limpiar la búsqueda para ver a todos tus clientes."
                : "Los clientes aparecen aquí cuando alguien reserva una cita desde tu página pública."}
            </CardDescription>
          </CardHeader>
          {hayBusqueda ? (
            <CardContent>
              <Link
                href="/clientes"
                className={cn(
                  buttonVariants({ variant: "outline" }),
                  "min-h-11",
                )}
              >
                Ver todos los clientes
              </Link>
            </CardContent>
          ) : null}
        </Card>
      ) : (
        <ul
          aria-label="Clientes del negocio"
          className="grid gap-3"
          data-testid="lista-clientes"
        >
          {clientes.map((cliente) => (
            <li key={cliente.id} data-testid="cliente">
              <Card>
                <CardHeader className="gap-2">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold break-words">
                        {cliente.nombre}
                      </h2>
                      <p className="mt-1 text-sm break-words text-muted-foreground">
                        {formatearTelefonoCliente(cliente.telefono)}
                      </p>
                      {cliente.correo ? (
                        <p className="text-sm break-all text-muted-foreground">
                          {cliente.correo}
                        </p>
                      ) : null}
                    </div>
                    <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                      {textoCantidadCitas(cliente.totalCitas)}
                    </span>
                  </div>
                </CardHeader>
                <CardContent>
                  <Link
                    href={`/clientes/${cliente.id}`}
                    aria-label={`Ver historial de ${cliente.nombre}`}
                    className={cn(
                      buttonVariants({ variant: "outline" }),
                      "min-h-11",
                    )}
                  >
                    Ver historial
                  </Link>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
