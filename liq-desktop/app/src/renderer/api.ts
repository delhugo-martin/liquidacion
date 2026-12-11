import type { EstadoActualizacion, EstadoCopia, Afiliado, Arancel, CuentaAdmin, ObraSocial, Plan, Unidad, Periodo, Prestacion, PrestacionDatos, Profesional, Tipo, Usuario } from "./tipos";

/** Un arancel con monto fijo, o con cantidad de una unidad. */
export type DatosArancel = { tipo: Tipo; codigo: string; nombre: string } &
  ({ monto: number } | { unidadId: string; cantidad: number });

export class ErrorApi extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * Se llama cuando la sesión deja de servir: venció (401) o la cuenta quedó bloqueada (423: sin activar o pago vencido).
 * App lo usa para volver al ingreso mostrando el motivo.
 */
let alExpirar: (mensaje: string) => void = () => {};
export const onSesionExpirada = (fn: (mensaje: string) => void) => { alExpirar = fn; };
/** Código que usa la app para "cuenta bloqueada". */
export const BLOQUEADA = 423;

// Versión escritorio: en vez de pedirle a un servidor web, la interfaz le pide a la app (proceso principal de
// Electron), que guarda los datos en la PC y consulta la nube solo para la cuenta. Las rutas son las mismas que en liq-web.
type Respuesta = { ok: true; datos: unknown } | { ok: false; status: number; error: string };
declare global {
  interface Window {
    liq: {
      pedir: (metodo: string, ruta: string, cuerpo?: unknown) => Promise<Respuesta>;
      exportar: (osId: string, query: Record<string, string>, formato: "csv" | "xlsx") => Promise<Respuesta>;
      guardarCopia: () => Promise<Respuesta>;
      restaurarCopia: () => Promise<Respuesta>;
      actualizacion: () => Promise<EstadoActualizacion | null>;
      instalarActualizacion: () => Promise<boolean>;
      alActualizar: (fn: (estado: EstadoActualizacion) => void) => void;
      alExpirarSesion: (fn: (mensaje: string) => void) => void;
    };
  }
}

window.liq.alExpirarSesion((mensaje) => alExpirar(mensaje));

function desenvolver<T>(r: Respuesta, ruta: string): T {
  if (r.ok) return r.datos as T;
  if ((r.status === 401 || r.status === BLOQUEADA) && !ruta.startsWith("/auth/")) alExpirar(r.error);
  throw new ErrorApi(r.status, r.error);
}

async function pedir<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  return desenvolver<T>(await window.liq.pedir(metodo, ruta, cuerpo), ruta);
}

const qs = (p: Periodo) => {
  const s = new URLSearchParams();
  if (p.desde) s.set("desde", p.desde);
  if (p.hasta) s.set("hasta", p.hasta);
  const t = s.toString();
  return t ? `?${t}` : "";
};

