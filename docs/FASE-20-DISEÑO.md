# Fase 20 - Diseño: reportes

`/reportes` es solo del dueño con plan Pro vigente. `obtenerReporte` (`src/features/reportes/queries.ts`) comprueba rol y plan en servidor y consulta con `conUsuario`, de modo que la RLS repite el límite por negocio. El `staff` va a `/agenda`; en Gratis y Básico se muestra un aviso con enlace a los planes y no se consultan citas.

## Reglas

- Una cita cuenta en el periodo de su `inicio`, en hora de Colombia. La semana va de lunes a domingo.
- Ingresos: solo citas `atendida` con `precio_final_centavos`. Una atendida sin precio final cuenta como atendida y suma 0.
- Inasistencia: `no_asistio / (atendida + no_asistio)`. Canceladas y confirmadas quedan fuera. Sin citas cerradas no se muestra una tasa.
- Clientes frecuentes: los 5 con más citas atendidas; el desempate es por ingresos.
- Servicios: se agrupan por servicio y muestran el nombre guardado en la primera cita del periodo.
- Periodos: esta semana, este mes, mes anterior y últimos 90 días. Hasta 31 días se agrupa por día; 90 días, por semanas contadas desde el primer día.

El cálculo está en `agregarReporte`, una función pura sin reloj propio.

## Gráfico

`src/components/charts/GraficoBarras.tsx` usa HTML, CSS y `motion`, sin librería. Es una sola serie en el verde de marca. Cada columna completa responde al toque y las flechas recorren las barras; una tabla repite todos los valores. Se carga en un fragmento aparte y respeta `prefers-reduced-motion`.
