import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response, NextFunction } from "express";
import { pool } from "./db.js";
import { config } from "./config.js";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, keylen: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const COOKIE = "sid";

/** La cuenta de quien está usando el sitio: datos, plan y estado del pago. */
export interface Cuenta {
  id: string;
  email: string;
  nombre: string;
  plan: string;
  planNombre: string;
  limiteProfesionales: number;
  profesionales: number;
  admin: boolean;
  /** Último día pagado (AAAA-MM-DD), o null si nunca se activó. */
  pagadoHasta: string | null;
  /** activa: al día · gracia: venció pero todavía puede usarla · pendiente: sin activar · vencida: bloqueada */
  estado: "activa" | "gracia" | "pendiente" | "vencida";
  /** Solo en gracia: cuántos días le quedan antes de bloquearse (7 el primer día de vencida, 1 el último). */
  diasParaBloqueo: number | null;
  /** Ingresó con una contraseña temporal (la generó un administrador): tiene que elegir una nueva antes de seguir. */
  debeCambiarClave: boolean;
}

declare module "express-serve-static-core" {
  interface Request {
    usuario?: Cuenta;
  }
}

// "Hoy" en Argentina. config.zonaHoraria y config.diasDeGracia son constantes del código, no datos del usuario.
const HOY = `(now() AT TIME ZONE '${config.zonaHoraria}')::date`;
const GRACIA = Number(config.diasDeGracia);

export const SELECT_CUENTA = `
  SELECT u.id, u.email, u.nombre, u.plan, p.nombre AS "planNombre",
         p.limite_profesionales AS "limiteProfesionales", u.profesionales, u.admin,
         to_char(u.pagado_hasta, 'YYYY-MM-DD') AS "pagadoHasta",
         CASE WHEN u.admin THEN 'activa'
              WHEN u.pagado_hasta IS NULL THEN 'pendiente'
              WHEN ${HOY} <= u.pagado_hasta THEN 'activa'
              WHEN ${HOY} <= u.pagado_hasta + ${GRACIA} THEN 'gracia'
              ELSE 'vencida' END AS estado,
         CASE WHEN NOT u.admin AND ${HOY} > u.pagado_hasta AND ${HOY} <= u.pagado_hasta + ${GRACIA}
              THEN (u.pagado_hasta + ${GRACIA} + 1) - ${HOY} END AS "diasParaBloqueo",
         u.debe_cambiar_clave AS "debeCambiarClave"
    FROM usuarios u JOIN planes p ON p.id = u.plan`;

// ---------- Cuentas bloqueadas ----------

export const estaBloqueada = (c: Cuenta) => c.estado === "pendiente" || c.estado === "vencida";

const fechaTexto = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };

export function mensajeBloqueo(c: Cuenta) {
  return c.estado === "pendiente"
    ? "Tu cuenta todavía no está activa. Cuando confirmemos el pago vas a poder ingresar."
    : `Tu cuenta está bloqueada porque el pago venció el ${fechaTexto(c.pagadoHasta!)}. Comunicate con nosotros para renovarla.`;
}

/** Respuesta para una cuenta bloqueada: el sitio la reconoce por `bloqueada` y vuelve a la pantalla de ingreso. */
export const responderBloqueada = (res: Response, c: Cuenta) =>
  res.status(403).json({ error: mensajeBloqueo(c), bloqueada: true });

// ---------- Contraseñas (scrypt, sin dependencias nativas) ----------

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64, SCRYPT);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

/**
 * Contraseña temporal para pasarle a quien la olvidó, por WhatsApp o en persona: fácil de dictar
 * (sin letras que se confunden, como l/1 u O/0) y con 60 bits de azar. Ej.: "k7mq-rx4t-9hwa".
 */
export function generarClaveTemporal() {
  const letras = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  let clave = "";
  for (let i = 0; i < 12; i++) {
    if (i > 0 && i % 4 === 0) clave += "-";
    clave += letras[bytes[i]! % letras.length]; // 31 letras: el sesgo de % es despreciable para esto
  }
  return clave;
}

export async function verificarPassword(password: string, guardado: string): Promise<boolean> {
  const [alg, saltB64, hashB64] = guardado.split("$");
  if (alg !== "scrypt" || !saltB64 || !hashB64) return false;
  const esperado = Buffer.from(hashB64, "base64");
  const hash = await scryptAsync(password, Buffer.from(saltB64, "base64"), esperado.length, SCRYPT);
  return timingSafeEqual(hash, esperado);
}

