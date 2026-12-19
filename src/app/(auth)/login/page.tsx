import { Suspense } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { LoginForm } from "@/features/auth/components/LoginForm";
import { rutaInternaSegura } from "@/lib/validaciones";

type ParametrosBusqueda = Record<string, string | string[] | undefined>;

function CargandoAcceso() {
  return (
    <Card className="w-full" aria-busy="true">
      <CardHeader>
        <div className="h-6 w-36 rounded bg-muted" />
        <div className="h-4 w-56 rounded bg-muted" />
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground" role="status">
          Cargando inicio de sesión…
        </p>
      </CardContent>
    </Card>
  );
}

async function ContenidoLogin({
  searchParams,
}: {
  searchParams: Promise<ParametrosBusqueda>;
}) {
  const parametros = await searchParams;
  const siguiente = rutaInternaSegura(
    typeof parametros.next === "string" ? parametros.next : undefined,
    "/onboarding",
  );
  const codigoError =
    typeof parametros.error === "string" ? parametros.error : undefined;
  const mensajeInicial =
    codigoError === "enlace-invalido"
      ? "El enlace no es válido o venció. Inicia sesión o solicita uno nuevo."
      : undefined;
  const googleHabilitado = process.env.GOOGLE_AUTH_ENABLED === "true";

  return (
    <LoginForm
      siguiente={siguiente}
      mensajeInicial={mensajeInicial}
      googleHabilitado={googleHabilitado}
    />
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<ParametrosBusqueda>;
}) {
  return (
    <Suspense fallback={<CargandoAcceso />}>
      <ContenidoLogin searchParams={searchParams} />
    </Suspense>
  );
}
