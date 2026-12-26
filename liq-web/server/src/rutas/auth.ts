import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { pool } from "../db.js";
import { cerrarSesion, cerrarSesionesDe, crearSesion, estaBloqueada, hashPassword, HASH_RELLENO, requiereSesionHabilitada, responderBloqueada, SELECT_CUENTA, verificarPassword, type Cuenta } from "../auth.js";
import { esquemas, validar, ErrorHttp } from "../validacion.js";

export const rutasAuth = Router();

// Máximo 10 intentos de ingreso o registro cada 15 minutos por IP.
const limite = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Demasiados intentos. Esperá unos minutos y probá de nuevo." },
});

// Cambiar la contraseña tiene su propio límite, para no gastar los intentos de ingreso.
const limiteClave = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Demasiados intentos. Esperá unos minutos y probá de nuevo." },
});

const cuentaPorId = async (id: string) =>
  (await pool.query<Cuenta>(`${SELECT_CUENTA} WHERE u.id = $1`, [id])).rows[0]!;

rutasAuth.post("/registro", limite, async (req, res) => {
  const d = validar(esquemas.registro, req.body);
  const hash = await hashPassword(d.password);
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO usuarios (email, nombre, password_hash, acepto_terminos)
     VALUES ($1, $2, $3, now())
     ON CONFLICT DO NOTHING RETURNING id`,
    [d.email, d.nombre, hash],
  );
  if (!rows[0]) throw new ErrorHttp(409, "Ya existe una cuenta con ese email. Probá ingresar.");
  // La cuenta queda sin activar: no se crea sesión hasta que un administrador registre el pago.
  res.status(201).json({ pendiente: true });
});

rutasAuth.post("/login", limite, async (req, res) => {
  const d = validar(esquemas.login, req.body);
  const { rows } = await pool.query<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM usuarios WHERE lower(email) = $1",
    [d.email],
  );
  const u = rows[0];
  const ok = await verificarPassword(d.password, u?.password_hash ?? HASH_RELLENO);
  if (!u || !ok) throw new ErrorHttp(401, "El email o la contraseña no son correctos.");
  const cuenta = await cuentaPorId(u.id);
  if (estaBloqueada(cuenta)) {
    responderBloqueada(res, cuenta);
    return;
  }
  await crearSesion(res, u.id);
  res.json(cuenta);
});

rutasAuth.post("/logout", async (req, res) => {
  await cerrarSesion(req, res);
  res.status(204).end();
});

rutasAuth.get("/yo", requiereSesionHabilitada, (req, res) => {
  res.json(req.usuario);
});

/**
 * Cambiar la contraseña (también la temporal que generó un administrador).
 * Pide la actual, y cierra las sesiones abiertas en otras computadoras: si alguien más tenía acceso, lo pierde.
 */
rutasAuth.post("/clave", limiteClave, requiereSesionHabilitada, async (req, res) => {
  const d = validar(esquemas.cambiarClave, req.body);
  const id = req.usuario!.id;
  const { rows } = await pool.query<{ password_hash: string }>("SELECT password_hash FROM usuarios WHERE id = $1", [id]);
  if (!(await verificarPassword(d.actual, rows[0]!.password_hash))) {
    throw new ErrorHttp(400, "La contraseña actual no es correcta.");
  }
  await pool.query("UPDATE usuarios SET password_hash = $2, debe_cambiar_clave = false WHERE id = $1", [id, await hashPassword(d.nueva)]);
  await cerrarSesionesDe(id, req);
  res.json(await cuentaPorId(id));
});
