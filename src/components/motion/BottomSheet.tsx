"use client";

import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface BottomSheetProps {
  abierto: boolean;
  onCerrar: () => void;
  titulo: string;
  descripcion?: string;
  children: ReactNode;
}

/**
 * Hoja inferior reutilizable para acciones en movil. Se apoya en el Sheet de
 * shadcn/Base UI y ocupa el ancho completo con desplazamiento interno si el
 * contenido es alto.
 */
export function BottomSheet({
  abierto,
  onCerrar,
  titulo,
  descripcion,
  children,
}: BottomSheetProps) {
  return (
    <Sheet
      open={abierto}
      onOpenChange={(estaAbierto) => {
        if (!estaAbierto) {
          onCerrar();
        }
      }}
    >
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-2xl pb-[env(safe-area-inset-bottom)] motion-reduce:transition-none"
      >
        <SheetHeader>
          <SheetTitle>{titulo}</SheetTitle>
          {descripcion ? (
            <SheetDescription>{descripcion}</SheetDescription>
          ) : null}
        </SheetHeader>
        <div className="px-4 pb-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
