import { randomUUID } from "node:crypto";
import express, { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { comoUsuario, pool, type Cliente } from "../db.js";
import { escribirCopia, leerCopia, type DatosCopia } from "../archivo-copia.js";
import { ErrorHttp } from "../validacion.js";
import { actualizarCantidad } from "./datos.js";

/** Copias de seguridad: descargar todos los datos de la cuenta en un archivo, o reemplazarlos por los de uno. */
export const rutasCopia = Router();

// Armar o leer una copia es pesado: se limita por cuenta para que nadie pueda frenar el servidor.
const limite = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => (req as Request).usuario!.id,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Hiciste muchas copias seguidas. Esperá unos minutos y probá de nuevo." },
});
const archivo = express.raw({ type: "application/octet-stream", limit: "60mb" });

function contenido(req: Request): Buffer {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ErrorHttp(400, "Elegí un archivo de copia.");
  return req.body;
}

const contarPrestaciones = async (cli: Cliente) =>
  (await cli.query<{ n: number }>("SELECT count(*)::int AS n FROM prestaciones")).rows[0]!.n;

rutasCopia.get("/", async (req, res) => {
  const { rows } = await pool.query<{ ultima: Date | null }>("SELECT ultima_copia AS ultima FROM usuarios WHERE id = $1", [req.usuario!.id]);
  res.json({ ultimaCopia: rows[0]?.ultima?.toISOString() ?? null });
});

// ---------- Guardar ----------

const iso = (columna: string) => `to_char(${columna} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${columna}`;

rutasCopia.post("/guardar", limite, async (req, res) => {
  const cuenta = req.usuario!;
  const datos = await comoUsuario(cuenta.id, async (cli): Promise<DatosCopia> => {
    const todas = async (sql: string) => (await cli.query(sql)).rows;
    return {
      profesionales: await todas(`SELECT id, nombre, matricula, cuit, ${iso("creado")} FROM profesionales`),
      obras: await todas(`SELECT id, profesional_id, nombre, orden, ${iso("creado")} FROM obras_sociales`),
      unidades: await todas("SELECT id, obra_social_id, nombre, valor FROM unidades"),
      aranceles: await todas("SELECT id, obra_social_id, tipo, codigo, nombre, monto, unidad_id, cantidad FROM aranceles"),
      prestaciones: await todas(
        `SELECT id, obra_social_id, tipo, fecha, plan, afiliado, paciente, codigo, practica, monto, iva, marca,
                ${iso("creado")}, ${iso("modificado")} FROM prestaciones`),
    };
  }, { mismoInstante: true });
  const fecha = new Date().toISOString();
  const copia = await escribirCopia(datos, cuenta, fecha);
  await pool.query("UPDATE usuarios SET ultima_copia = $2 WHERE id = $1", [cuenta.id, fecha]);
  res.setHeader("Content-Type", "application/octet-stream");
  res.send(copia);
});

// ---------- Restaurar ----------

const resumen = (c: { fecha: string; datos: DatosCopia }, actuales: number) =>
  ({ fecha: c.fecha, profesionales: c.datos.profesionales.length, prestaciones: c.datos.prestaciones.length, actuales });

/** Dice qué tiene el archivo, para confirmar antes de reemplazar. No cambia nada. */
rutasCopia.post("/revisar", limite, archivo, async (req, res) => {
  const copia = await leerCopia(contenido(req), req.usuario!);
  res.json(resumen(copia, await comoUsuario(req.usuario!.id, contarPrestaciones)));
});

/** Inserta filas de a tandas. `columnas`: nombre y tipo de cada una. */
async function insertar(cli: Cliente, tabla: string, columnas: Record<string, string>, filas: object[]) {
  const nombres = Object.keys(columnas).join(", ");
  const tipos = Object.entries(columnas).map(([c, t]) => `${c} ${t}`).join(", ");
  for (let i = 0; i < filas.length; i += 2000) {
    await cli.query(`INSERT INTO ${tabla} (${nombres}) SELECT ${nombres} FROM jsonb_to_recordset($1::jsonb) AS f(${tipos})`,
      [JSON.stringify(filas.slice(i, i + 2000))]);
  }
}

