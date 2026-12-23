"use client";

import { useEffect, type ReactNode } from "react";
import { motion, useAnimationControls } from "motion/react";
import { usePreferenciaMovimiento } from "./usePreferenciaMovimiento";

interface StaggerListProps {
  children: ReactNode;
  className?: string;
  etiqueta?: string;
  testId?: string;
}

/**
 * Contenedor de lista para animaciones escalonadas. La animacion real vive en
 * cada `StaggerItem` para que el HTML inicial sea visible sin JavaScript.
 */
export function StaggerList({
  children,
  className,
  etiqueta,
  testId,
}: StaggerListProps) {
  return (
    <div
      role="list"
      aria-label={etiqueta}
      data-testid={testId}
      className={className}
    >
      {children}
    </div>
  );
}

interface StaggerItemProps {
  children: ReactNode;
  className?: string;
  indice?: number;
  testId?: string;
}

/**
 * Elemento de una lista escalonada. Respeta `prefers-reduced-motion`: con la
 * preferencia activa se muestra de inmediato sin animacion.
 */
export function StaggerItem({
  children,
  className,
  indice = 0,
  testId,
}: StaggerItemProps) {
  const controls = useAnimationControls();
  const preferencia = usePreferenciaMovimiento();

  useEffect(() => {
    if (preferencia !== "completa") {
      return;
    }
    let cancelado = false;
    const animar = async () => {
      controls.set({ opacity: 0, y: 6 });
      if (cancelado) {
        return;
      }
      await controls.start({
        opacity: 1,
        y: 0,
        transition: {
          duration: 0.18,
          delay: Math.min(indice, 8) * 0.035,
          ease: "easeOut",
        },
      });
    };
    void animar();
    return () => {
      cancelado = true;
    };
  }, [controls, indice, preferencia]);

  return (
    <motion.div
      role="listitem"
      className={className}
      data-testid={testId}
      animate={controls}
      data-motion={preferencia}
      suppressHydrationWarning
    >
      {children}
    </motion.div>
  );
}
