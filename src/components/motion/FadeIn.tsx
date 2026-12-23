"use client";

import { useEffect, type ReactNode } from "react";
import { motion, useAnimationControls } from "motion/react";
import { usePreferenciaMovimiento } from "./usePreferenciaMovimiento";

interface FadeInProps {
  children: ReactNode;
  className?: string;
  retraso?: number;
  testId?: string;
}

/**
 * Entrada suave reutilizable. El HTML del servidor ya es visible (sin estilos
 * ocultos), de modo que el contenido nunca depende de JavaScript. Con
 * `prefers-reduced-motion: reduce` no se ejecuta ninguna animacion y el
 * contenedor queda marcado con `data-motion="reducida"` para poder probarlo.
 */
export function FadeIn({
  children,
  className,
  retraso = 0,
  testId,
}: FadeInProps) {
  const controls = useAnimationControls();
  const preferencia = usePreferenciaMovimiento();

  useEffect(() => {
    if (preferencia !== "completa") {
      return;
    }
    let cancelado = false;
    const animar = async () => {
      controls.set({ opacity: 0, y: 8 });
      if (cancelado) {
        return;
      }
      await controls.start({
        opacity: 1,
        y: 0,
        transition: { duration: 0.22, delay: retraso, ease: "easeOut" },
      });
    };
    void animar();
    return () => {
      cancelado = true;
    };
  }, [controls, preferencia, retraso]);

  return (
    <motion.div
      className={className}
      animate={controls}
      data-motion={preferencia}
      data-testid={testId}
      suppressHydrationWarning
    >
      {children}
    </motion.div>
  );
}
