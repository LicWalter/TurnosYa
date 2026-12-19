export interface DatosErrorBd {
  code?: string;
  message?: string;
  constraint?: string;
}

/**
 * Extrae codigo SQLSTATE, mensaje y restriccion recorriendo la cadena de
 * `cause` (Drizzle envuelve el error original de postgres.js). Cuando un nivel
 * profundo trae su propio mensaje o codigo, se prefiere ese valor porque es
 * el error real de Postgres y no el envoltorio "Failed query".
 */
export function leerErrorBd(error: unknown): DatosErrorBd {
  let actual: unknown = error;
  const datos: DatosErrorBd = {};

  for (let nivel = 0; nivel < 8 && actual; nivel += 1) {
    const registro = actual as {
      code?: unknown;
      message?: unknown;
      constraint?: unknown;
      constraint_name?: unknown;
      cause?: unknown;
    };
    if (typeof registro.code === "string" && registro.code.length > 0) {
      datos.code = registro.code;
    }
    if (typeof registro.message === "string" && registro.message.length > 0) {
      datos.message = registro.message;
    }
    if (typeof registro.constraint === "string") {
      datos.constraint = registro.constraint;
    } else if (typeof registro.constraint_name === "string") {
      datos.constraint = registro.constraint_name;
    }
    actual = registro.cause;
  }

  return datos;
}