// Hash de relleno para que un email inexistente tarde lo mismo que uno existente.
export const HASH_RELLENO = await hashPassword(randomBytes(16).toString("hex"));

// ---------- Sesiones ----------
// El navegador guarda un token aleatorio en una cookie httpOnly; la base guarda solo su hash.

const hashToken = (token: string) => createHash("sha256").update(token).digest();

export async function crearSesion(res: Response, usuarioId: string) {
  const token = randomBytes(32).toString("base64url");
  const expira = new Date(Date.now() + config.duracionSesionMs);
  await pool.query("INSERT INTO sesiones (token_hash, usuario_id, expira) VALUES ($1, $2, $3)", [
    hashToken(token),
    usuarioId,
    expira,
  ]);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: config.produccion,
    sameSite: "lax",
    expires: expira,
    path: "/",
  });
}

const tokenDe = (req: Request) => {
  const token: unknown = req.cookies?.[COOKIE];
  return typeof token === "string" ? token : "";
};

/** Cierra todas las sesiones de una cuenta, salvo (opcionalmente) la del pedido actual. */
export async function cerrarSesionesDe(usuarioId: string, exceptoReq?: Request) {
  const token = exceptoReq ? tokenDe(exceptoReq) : "";
  await pool.query("DELETE FROM sesiones WHERE usuario_id = $1 AND token_hash <> $2", [
    usuarioId,
    token ? hashToken(token) : Buffer.alloc(0),
  ]);
}

export async function cerrarSesion(req: Request, res: Response) {
  const token = tokenDe(req);
  if (token) await pool.query("DELETE FROM sesiones WHERE token_hash = $1", [hashToken(token)]);
  res.clearCookie(COOKIE, { path: "/" });
}

/** Carga req.usuario si la cookie corresponde a una sesión vigente. */
export async function cargarUsuario(req: Request, _res: Response, next: NextFunction) {
  const token = tokenDe(req);
  if (token) {
    const { rows } = await pool.query<Cuenta>(
      `${SELECT_CUENTA} JOIN sesiones s ON s.usuario_id = u.id WHERE s.token_hash = $1 AND s.expira > now()`,
      [hashToken(token)],
    );
    if (rows[0]) req.usuario = rows[0];
  }
  next();
}

/** Sesión válida y cuenta habilitada. Sirve aunque esté con contraseña temporal (para `yo` y para cambiarla). */
export function requiereSesionHabilitada(req: Request, res: Response, next: NextFunction) {
  if (!req.usuario) {
    res.status(401).json({ error: "Tu sesión expiró. Volvé a ingresar." });
    return;
  }
  // Se revisa en cada pedido: si venció la gracia mientras el sitio estaba abierto, la próxima consulta la bloquea.
  if (estaBloqueada(req.usuario)) {
    responderBloqueada(res, req.usuario);
    return;
  }
  next();
}

/** Además, que no esté usando una contraseña temporal: hasta que elija una nueva no puede hacer nada más. */
export function requiereSesion(req: Request, res: Response, next: NextFunction) {
  requiereSesionHabilitada(req, res, () => {
    if (req.usuario!.debeCambiarClave) {
      res.status(403).json({ error: "Antes de seguir tenés que elegir una contraseña nueva." });
      return;
    }
    next();
  });
}

export function requiereAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.usuario?.admin) {
    res.status(403).json({ error: "Esta sección es solo para administradores." });
    return;
  }
  next();
}

/** Bloquea pedidos que modifican datos si vienen de otro sitio (protección CSRF). */
export function mismoOrigen(req: Request, res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origen = req.get("origin");
  if (origen && origen !== config.appOrigin) {
    res.status(403).json({ error: "Pedido rechazado: origen no permitido." });
    return;
  }
  // Los archivos de copia de seguridad viajan como octet-stream; ninguno de los dos tipos lo puede mandar un formulario de otro sitio.
  if (!req.is(["application/json", "application/octet-stream"]) && req.headers["content-length"] && req.headers["content-length"] !== "0") {
    res.status(415).json({ error: "El pedido tiene que enviarse como JSON." });
    return;
  }
  next();
}

/** Borra sesiones vencidas cada hora. */
export function limpiarSesionesPeriodicamente() {
  const limpiar = () => pool.query("DELETE FROM sesiones WHERE expira < now()").catch(() => {});
  limpiar();
  return setInterval(limpiar, 60 * 60 * 1000).unref();
}
