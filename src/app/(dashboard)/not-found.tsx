import { MensajeNoEncontrada } from "@/components/layout/MensajeNoEncontrada";

/** El panel ya aporta el `<main>`. */
export default function NoEncontradaPanel() {
  return (
    <div className="mx-auto max-w-md py-12">
      <MensajeNoEncontrada />
    </div>
  );
}