export const api = {
  yo: () => pedir<Usuario>("GET", "/auth/yo"),
  ingresar: (email: string, password: string) => pedir<Usuario>("POST", "/auth/login", { email, password }),
  /** Crea la cuenta; queda pendiente de activación (no inicia sesión). */
  registrarse: (d: { email: string; nombre: string; password: string; aceptaTerminos: boolean }) =>
    pedir<{ pendiente: true }>("POST", "/auth/registro", d),
  salir: () => pedir<void>("POST", "/auth/logout"),
  /** Cambia la contraseña (también la temporal). Cierra la sesión en las otras PCs. */
  cambiarClave: (actual: string, nueva: string) => pedir<Usuario>("POST", "/auth/clave", { actual, nueva }),

  // Administración (solo cuentas administradoras; lo verifica la nube)
  cuentasAdmin: () => pedir<CuentaAdmin[]>("GET", "/admin/cuentas"),
  planesAdmin: () => pedir<Plan[]>("GET", "/admin/planes"),
  guardarCuentaAdmin: (id: string, d: { plan: string; pagadoHasta: string | null }) =>
    pedir<CuentaAdmin>("PUT", `/admin/cuentas/${id}`, d),
  /** Genera una contraseña temporal para quien la olvidó. Se muestra una sola vez. */
  claveTemporalAdmin: (id: string) => pedir<{ clave: string }>("POST", `/admin/cuentas/${id}/clave`),

  profesionales: () => pedir<Profesional[]>("GET", "/profesionales"),
  crearProfesional: (d: Omit<Profesional, "id">) => pedir<Profesional>("POST", "/profesionales", d),
  editarProfesional: (id: string, d: Omit<Profesional, "id">) => pedir<Profesional>("PUT", `/profesionales/${id}`, d),
  borrarProfesional: (id: string) => pedir<void>("DELETE", `/profesionales/${id}`),

  obrasSociales: (pid: string) => pedir<ObraSocial[]>("GET", `/profesionales/${pid}/obras-sociales`),
  crearObraSocial: (pid: string, nombre: string) => pedir<ObraSocial>("POST", `/profesionales/${pid}/obras-sociales`, { nombre }),
  borrarObraSocial: (id: string) => pedir<void>("DELETE", `/obras-sociales/${id}`),

  aranceles: (osId: string) => pedir<Arancel[]>("GET", `/obras-sociales/${osId}/aranceles`),
  guardarArancel: (osId: string, d: DatosArancel) =>
    pedir<Arancel>("POST", `/obras-sociales/${osId}/aranceles`, d),
  editarArancel: (id: string, d: DatosArancel) =>
    pedir<Arancel>("PUT", `/aranceles/${id}`, d),
  borrarArancel: (id: string) => pedir<void>("DELETE", `/aranceles/${id}`),

  unidades: (osId: string) => pedir<Unidad[]>("GET", `/obras-sociales/${osId}/unidades`),
  crearUnidad: (osId: string, d: Omit<Unidad, "id">) => pedir<Unidad>("POST", `/obras-sociales/${osId}/unidades`, d),
  editarUnidad: (id: string, d: Omit<Unidad, "id">) => pedir<Unidad>("PUT", `/unidades/${id}`, d),
  borrarUnidad: (id: string) => pedir<void>("DELETE", `/unidades/${id}`),

  prestaciones: (osId: string, p: Periodo) => pedir<Prestacion[]>("GET", `/obras-sociales/${osId}/prestaciones${qs(p)}`),
  afiliados: (osId: string) => pedir<Afiliado[]>("GET", `/obras-sociales/${osId}/afiliados`),
  crearPrestacion: (osId: string, d: PrestacionDatos) => pedir<Prestacion>("POST", `/obras-sociales/${osId}/prestaciones`, d),
  editarPrestacion: (id: string, d: PrestacionDatos) => pedir<Prestacion>("PUT", `/prestaciones/${id}`, d),
  borrarPrestacion: (id: string) => pedir<void>("DELETE", `/prestaciones/${id}`),

  // Copias de seguridad
  estadoCopia: () => pedir<EstadoCopia>("GET", "/copia"),
  /** Abre "Guardar como" y guarda la copia. `guardado` es null si se canceló. */
  guardarCopia: async () =>
    desenvolver<{ guardado: string | null; fecha?: string }>(await window.liq.guardarCopia(), "/copia"),
  /** Elige el archivo, pide confirmación y reemplaza los datos de esta PC. */
  restaurarCopia: async () =>
    desenvolver<{ restaurada: boolean; fecha?: string; prestaciones?: number }>(await window.liq.restaurarCopia(), "/copia"),

  /** Arma la planilla y abre "Guardar como". Devuelve dónde se guardó, o null si se canceló. */
  exportar: async (osId: string, p: Periodo, nombre: string, formato: "xlsx" | "csv") => {
    const query: Record<string, string> = {};
    if (p.desde) query.desde = p.desde;
    if (p.hasta) query.hasta = p.hasta;
    if (nombre.trim()) query.nombre = nombre.trim();
    return desenvolver<{ guardado: string | null }>(await window.liq.exportar(osId, query, formato), "/exportar").guardado;
  },
};
