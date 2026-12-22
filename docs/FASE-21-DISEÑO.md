# Fase 21 - Diseño: landing, precios y guía de inicio

- `src/app/(marketing)/`: landing y `/precios`, estáticas y sin JavaScript propio. El día de agenda de la portada es un ejemplo y así se rotula.
- Los precios (`src/config/precios.ts`) son los «sugeridos» del documento de producto. La página dice que son los previstos y que los planes pagos aún no se contratan en línea. La tarifa definitiva se fija en la Fase 19. No se anuncia la prueba de 14 días porque aún no existe.
- Guía de inicio (`src/features/activacion/`): aparece en `/agenda` solo para el dueño, con 4 pasos calculados en la base: servicio activo, profesional con servicio, profesional con horario y primera cita. Desaparece al completarlos. No guarda estado.
- `not-found.tsx` y `error.tsx` explican qué hacer; el panel conserva su navegación si falla una sección. `robots.txt` excluye panel, API y enlaces personales de citas.
- No se usa `PageTransition`: el plan la deja como opcional.

## Lighthouse móvil

Medido el 22 de diciembre de 2026 con Lighthouse 13.9.1 sobre `next start` en el equipo local y la base remota de desarrollo:

| Página             | Rendimiento | Accesibilidad | Buenas prácticas |
| ------------------ | ----------- | ------------- | ---------------- |
| `/`                | 100         | 100           | 100              |
| `/precios`         | 100         | 100           | 100              |
| `/[slug]`          | 100         | 100           | 100              |
| `/[slug]/reservar` | 100         | 100           | 100              |

Conviene repetirlo contra el despliegue real, porque la red local no representa la de un celular.
