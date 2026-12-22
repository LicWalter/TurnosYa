import type { Metadata } from "next";
import { DiaDeEjemplo } from "@/features/marketing/components/DiaDeEjemplo";
import { EnlaceAccion } from "@/features/marketing/components/EnlaceAccion";

export const metadata: Metadata = {
  title: "TurnoYa: agenda de citas para tu negocio",
  description:
    "Comparte un enlace, recibe reservas a cualquier hora y recuérdale a cada cliente su cita. Para barberías, salones y consultorios en Colombia.",
};

const PASOS = [
  {
    titulo: "Pones tus servicios y horarios",
    texto: "Nombre, duración y precio de cada servicio, y cuándo atiendes.",
  },
  {
    titulo: "Compartes tu enlace",
    texto: "En tu estado de WhatsApp, en Instagram o en la puerta del local.",
  },
  {
    titulo: "Tus clientes eligen su hora",
    texto: "Sin crear cuenta. La cita aparece de una vez en tu agenda.",
  },
];

const DETALLES = [
  {
    titulo: "Nadie se cruza",
    texto:
      "Dos personas no pueden reservar la misma hora con el mismo profesional, aunque lo intenten a la vez.",
  },
  {
    titulo: "Cada cliente recibe su recordatorio",
    texto:
      "Un día antes y dos horas antes, al correo que dejó. En los planes pagos, por WhatsApp.",
  },
  {
    titulo: "Las cancelaciones no te dejan huecos",
    texto:
      "El cliente cancela o cambia la hora desde su enlace y ese espacio vuelve a quedar disponible.",
  },
  {
    titulo: "Cada quien ve lo suyo",
    texto:
      "Tu equipo entra con su propia cuenta y solo ve sus citas. Los datos de los clientes quedan contigo.",
  },
];

export default function LandingPage() {
  return (
    <>
      <section className="grid items-center gap-10 pt-8 pb-16 lg:grid-cols-2 lg:pt-16">
        <div>
          <h1 className="text-4xl font-bold tracking-[-0.03em] text-balance sm:text-5xl">
            Tus clientes reservan solos. Tú atiendes.
          </h1>
          <p className="mt-4 max-w-prose text-lg text-[#41635b]">
            TurnoYa le da a tu negocio una página para reservar citas y una
            agenda que se llena sin contestar mensajes.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <EnlaceAccion href="/registro">
              Crear mi negocio gratis
            </EnlaceAccion>
            <EnlaceAccion href="/precios" secundario>
              Ver precios
            </EnlaceAccion>
          </div>
        </div>
        <DiaDeEjemplo />
      </section>

      <section className="border-t border-[#d3e5dc] py-12">
        <h2 className="text-2xl font-bold tracking-tight">Cómo empiezas</h2>
        <ol className="mt-6 grid gap-6 md:grid-cols-3">
          {PASOS.map((paso, indice) => (
            <li key={paso.titulo} className="flex gap-3">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#57dcb0] font-semibold"
              >
                {indice + 1}
              </span>
              <div>
                <h3 className="font-semibold">{paso.titulo}</h3>
                <p className="mt-1 text-[#41635b]">{paso.texto}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-[#d3e5dc] py-12">
        <h2 className="text-2xl font-bold tracking-tight">
          Lo que deja de quitarte tiempo
        </h2>
        <dl className="mt-6 grid gap-x-10 gap-y-6 md:grid-cols-2">
          {DETALLES.map((detalle) => (
            <div key={detalle.titulo}>
              <dt className="font-semibold">{detalle.titulo}</dt>
              <dd className="mt-1 text-[#41635b]">{detalle.texto}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="rounded-2xl bg-[#ffda76] p-6 sm:p-10">
        <h2 className="text-2xl font-bold tracking-tight">
          Empieza con el plan Gratis
        </h2>
        <p className="mt-2 max-w-prose">
          Un profesional y 30 citas al mes. No te pedimos tarjeta.
        </p>
        <div className="mt-5">
          <EnlaceAccion href="/registro">Crear mi negocio</EnlaceAccion>
        </div>
      </section>
    </>
  );
}
