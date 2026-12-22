import { z } from "zod";

export const COLOR_MARCA_POR_DEFECTO = "#087c60";

export const esquemaColorMarca = z.object({
  color: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/, { error: "Elige un color válido." })
    .nullable(),
});

function luminancia(color: string): number {
  const [r, g, b] = [1, 3, 5].map((inicio) => {
    const canal = Number.parseInt(color.slice(inicio, inicio + 2), 16) / 255;
    return canal <= 0.04045 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Texto blanco o negro, el que más contraste tenga sobre el color elegido. */
export function textoSobreColor(color: string): "#ffffff" | "#000000" {
  const l = luminancia(color);
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? "#ffffff" : "#000000";
}
