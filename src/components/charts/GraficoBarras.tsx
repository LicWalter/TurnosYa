"use client";

import { useState, type KeyboardEvent } from "react";
import { motion } from "motion/react";
import { usePreferenciaMovimiento } from "@/components/motion/usePreferenciaMovimiento";
import { cn } from "@/lib/utils";

export interface BarraGrafico {
  clave: string;
  /** Etiqueta corta del eje. */
  corta: string;
  /** Etiqueta completa de la lectura y la tabla. */
  larga: string;
  valor: number;
  texto: string;
}

interface GraficoBarrasProps {
  titulo: string;
  columnaCategoria: string;
  columnaValor: string;
  barras: readonly BarraGrafico[];
  tope: number;
  textoTope: string;
}

/**
 * Barras de una sola serie. Cada columna completa es zona de contacto; con
 * teclado se recorre con las flechas. La tabla repite todos los valores.
 */
export function GraficoBarras({
  titulo,
  columnaCategoria,
  columnaValor,
  barras,
  tope,
  textoTope,
}: GraficoBarrasProps) {
  const [activa, setActiva] = useState<number | null>(null);
  const preferencia = usePreferenciaMovimiento();
  const seleccion = activa === null ? undefined : barras[activa];
  const marcas = new Set([
    0,
    Math.floor((barras.length - 1) / 2),
    barras.length - 1,
  ]);

  function alPresionar(evento: KeyboardEvent) {
    const destinos: Record<string, number> = {
      ArrowRight: Math.min((activa ?? -1) + 1, barras.length - 1),
      ArrowLeft: Math.max((activa ?? barras.length) - 1, 0),
      Home: 0,
      End: barras.length - 1,
    };
    if (Object.hasOwn(destinos, evento.key)) {
      evento.preventDefault();
      setActiva(destinos[evento.key]);
    }
  }

  return (
    <div className="grid gap-2">
      <p aria-live="polite" className="min-h-6 text-sm">
        {seleccion ? (
          <>
            <strong className="font-semibold">{seleccion.texto}</strong>{" "}
            <span className="text-muted-foreground">{seleccion.larga}</span>
          </>
        ) : (
          <span className="text-muted-foreground">
            Toca una barra para ver su valor.
          </span>
        )}
      </p>
      <div
        role="group"
        aria-label={`${titulo}. Usa las flechas para recorrer las barras.`}
        tabIndex={0}
        onKeyDown={alPresionar}
        onPointerLeave={(evento) => {
          if (evento.pointerType === "mouse") {
            setActiva(null);
          }
        }}
        className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <p className="border-b border-border pb-1 text-right text-xs text-muted-foreground tabular-nums">
          {textoTope}
        </p>
        <div className="flex h-40 items-end border-b border-border">
          {barras.map((barra, indice) => (
            <div
              key={barra.clave}
              data-testid="barra"
              onPointerEnter={() => setActiva(indice)}
              onPointerDown={() => setActiva(indice)}
              className={cn(
                "flex h-full min-w-0 flex-1 items-end justify-center px-px",
                activa === indice && "bg-muted",
              )}
            >
              {barra.valor > 0 ? (
                <motion.div
                  key={preferencia}
                  initial={preferencia === "completa" ? { scaleY: 0 } : false}
                  animate={{ scaleY: 1 }}
                  transition={{
                    duration: 0.3,
                    delay: Math.min(indice * 0.012, 0.35),
                    ease: "easeOut",
                  }}
                  className="w-full max-w-6 origin-bottom rounded-t bg-[#087c60]"
                  style={{
                    height: `${Math.max(1, (barra.valor / tope) * 100)}%`,
                  }}
                />
              ) : null}
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          {barras
            .filter((_, indice) => marcas.has(indice))
            .map((barra) => (
              <span key={barra.clave}>{barra.corta}</span>
            ))}
        </div>
      </div>
      <details className="text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-4">
          Ver como tabla
        </summary>
        <table className="w-full">
          <caption className="sr-only">{titulo}</caption>
          <thead>
            <tr className="border-b border-border text-left">
              <th scope="col" className="py-2 font-medium">
                {columnaCategoria}
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                {columnaValor}
              </th>
            </tr>
          </thead>
          <tbody>
            {barras.map((barra) => (
              <tr key={barra.clave} className="border-b border-border">
                <th scope="row" className="py-2 text-left font-normal">
                  {barra.larga}
                </th>
                <td className="py-2 text-right tabular-nums">{barra.texto}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
