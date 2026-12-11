import { DatabaseSync } from "node:sqlite";
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { type Base, VERSION_ESQUEMA } from "./base.js";
import { ErrorHttp } from "./validacion.js";

/**
 * Copias de seguridad: un archivo .liqcopia con TODOS los datos de la cuenta (es la misma base SQLite, más
 * una tabla `copia_info` que dice de qué cuenta es y cuándo se hizo). Sirve para no perder nada si se rompe
 * la PC y para pasar los datos a otra.
 */

export const EXTENSION = "liqcopia";
/** A partir de cuántos días sin copia la app empieza a recordarlo. */
export const DIAS_RECORDATORIO = 7;

export interface InfoCopia {
  cuentaId: string;
  email: string;
  fecha: string; // ISO
  profesionales: number;
  prestaciones: number;
}

const contar = (db: DatabaseSync, tabla: "profesionales" | "prestaciones") =>
  (db.prepare(`SELECT count(*) AS n FROM ${tabla}`).get() as { n: number }).n;

const literal = (s: string) => `'${s.replace(/'/g, "''")}'`;

// ---------- Estado (para el recordatorio) ----------

export function estadoCopia(db: Base) {
  const fila = db.prepare("SELECT valor FROM ajustes WHERE clave = 'ultima_copia'").get() as { valor: string } | undefined;
  const ultimaCopia = fila?.valor ?? null;
  const prestaciones = contar(db, "prestaciones");
  const dias = ultimaCopia ? Math.floor((Date.now() - Date.parse(ultimaCopia)) / 86_400_000) : null;
  return {
    ultimaCopia,
    prestaciones,
    // Recordar solo si hay algo que perder.
    recordar: prestaciones > 0 && (dias === null || dias >= DIAS_RECORDATORIO),
  };
}

const marcarCopia = (db: Base, fecha: string) =>
  db.prepare("INSERT INTO ajustes (clave, valor) VALUES ('ultima_copia', ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor")
    .run(fecha);

// ---------- Guardar ----------

/** Escribe la copia en `destino`. Se arma primero en un archivo temporal para no dejar copias a medias. */
export function guardarCopia(db: Base, carpetaTemporal: string, destino: string, cuenta: { id: string; email: string }) {
  mkdirSync(carpetaTemporal, { recursive: true });
  const temporal = path.join(carpetaTemporal, `copia-${Date.now()}.tmp`);
  const fecha = new Date().toISOString();
  try {
    // VACUUM INTO copia la base entera, consistente, aunque esté en uso.
    db.exec(`VACUUM INTO ${literal(temporal)}`);
    const copia = new DatabaseSync(temporal);
    try {
      copia.exec("CREATE TABLE copia_info (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)");
      const ins = copia.prepare("INSERT INTO copia_info (clave, valor) VALUES (?, ?)");
      ins.run("cuenta_id", cuenta.id);
      ins.run("email", cuenta.email);
      ins.run("fecha", fecha);
    } finally { copia.close(); }
    copyFileSync(temporal, destino);
  } finally {
    rmSync(temporal, { force: true });
  }
  marcarCopia(db, fecha);
  return { fecha };
}

// ---------- Restaurar ----------

const NO_ES_COPIA = "El archivo elegido no es una copia de seguridad de Liquidación.";

/** Revisa que el archivo sea una copia sana, de esta cuenta y que esta versión de la app la pueda abrir. */
export function leerCopia(archivo: string, cuenta: { id: string; limiteProfesionales: number; planNombre: string }): InfoCopia {
  let db: DatabaseSync;
  try { db = new DatabaseSync(archivo, { readOnly: true }); }
  catch { throw new ErrorHttp(400, NO_ES_COPIA); }
  try {
    let info: Record<string, string>;
    let version: number;
    try {
      const chequeo = db.prepare("PRAGMA quick_check").get() as { quick_check: string };
      if (chequeo.quick_check !== "ok") throw new ErrorHttp(400, "La copia está dañada y no se puede usar.");
      info = Object.fromEntries(
        (db.prepare("SELECT clave, valor FROM copia_info").all() as { clave: string; valor: string }[]).map((f) => [f.clave, f.valor]));
      version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    } catch (err) {
      if (err instanceof ErrorHttp) throw err;
      throw new ErrorHttp(400, NO_ES_COPIA);
    }
    if (!info.cuenta_id || !info.fecha) throw new ErrorHttp(400, NO_ES_COPIA);
    if (version > VERSION_ESQUEMA) {
      throw new ErrorHttp(400, "La copia se hizo con una versión más nueva de la aplicación. Actualizala y probá de nuevo.");
    }
    if (info.cuenta_id !== cuenta.id) {
      throw new ErrorHttp(400, `Esta copia es de otra cuenta (${info.email ?? "desconocida"}). Para restaurarla, ingresá con esa cuenta.`);
    }
    const datos: InfoCopia = {
      cuentaId: info.cuenta_id, email: info.email ?? "", fecha: info.fecha,
      profesionales: contar(db, "profesionales"), prestaciones: contar(db, "prestaciones"),
    };
    if (datos.profesionales > cuenta.limiteProfesionales) {
      throw new ErrorHttp(400,
        `La copia tiene ${datos.profesionales} profesionales y tu plan ${cuenta.planNombre} permite ${cuenta.limiteProfesionales}. ` +
        "Para restaurarla, cambiá de plan.");
    }
    return datos;
  } finally {
    db.close();
  }
}

const sacarArchivosWal = (archivo: string) => {
  for (const extra of ["-wal", "-shm"]) rmSync(archivo + extra, { force: true });
};

/**
 * Reemplaza la base de la cuenta por la copia. La base actual tiene que estar CERRADA.
 * Antes guarda lo que había en `respaldos/` (por si se restauró la copia equivocada) y deja las últimas 5.
 */
export function reemplazarBase(archivoCopia: string, archivoActual: string, info: InfoCopia) {
  const carpeta = path.dirname(archivoActual);
  const respaldos = path.join(carpeta, "respaldos");
  mkdirSync(respaldos, { recursive: true });
  const prefijo = `${path.basename(archivoActual, ".sqlite")}-antes-de-restaurar-`;
  const sello = new Date().toISOString().replace(/[:.]/g, "-");

  // 1. Preparar la copia aparte: sacarle copia_info y dejar anotada la fecha como "última copia".
  const preparada = path.join(carpeta, `restaurando-${Date.now()}.tmp`);
  copyFileSync(archivoCopia, preparada);
  try {
    const db = new DatabaseSync(preparada);
    try {
      db.exec("DROP TABLE IF EXISTS copia_info");
      const tieneAjustes = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ajustes'").get();
      if (tieneAjustes) {
        db.prepare("INSERT INTO ajustes (clave, valor) VALUES ('ultima_copia', ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor")
          .run(info.fecha);
      }
    } finally { db.close(); }

    // 2. Guardar la base actual y poner la copia en su lugar.
    try { copyFileSync(archivoActual, path.join(respaldos, `${prefijo}${sello}.sqlite`)); }
    catch (err) { if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err; }
    sacarArchivosWal(archivoActual);
    copyFileSync(preparada, archivoActual);
  } finally {
    rmSync(preparada, { force: true });
  }

  // 3. Dejar solo los 5 respaldos automáticos más nuevos de esta cuenta.
  const viejos = readdirSync(respaldos)
    .filter((f) => f.startsWith(prefijo))
    .map((f) => ({ f, t: statSync(path.join(respaldos, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(5);
  for (const { f } of viejos) rmSync(path.join(respaldos, f), { force: true });
}
