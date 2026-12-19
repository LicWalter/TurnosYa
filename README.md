# TurnoYa

Agenda de citas y recordatorios para negocios de servicios en Colombia.
La Fase 1 incluye la página base en español y las herramientas de desarrollo.
La página funciona sin credenciales, red externa ni conexión a PostgreSQL.

## Desarrollo local

Entorno verificado con Node.js 26.13.1 y npm 11.20.0. Usa npm y conserva
`package-lock.json` para reproducir las versiones del proyecto.

```sh
npm ci
npm run dev
```

Abre [localhost:3000](http://localhost:3000). El diseño se verifica desde
360 px de ancho.

## Comandos

| Comando                | Función                                                          |
| ---------------------- | ---------------------------------------------------------------- |
| `npm run dev`          | Inicia Next.js en desarrollo.                                    |
| `npm run lint`         | Revisa el código con ESLint.                                     |
| `npm run typecheck`    | Genera los tipos de rutas de Next.js y comprueba TypeScript.     |
| `npm test`             | Ejecuta las pruebas unitarias una vez, sin red ni base de datos. |
| `npm run test:watch`   | Repite las pruebas al cambiar archivos.                          |
| `npm run format`       | Aplica Prettier.                                                 |
| `npm run format:check` | Comprueba el formato sin escribir archivos.                      |
| `npm run build`        | Genera la compilación de producción.                             |
| `npm start`            | Sirve la compilación de producción.                              |

## Estructura

- `src/app/` contiene las rutas, el diseño raíz y los estilos de Tailwind.
- `src/components/ui/` queda reservado para los componentes de shadcn/ui.
- `src/config/`, `src/features/` y `src/lib/` separan configuración, módulos de producto y utilidades.
- `tests/unit/` contiene pruebas de Vitest. La prueba inicial renderiza la página en el servidor.

## Entorno

`.env.example` contiene solo nombres. Mantén los valores reales en
`.env.local`, excluido de Git. Verifica la exclusión con
`git check-ignore -v .env.local` antes de escribir valores locales.
Solo la URL pública y la clave publicable de Supabase usan el prefijo
`NEXT_PUBLIC_`. Las credenciales de administración y las conexiones de
base de datos son exclusivas del servidor.

Las migraciones, los roles, las pruebas de aislamiento y los scripts de
base de datos se incorporarán en la Fase 2. Consulta
[el plan](PLAN-IMPLEMENTACION.md) y [las reglas del proyecto](AGENTS.md)
antes de empezar una fase.
