export interface UsuarioSesion {
  id: string;
  email: string;
  nombre: string;
}

export type ResultadoAuth =
  | {
      ok: true;
      mensaje?: string;
      redirigirA?: string;
      url?: string;
    }
  | {
      ok: false;
      mensaje: string;
      campos?: Record<string, string>;
    };

export type ResultadoCrearNegocio =
  | { ok: true; negocioId: string }
  | {
      ok: false;
      mensaje: string;
      campos?: Record<string, string>;
    };