/** Ids nuevos para todo: los del archivo podrían estar en uso, y así nunca chocan con los de otra cuenta. */
function renumerar(d: DatosCopia): DatosCopia {
  const nuevos = new Map<string, string>();
  const nuevo = (tabla: string, viejo: string) => {
    const id = randomUUID();
    nuevos.set(`${tabla}:${viejo}`, id);
    return id;
  };
  const buscar = (tabla: string, viejo: string) => {
    const id = nuevos.get(`${tabla}:${viejo}`);
    if (!id) throw new ErrorHttp(400, "La copia está dañada y no se puede usar.");
    return id;
  };
  const profesionales = d.profesionales.map((f) => ({ ...f, id: nuevo("p", f.id) }));
  const obras = d.obras.map((f) => ({ ...f, id: nuevo("o", f.id), profesional_id: buscar("p", f.profesional_id) }));
  const unidades = d.unidades.map((f) => ({ ...f, id: nuevo("u", f.id), obra_social_id: buscar("o", f.obra_social_id) }));
  return {
    profesionales, obras, unidades,
    aranceles: d.aranceles.map((f) => ({
      ...f, id: randomUUID(), obra_social_id: buscar("o", f.obra_social_id), unidad_id: f.unidad_id && buscar("u", f.unidad_id),
    })),
    prestaciones: d.prestaciones.map((f) => ({ ...f, id: randomUUID(), obra_social_id: buscar("o", f.obra_social_id) })),
  };
}

/** Reemplaza todos los datos de la cuenta por los del archivo. Es una sola transacción: si algo falla, queda todo como estaba. */
rutasCopia.post("/restaurar", limite, archivo, async (req, res) => {
  const cuenta = req.usuario!;
  const copia = await leerCopia(contenido(req), cuenta);
  const d = renumerar(copia.datos);
  try {
    const actuales = await comoUsuario(cuenta.id, async (cli) => {
      await cli.query("SELECT 1 FROM usuarios WHERE id = $1 FOR UPDATE", [cuenta.id]);
      const antes = await contarPrestaciones(cli);
      await cli.query("DELETE FROM profesionales"); // arrastra todo lo demás; por RLS, solo lo de esta cuenta
      await insertar(cli, "profesionales", { id: "uuid", nombre: "text", matricula: "text", cuit: "text", creado: "timestamptz" }, d.profesionales);
      await insertar(cli, "obras_sociales", { id: "uuid", profesional_id: "uuid", nombre: "text", orden: "int", creado: "timestamptz" }, d.obras);
      await insertar(cli, "unidades", { id: "uuid", obra_social_id: "uuid", nombre: "text", valor: "numeric" }, d.unidades);
      await insertar(cli, "aranceles",
        { id: "uuid", obra_social_id: "uuid", tipo: "tipo_prestacion", codigo: "text", nombre: "text", monto: "numeric", unidad_id: "uuid", cantidad: "numeric" },
        d.aranceles);
      await insertar(cli, "prestaciones",
        { id: "uuid", obra_social_id: "uuid", tipo: "tipo_prestacion", fecha: "date", plan: "text", afiliado: "text", paciente: "text", codigo: "text",
          practica: "text", monto: "numeric", iva: "condicion_iva", marca: "text", creado: "timestamptz", modificado: "timestamptz" },
        d.prestaciones);
      await actualizarCantidad(cli, cuenta.id);
      await cli.query("UPDATE usuarios SET ultima_copia = $2 WHERE id = $1", [cuenta.id, copia.fecha]);
      return antes;
    });
    res.json(resumen(copia, actuales));
  } catch (err) {
    // 22xxx y 23xxx: datos que Postgres no acepta (repetidos, fuera de rango...). El problema es el archivo.
    if (/^2[23]/.test((err as { code?: string })?.code ?? "")) throw new ErrorHttp(400, "La copia está dañada y no se puede usar.");
    throw err;
  }
});
