import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import MarketingLayout from "@/app/(marketing)/layout";
import Inicio from "@/app/(marketing)/page";

test("la página inicial se renderiza en servidor y muestra el nombre del producto", () => {
  const html = renderToStaticMarkup(
    createElement(MarketingLayout, null, createElement(Inicio)),
  );
  expect(html).toContain("<main");
  expect(html.replace(/<[^>]+>/g, "")).toContain("TurnoYa");
});
