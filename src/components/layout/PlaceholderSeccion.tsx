import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface PlaceholderSeccionProps {
  titulo: string;
  descripcion: string;
}

export function PlaceholderSeccion({
  titulo,
  descripcion,
}: PlaceholderSeccionProps) {
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{descripcion}</p>
      </div>

      <Card className="border-dashed border-border bg-background/70">
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Sección en preparación</h2>
          </CardTitle>
          <CardDescription>
            Esta parte del panel se habilitará en una próxima fase. Tu sesión y
            tu negocio ya están protegidos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Por ahora puedes navegar entre las secciones desde el menú.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
