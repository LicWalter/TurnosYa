import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { obtenerUsuarioActual } from "@/features/auth/queries";
import { OnboardingForm } from "@/features/negocio/components/OnboardingForm";
import { obtenerContextoNegocio } from "@/features/negocio/queries";

function CargandoOnboarding() {
  return (
    <Card className="w-full" aria-busy="true">
      <CardHeader>
        <div className="h-6 w-48 rounded bg-muted" />
        <div className="h-4 w-64 rounded bg-muted" />
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground" role="status">
          Cargando configuración…
        </p>
      </CardContent>
    </Card>
  );
}

async function ContenidoOnboarding() {
  const usuario = await obtenerUsuarioActual();
  if (!usuario) {
    redirect("/login?next=/onboarding");
  }

  const contexto = await obtenerContextoNegocio(usuario.id);
  if (contexto) {
    redirect("/agenda");
  }

  return (
    <OnboardingForm
      nombreUsuario={usuario.nombre}
      correoUsuario={usuario.email}
    />
  );
}

export default function OnboardingPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-[#f5faf7] px-4 py-8 text-[#113e37] sm:justify-center sm:px-6">
      <header className="mb-6 w-full max-w-md text-center">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-lg px-2 text-2xl font-bold tracking-[-0.04em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087c60]"
        >
          Turno<span className="text-[#087c60]">Ya</span>
        </Link>
        <p className="mt-1 text-sm text-[#41635b]">
          Un paso más para abrir tu agenda
        </p>
      </header>
      <main className="flex w-full max-w-md flex-col">
        <Suspense fallback={<CargandoOnboarding />}>
          <ContenidoOnboarding />
        </Suspense>
      </main>
    </div>
  );
}
