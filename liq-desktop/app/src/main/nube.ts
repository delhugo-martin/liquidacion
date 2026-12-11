import { safeStorage } from "electron";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { ErrorHttp } from "./validacion.js";

/**
 * Comunicación con la nube: SOLO login, cuenta/plan y cantidad de profesionales.
 * Ningún dato de profesionales, pacientes ni prestaciones se manda a internet.
 */

export interface Cuenta {
  id: string;
  email: string;
  nombre: string;
  plan: string;
  planNombre: string;
  limiteProfesionales: number;
  profesionales: number;
  admin: boolean;
  pagadoHasta: string | null;
  estado: "activa" | "gracia" | "pendiente" | "vencida";
  diasParaBloqueo: number | null;
  /** Ingresó con una contraseña temporal: tiene que elegir una nueva antes de seguir. */
  debeCambiarClave: boolean;
}

/** Código que usa la app para "cuenta bloqueada" (sin activar o con el pago vencido): vuelve al ingreso con el motivo. */
export const BLOQUEADA = 423;

export class Nube {
  private token: string | null = null;

  /**
   * @param url dirección de la nube (ej. https://nube.ejemplo.com)
   * @param archivoSesion dónde se guarda el token, cifrado con las credenciales del usuario de Windows
   */
  constructor(private url: string, private archivoSesion: string) {}

  /** Recupera el token guardado de una sesión anterior (se valida contra la nube en `yo`). */
  cargarSesionGuardada() {
    try {
      const cifrado = readFileSync(this.archivoSesion);
      this.token = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(cifrado) : null;
    } catch {
      this.token = null;
    }
  }

  private guardarSesion(token: string) {
    this.token = token;
    // Sin cifrado disponible no se guarda en disco: la próxima vez pide la contraseña.
    if (safeStorage.isEncryptionAvailable()) {
      try { writeFileSync(this.archivoSesion, safeStorage.encryptString(token), { mode: 0o600 }); } catch { /* sigue sin guardar */ }
    }
  }

  private olvidarSesion() {
    this.token = null;
    try { rmSync(this.archivoSesion, { force: true }); } catch { /* nada que borrar */ }
  }

  get conSesion() { return this.token !== null; }

  private async pedir<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.url}/api${ruta}`, {
        method: metodo,
        headers: {
          ...(cuerpo !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ErrorHttp(0, "No hay conexión con el servidor de cuentas. Revisá tu internet: la aplicación lo necesita para ingresar.");
    }
    if (res.status === 204) return undefined as T;
    const datos = await res.json().catch(() => ({})) as { error?: string; bloqueada?: boolean };
    const mensaje = datos.error ?? "Ocurrió un error inesperado en el servidor de cuentas.";
    if (res.status === 403 && datos.bloqueada) {
      this.olvidarSesion();
      throw new ErrorHttp(BLOQUEADA, mensaje);
    }
    if (res.status === 401 && !ruta.startsWith("/auth/login")) this.olvidarSesion();
    if (!res.ok) throw new ErrorHttp(res.status, mensaje);
    return datos as T;
  }

  async ingresar(email: string, password: string): Promise<Cuenta> {
    const r = await this.pedir<{ token: string; cuenta: Cuenta }>("POST", "/auth/login", { email, password });
    this.guardarSesion(r.token);
    return r.cuenta;
  }

  /** Crea la cuenta. Queda sin activar: no inicia sesión hasta que un administrador registre el pago. */
  async registrarse(d: { email: string; nombre: string; password: string; aceptaTerminos: boolean }): Promise<{ pendiente: true }> {
    await this.pedir("POST", "/auth/registro", d);
    return { pendiente: true };
  }

  /** Verifica la sesión guardada contra la nube. Sin internet, falla. */
  async yo(): Promise<Cuenta> {
    if (!this.token) throw new ErrorHttp(401, "No hay una sesión iniciada.");
    return this.pedir<Cuenta>("GET", "/auth/yo");
  }

  /** Cambia la contraseña (o la temporal por una propia). La nube cierra las sesiones de las otras PCs. */
  cambiarClave(actual: string, nueva: string): Promise<Cuenta> {
    return this.pedir<Cuenta>("POST", "/auth/clave", { actual, nueva });
  }

  async salir() {
    if (this.token) await this.pedir("POST", "/auth/logout").catch(() => {});
    this.olvidarSesion();
  }

  /** Administración de cuentas: se reenvía tal cual a la nube, que verifica que la cuenta sea administradora. */
  administrar(metodo: string, ruta: string, cuerpo?: unknown) {
    const ok =
      (["GET", "PUT"].includes(metodo) && /^\/admin\/[a-z]+(\/[0-9a-f-]{36})?$/.test(ruta)) ||
      (metodo === "POST" && /^\/admin\/cuentas\/[0-9a-f-]{36}\/clave$/.test(ruta));
    if (!ok) {
      throw new ErrorHttp(404, "Ruta inexistente.");
    }
    return this.pedir<unknown>(metodo, ruta, cuerpo);
  }

  /** Informa la cantidad de profesionales. Si supera el límite del plan, la nube lo rechaza (403). */
  informarProfesionales(cantidad: number): Promise<Cuenta> {
    return this.pedir<Cuenta>("PUT", "/cuenta/profesionales", { cantidad });
  }
}
