import type { Afiliado, Arancel, CuentaAdmin, EstadoCopia, InfoCopia, ObraSocial, Plan, Unidad, Periodo, Prestacion, PrestacionDatos, Profesional, Tipo, Usuario } from "./tipos";

/** Un arancel con monto fijo, o con cantidad de una unidad. */
export type DatosArancel = { tipo: Tipo; codigo: string; nombre: string } &
  ({ monto: number } | { unidadId: string; cantidad: number });

export class ErrorApi extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * Se llama cuando la sesión deja de servir: venció (401) o la cuenta quedó bloqueada (sin activar o pago vencido).
 * App lo usa para volver al ingreso mostrando el motivo.
 */
let alExpirar: (mensaje: string) => void = () => {};
export const onSesionExpirada = (fn: (mensaje: string) => void) => { alExpirar = fn; };
/** Código que se usa acá para "cuenta bloqueada" (el servidor responde 403 con `bloqueada`). */
export const BLOQUEADA = 423;

/** Hace el pedido y, si algo salió mal, lanza un ErrorApi con el motivo. `cuerpo` puede ser un archivo (Blob) o datos. */
async function enviar(metodo: string, ruta: string, cuerpo?: unknown): Promise<Response> {
  const archivo = cuerpo instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api${ruta}`, {
      method: metodo,
      credentials: "same-origin",
      headers: cuerpo !== undefined ? { "Content-Type": archivo ? "application/octet-stream" : "application/json" } : undefined,
      body: archivo ? cuerpo : cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
  } catch {
    throw new ErrorApi(0, "No hay conexión con el servidor. Revisá tu internet.");
  }
  if (!res.ok) {
    const datos = await res.json().catch(() => ({})) as { error?: string; bloqueada?: boolean };
    const status = datos.bloqueada ? BLOQUEADA : res.status;
    const mensaje = datos.error ?? "Ocurrió un error inesperado.";
    if ((status === 401 || status === BLOQUEADA) && !ruta.startsWith("/auth/")) alExpirar(mensaje);
    throw new ErrorApi(status, mensaje);
  }
  return res;
}

async function pedir<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const res = await enviar(metodo, ruta, cuerpo);
  return (res.status === 204 ? undefined : await res.json()) as T;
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
  /** Cambia la contraseña (también la temporal). Cierra la sesión en las otras computadoras. */
  cambiarClave: (actual: string, nueva: string) => pedir<Usuario>("POST", "/auth/clave", { actual, nueva }),

  // Administración (solo cuentas administradoras; lo verifica el servidor)
  cuentasAdmin: () => pedir<CuentaAdmin[]>("GET", "/admin/cuentas"),
  planesAdmin: () => pedir<Plan[]>("GET", "/admin/planes"),
  guardarCuentaAdmin: (id: string, d: { plan: string; pagadoHasta: string | null }) =>
    pedir<CuentaAdmin>("PUT", `/admin/cuentas/${id}`, d),
  /** Genera una contraseña temporal para quien la olvidó. Se muestra una sola vez. */
  claveTemporalAdmin: (id: string) => pedir<{ clave: string }>("POST", `/admin/cuentas/${id}/clave`),

  // Copias de seguridad
  estadoCopia: () => pedir<EstadoCopia>("GET", "/copia"),
  /** El archivo .liqcopia con todos los datos de la cuenta. */
  bajarCopia: async () => (await enviar("POST", "/copia/guardar")).blob(),
  /** Revisa el archivo elegido sin cambiar nada: dice de qué fecha es y qué tiene. */
  revisarCopia: (archivo: Blob) => pedir<InfoCopia>("POST", "/copia/revisar", archivo),
  /** Reemplaza todos los datos de la cuenta por los del archivo. */
  restaurarCopia: (archivo: Blob) => pedir<InfoCopia>("POST", "/copia/restaurar", archivo),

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

  urlExportar: (osId: string, p: Periodo, nombre: string, formato: "xlsx" | "csv") => {
    const s = new URLSearchParams();
    if (p.desde) s.set("desde", p.desde);
    if (p.hasta) s.set("hasta", p.hasta);
    if (nombre.trim()) s.set("nombre", nombre.trim());
    const t = s.toString();
    return `/api/obras-sociales/${osId}/exportar.${formato}${t ? `?${t}` : ""}`;
  },
};
