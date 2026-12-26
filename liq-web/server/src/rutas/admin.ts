import { Router } from "express";
import { pool } from "../db.js";
import { cerrarSesionesDe, generarClaveTemporal, hashPassword, requiereAdmin, SELECT_CUENTA, type Cuenta } from "../auth.js";
import { ErrorHttp, esquemas, noEncontrado, param, validar } from "../validacion.js";

/**
 * Administración de cuentas (solo para cuentas con admin = true):
 * ver todas las cuentas (no los datos que cargaron), activarlas, cambiarles el plan y registrar hasta cuándo pagaron.
 */
export const rutasAdmin = Router();
rutasAdmin.use(requiereAdmin);

type CuentaAdmin = Cuenta & { creado: string };

const SELECT_ADMIN = `
  SELECT * FROM (
    SELECT c.*, to_char(u.creado, 'YYYY-MM-DD') AS creado, u.creado AS creado_ts
      FROM (${SELECT_CUENTA}) c JOIN usuarios u ON u.id = c.id
  ) x`;

// Primero lo que necesita atención: sin activar, en gracia, bloqueadas; después las al día. Las más nuevas arriba.
const ORDEN = `ORDER BY CASE estado WHEN 'pendiente' THEN 0 WHEN 'gracia' THEN 1 WHEN 'vencida' THEN 2 ELSE 3 END, creado_ts DESC`;

const sinTs = ({ creado_ts: _, ...c }: CuentaAdmin & { creado_ts?: unknown }) => c;

rutasAdmin.get("/cuentas", async (_req, res) => {
  const { rows } = await pool.query<CuentaAdmin>(`${SELECT_ADMIN} ${ORDEN}`);
  res.json(rows.map(sinTs));
});

rutasAdmin.get("/planes", async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT id, nombre, limite_profesionales AS "limiteProfesionales" FROM planes ORDER BY limite_profesionales`);
  res.json(rows);
});

rutasAdmin.put("/cuentas/:id", async (req, res) => {
  const id = param(req, "id");
  const d = validar(esquemas.cuentaAdmin, req.body);
  const plan = await pool.query("SELECT 1 FROM planes WHERE id = $1", [d.plan]);
  if (!plan.rowCount) throw new ErrorHttp(400, `No existe el plan "${d.plan}".`);
  const r = await pool.query("UPDATE usuarios SET plan = $2, pagado_hasta = $3 WHERE id = $1", [id, d.plan, d.pagadoHasta]);
  if (!r.rowCount) throw noEncontrado("la cuenta");
  const { rows } = await pool.query<CuentaAdmin>(`${SELECT_ADMIN} WHERE id = $1`, [id]);
  res.json(sinTs(rows[0]!));
});

/**
 * Recuperar una cuenta: genera una contraseña temporal y la devuelve UNA sola vez, para pasársela a la persona.
 * Cierra todas sus sesiones abiertas; al ingresar con la temporal, el sitio la obliga a elegir una nueva.
 */
rutasAdmin.post("/cuentas/:id/clave", async (req, res) => {
  const id = param(req, "id");
  if (id === req.usuario!.id) throw new ErrorHttp(400, "Para cambiar tu propia contraseña usá \"Cambiar contraseña\".");
  const clave = generarClaveTemporal();
  const r = await pool.query("UPDATE usuarios SET password_hash = $2, debe_cambiar_clave = true WHERE id = $1", [id, await hashPassword(clave)]);
  if (!r.rowCount) throw noEncontrado("la cuenta");
  await cerrarSesionesDe(id);
  res.json({ clave });
});
