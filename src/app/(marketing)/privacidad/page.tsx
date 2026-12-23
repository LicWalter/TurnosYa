import type { Metadata } from "next";
import { DIAS_PARA_BORRAR } from "@/config/legal";
import {
  DatosResponsable,
  DocumentoLegal,
} from "@/features/legal/components/DocumentoLegal";

export const metadata: Metadata = {
  title: "Política de privacidad · TurnoYa",
  description:
    "Qué datos guarda TurnoYa, para qué se usan y cómo pedir que se eliminen.",
};

export default function PrivacidadPage() {
  return (
    <DocumentoLegal titulo="Política de privacidad">
      <p>
        Explica cómo se tratan los datos personales en TurnoYa, según la Ley
        1581 de 2012 de Colombia.
      </p>

      <h2>Quién responde por los datos</h2>
      <p>
        Cuando reservas una cita, el negocio donde reservas es el responsable de
        tus datos y TurnoYa los trata por encargo suyo. Cuando creas una cuenta
        para tu negocio, el responsable de los datos de tu cuenta es TurnoYa.
      </p>
      <DatosResponsable />

      <h2>Qué datos se guardan</h2>
      <ul>
        <li>
          De quien reserva: nombre, teléfono, correo si lo escribe, sus citas y
          qué autorizó. El negocio puede agregar notas sobre su atención.
        </li>
        <li>
          De quien tiene cuenta: nombre, correo, negocio al que pertenece y su
          horario de atención.
        </li>
        <li>
          Al reservar o cambiar una cita se guarda un código derivado de la
          dirección IP, no la dirección, para frenar intentos abusivos.
        </li>
      </ul>

      <h2>Para qué se usan</h2>
      <ul>
        <li>Crear, cambiar y cancelar citas.</li>
        <li>
          Enviar la confirmación y los recordatorios por correo, o por WhatsApp
          si lo autorizaste.
        </li>
        <li>
          Mostrar al negocio su agenda, el historial de sus clientes y sus
          reportes.
        </li>
      </ul>
      <p>No se venden ni se usan para publicidad.</p>

      <h2>Con quién se comparten</h2>
      <p>
        Con el negocio donde reservas y con los proveedores que hacen funcionar
        el servicio: Supabase (base de datos y cuentas), Vercel (alojamiento),
        Resend (correo), Meta (WhatsApp) y Wompi (pagos de los negocios; TurnoYa
        no recibe el número de la tarjeta). Si el dueño activa los avisos, los
        entrega cifrados el servicio de su navegador (Google, Apple, Mozilla o
        Microsoft), sin datos del cliente. Sentry recibe los fallos de la
        aplicación sin datos personales. Si el dueño lo acepta, PostHog cuenta
        qué secciones del panel usa, sin su nombre. Pueden procesar datos fuera
        de Colombia.
      </p>

      <h2>Tus derechos</h2>
      <p>
        Puedes conocer, actualizar y corregir tus datos, pedir prueba de tu
        autorización, retirarla y pedir que se eliminen. Si reservaste una cita,
        pídeselo al negocio: puede eliminar tus datos desde su panel. También
        puedes presentar una queja ante la Superintendencia de Industria y
        Comercio.
      </p>

      <h2>Cuánto tiempo se guardan</h2>
      <ul>
        <li>
          Los datos de un cliente, mientras el negocio use TurnoYa o hasta que
          pida eliminarlos. Al hacerlo se borran su nombre, teléfono, correo y
          notas; las citas quedan sin nombre para conservar las cuentas del
          negocio.
        </li>
        <li>
          Los de un negocio que pide su eliminación, {DIAS_PARA_BORRAR} días.
          Durante ese plazo el dueño puede arrepentirse. Después se borran.
        </li>
        <li>
          La agenda del día se guarda también en el dispositivo de quien usa el
          panel, para verla sin internet. Se borra al cerrar sesión.
        </li>
      </ul>
    </DocumentoLegal>
  );
}
