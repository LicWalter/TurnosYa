import { describe, expect, it } from "vitest";
import { construirCriterioBusquedaClientes } from "@/features/clientes/busqueda";
import {
  formatearTelefonoCliente,
  precioVisibleCitaHistorial,
  textoCantidadCitas,
} from "@/features/clientes/formato";
import {
  BUSQUEDA_CLIENTE_MAX,
  NOTAS_CLIENTE_MAX,
  esquemaBusquedaClientes,
  esquemaFormularioNotas,
  esquemaNotasCliente,
} from "@/features/clientes/schemas";

const ID_VALIDO = "11111111-1111-4111-8111-111111111111";

describe("búsqueda de clientes", () => {
  it("recorta y limita el texto de búsqueda", () => {
    const resultado = esquemaBusquedaClientes.safeParse({
      q: "  Ana María  ",
    });
    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.q).toBe("Ana María");
    }

    expect(esquemaBusquedaClientes.safeParse({}).success).toBe(true);
    expect(
      esquemaBusquedaClientes.safeParse({ q: "a".repeat(BUSQUEDA_CLIENTE_MAX) })
        .success,
    ).toBe(true);
    expect(
      esquemaBusquedaClientes.safeParse({
        q: "a".repeat(BUSQUEDA_CLIENTE_MAX + 1),
      }).success,
    ).toBe(false);
  });

  it("devuelve un criterio vacío cuando no hay texto", () => {
    expect(construirCriterioBusquedaClientes("")).toEqual({
      texto: "",
      patronNombre: null,
      patronTelefono: null,
    });
    expect(construirCriterioBusquedaClientes("   ")).toEqual({
      texto: "",
      patronNombre: null,
      patronTelefono: null,
    });
    expect(construirCriterioBusquedaClientes(undefined)).toEqual({
      texto: "",
      patronNombre: null,
      patronTelefono: null,
    });
  });

  it("busca por nombre y escapa comodines de LIKE", () => {
    expect(construirCriterioBusquedaClientes("  Ana   María ")).toEqual({
      texto: "Ana María",
      patronNombre: "%Ana María%",
      patronTelefono: null,
    });
    expect(construirCriterioBusquedaClientes("100%_x\\y")).toEqual({
      texto: "100%_x\\y",
      patronNombre: "%100\\%\\_x\\\\y%",
      patronTelefono: null,
    });
  });

  it("normaliza un teléfono completo a E.164 colombiano", () => {
    for (const entrada of [
      "300 123 4567",
      "(300) 123-4567",
      "+57 300 123 4567",
      "573001234567",
    ]) {
      const criterio = construirCriterioBusquedaClientes(entrada);
      expect(criterio.patronTelefono).toBe("%+573001234567%");
    }
  });

  it("busca dígitos parciales en el teléfono y evita consultas demasiado amplias", () => {
    expect(construirCriterioBusquedaClientes("300-123").patronTelefono).toBe(
      "%300123%",
    );
    expect(construirCriterioBusquedaClientes("30").patronTelefono).toBeNull();
    expect(
      construirCriterioBusquedaClientes("Calle 10").patronTelefono,
    ).toBeNull();
    expect(construirCriterioBusquedaClientes("Calle 10").patronNombre).toBe(
      "%Calle 10%",
    );
  });
});

describe("notas de cliente", () => {
  it("acepta notas recortadas y permite dejarlas vacías", () => {
    const resultado = esquemaNotasCliente.safeParse({
      id: ID_VALIDO,
      notas: "  Prefiere la tarde  ",
    });
    expect(resultado.success).toBe(true);
    if (resultado.success) {
      expect(resultado.data.notas).toBe("Prefiere la tarde");
    }

    const vacia = esquemaFormularioNotas.safeParse({ notas: "   " });
    expect(vacia.success).toBe(true);
    if (vacia.success) {
      expect(vacia.data.notas).toBe("");
    }
  });

  it("rechaza notas demasiado largas y un id inválido", () => {
    expect(
      esquemaNotasCliente.safeParse({
        id: ID_VALIDO,
        notas: "n".repeat(NOTAS_CLIENTE_MAX),
      }).success,
    ).toBe(true);
    expect(
      esquemaNotasCliente.safeParse({
        id: ID_VALIDO,
        notas: "n".repeat(NOTAS_CLIENTE_MAX + 1),
      }).success,
    ).toBe(false);
    expect(
      esquemaNotasCliente.safeParse({ id: "no-es-uuid", notas: "Hola" })
        .success,
    ).toBe(false);
  });
});

describe("formato de clientes", () => {
  it("presenta teléfonos colombianos legibles y conserva otros valores", () => {
    expect(formatearTelefonoCliente("+573001234567")).toBe("+57 300 123 4567");
    expect(formatearTelefonoCliente("3001234567")).toBe("3001234567");
  });

  it("describe la cantidad de citas en singular y plural", () => {
    expect(textoCantidadCitas(0)).toBe("Sin citas aún");
    expect(textoCantidadCitas(1)).toBe("1 cita");
    expect(textoCantidadCitas(5)).toBe("5 citas");
  });

  it("usa el precio final solo cuando la cita fue atendida", () => {
    const atendida = precioVisibleCitaHistorial({
      estado: "atendida",
      precioCentavos: 5000000,
      precioFinalCentavos: 4500000,
    });
    expect(atendida.etiqueta).toBe("Precio final");
    expect(atendida.valor).toContain("45.000");

    const confirmada = precioVisibleCitaHistorial({
      estado: "confirmada",
      precioCentavos: 5000000,
      precioFinalCentavos: 4500000,
    });
    expect(confirmada.etiqueta).toBe("Precio");
    expect(confirmada.valor).toContain("50.000");
  });
});
