import type { Metadata } from "next";
import Link from "next/link";
import { DIAS_PARA_BORRAR } from "@/config/legal";
import {
  DatosResponsable,
  DocumentoLegal,
} from "@/features/legal/components/DocumentoLegal";

export const metadata: Metadata = {
  title: "Términos de uso · TurnoYa",
  description: "Condiciones para usar TurnoYa en tu negocio.",
};

export default function TerminosPage() {
  return (
    <DocumentoLegal titulo="Términos de uso">
      <p>
        Aplican a quien crea una cuenta para administrar un negocio en TurnoYa.
      </p>

      <h2>Quién presta el servicio</h2>
      <DatosResponsable />

      <h2>Qué ofrece TurnoYa</h2>
      <p>
        Una página de reservas, una agenda y recordatorios para tus clientes. El
        servicio que reservan lo prestas tú: sus precios, su calidad y su
        cumplimiento son tu responsabilidad.
      </p>

      <h2>Tu cuenta</h2>
      <ul>
        <li>Los datos que registres deben ser reales y tuyos.</li>
        <li>Cuida tu contraseña y retira a quien deje tu equipo.</li>
        <li>
          No uses TurnoYa para enviar mensajes que tus clientes no pidieron ni
          para actividades ilegales.
        </li>
      </ul>

      <h2>Los datos de tus clientes</h2>
      <p>
        Eres responsable de esos datos ante tus clientes. Debes usarlos solo
        para atenderlos y eliminarlos cuando te lo pidan. TurnoYa los trata por
        encargo tuyo, como dice la{" "}
        <Link href="/privacidad">política de privacidad</Link>.
      </p>

      <h2>Planes</h2>
      <p>
        El plan Gratis no tiene costo y tiene límites que ves en{" "}
        <Link href="/precios">Precios</Link>. Básico y Pro se pueden probar 14
        días sin tarjeta, una vez por negocio.
      </p>
      <p>
        Los planes pagos se cobran por mes adelantado con tarjeta, a través de
        Wompi, y se renuevan hasta que los canceles en Ajustes. Al cancelar
        conservas el plan hasta la fecha ya pagada. Si un cobro falla, lo
        intentamos una vez al día durante 5 días y luego pasas a Gratis sin
        perder tus datos.
      </p>

      <h2>Disponibilidad</h2>
      <p>
        El servicio puede tener interrupciones. Un recordatorio puede no llegar
        si falla el correo o WhatsApp.
      </p>

      <h2>Dejar de usar TurnoYa</h2>
      <p>
        Puedes eliminar tu negocio desde Ajustes. Tu página se cierra en ese
        momento y los datos se borran {DIAS_PARA_BORRAR} días después.
      </p>
    </DocumentoLegal>
  );
}
