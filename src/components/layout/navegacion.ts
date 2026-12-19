import {
  BarChart3,
  CalendarDays,
  Scissors,
  Settings,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface ItemNavegacion {
  href: string;
  etiqueta: string;
  icono: LucideIcon;
}

export const NAVEGACION_PRINCIPAL: readonly ItemNavegacion[] = [
  { href: "/agenda", etiqueta: "Agenda", icono: CalendarDays },
  { href: "/clientes", etiqueta: "Clientes", icono: Users },
  { href: "/servicios", etiqueta: "Servicios", icono: Scissors },
];

export const NAVEGACION_SECUNDARIA: readonly ItemNavegacion[] = [
  { href: "/equipo", etiqueta: "Equipo", icono: UserRound },
  { href: "/reportes", etiqueta: "Reportes", icono: BarChart3 },
  { href: "/ajustes", etiqueta: "Ajustes", icono: Settings },
];

export const NAVEGACION_TOTAL: readonly ItemNavegacion[] = [
  ...NAVEGACION_PRINCIPAL,
  ...NAVEGACION_SECUNDARIA,
];

export function esRutaActiva(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
