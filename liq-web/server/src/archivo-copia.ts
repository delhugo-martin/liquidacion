import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { ErrorHttp, esquemas } from "./validacion.js";

/**
 * Archivos de copia de seguridad (.liqcopia). Es el mismo formato que usa la versión de escritorio: una base SQLite
 * con los datos, más una tabla `copia_info` que dice de qué cuenta es y cuándo se hizo.
 * Así, una copia hecha en el escritorio se puede restaurar acá.
 *
 * El archivo que sube alguien NO es confiable: se abre solo para leer, y cada fila se valida como si viniera de un formulario.
 */

/** Versión del esquema de escritorio que se escribe y la más nueva que se sabe leer (MIGRACIONES en app/src/main/base.ts). */
const VERSION_ESQUEMA = 2;

export interface DatosCopia {
  profesionales: { id: string; nombre: string; matricula: string; cuit: string; creado: string }[];
  obras: { id: string; profesional_id: string; nombre: string; orden: number; creado: string }[];
  unidades: { id: string; obra_social_id: string; nombre: string; valor: number }[];
  aranceles: {
    id: string; obra_social_id: string; tipo: string; codigo: string; nombre: string;
    monto: number | null; unidad_id: string | null; cantidad: number | null;
  }[];
  prestaciones: {
    id: string; obra_social_id: string; tipo: string; fecha: string; plan: string; afiliado: string; paciente: string;
    codigo: string; practica: string; monto: number; iva: string; marca: string; creado: string; modificado: string;
  }[];
}

/** Columnas de cada tabla del archivo, en el orden en que se crean (una tabla solo depende de las anteriores). */
const TABLAS: { [K in keyof DatosCopia]: { tabla: string; columnas: string[] } } = {
  profesionales: { tabla: "profesionales", columnas: ["id", "nombre", "matricula", "cuit", "creado"] },
  obras: { tabla: "obras_sociales", columnas: ["id", "profesional_id", "nombre", "orden", "creado"] },
  unidades: { tabla: "unidades", columnas: ["id", "obra_social_id", "nombre", "valor"] },
  aranceles: { tabla: "aranceles", columnas: ["id", "obra_social_id", "tipo", "codigo", "nombre", "monto", "unidad_id", "cantidad"] },
  prestaciones: {
    tabla: "prestaciones",
    columnas: ["id", "obra_social_id", "tipo", "fecha", "plan", "afiliado", "paciente", "codigo", "practica", "monto", "iva",
      "marca", "creado", "modificado"],
  },
};
const CLAVES = Object.keys(TABLAS) as (keyof DatosCopia)[];

/** Trabaja con un archivo temporal que se borra siempre al terminar (tiene datos de pacientes). */
async function conTemporal<T>(fn: (archivo: string) => Promise<T>): Promise<T> {
  const carpeta = await mkdtemp(path.join(tmpdir(), "liqcopia-")); // solo la puede leer el usuario del servidor
  try { return await fn(path.join(carpeta, "copia.sqlite")); }
  finally { await rm(carpeta, { recursive: true, force: true }); }
}

// ---------- Escribir ----------

const ahora = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
const ESQUEMA = `
  CREATE TABLE profesionales (
    id TEXT PRIMARY KEY, nombre TEXT NOT NULL, matricula TEXT NOT NULL DEFAULT '', cuit TEXT NOT NULL DEFAULT '',
    creado TEXT NOT NULL DEFAULT ${ahora}
  );
  CREATE TABLE obras_sociales (
    id TEXT PRIMARY KEY, profesional_id TEXT NOT NULL REFERENCES profesionales(id) ON DELETE CASCADE, nombre TEXT NOT NULL,
    orden INTEGER NOT NULL DEFAULT 0, creado TEXT NOT NULL DEFAULT ${ahora}, UNIQUE (profesional_id, nombre)
  );
  CREATE TABLE unidades (
    id TEXT PRIMARY KEY, obra_social_id TEXT NOT NULL REFERENCES obras_sociales(id) ON DELETE CASCADE, nombre TEXT NOT NULL,
    valor REAL NOT NULL CHECK (valor > 0), UNIQUE (obra_social_id, nombre), UNIQUE (id, obra_social_id)
  );
  CREATE TABLE aranceles (
    id TEXT PRIMARY KEY, obra_social_id TEXT NOT NULL REFERENCES obras_sociales(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('consulta', 'practica')), codigo TEXT NOT NULL, nombre TEXT NOT NULL,
    monto REAL CHECK (monto > 0), unidad_id TEXT, cantidad REAL,
    UNIQUE (obra_social_id, tipo, codigo),
    CHECK ((unidad_id IS NULL AND cantidad IS NULL AND monto IS NOT NULL) OR
           (unidad_id IS NOT NULL AND cantidad > 0 AND monto IS NULL)),
    FOREIGN KEY (unidad_id, obra_social_id) REFERENCES unidades(id, obra_social_id)
  );
  CREATE INDEX aranceles_unidad_idx ON aranceles (unidad_id);
  CREATE TABLE prestaciones (
    id TEXT PRIMARY KEY, obra_social_id TEXT NOT NULL REFERENCES obras_sociales(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('consulta', 'practica')), fecha TEXT NOT NULL, plan TEXT NOT NULL DEFAULT '',
    afiliado TEXT NOT NULL, paciente TEXT NOT NULL, codigo TEXT NOT NULL, practica TEXT NOT NULL,
    monto REAL NOT NULL CHECK (monto > 0), iva TEXT NOT NULL CHECK (iva IN ('GRAVADO', 'NO GRAVADO')),
    marca TEXT NOT NULL DEFAULT '' CHECK (length(marca) <= 3),
    creado TEXT NOT NULL DEFAULT ${ahora}, modificado TEXT NOT NULL DEFAULT ${ahora}
  );
  CREATE INDEX prestaciones_os_fecha_idx ON prestaciones (obra_social_id, fecha);
  CREATE INDEX prestaciones_afiliado_idx ON prestaciones (obra_social_id, afiliado);
  CREATE TABLE copia_info (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
`;

export const escribirCopia = (datos: DatosCopia, cuenta: { id: string; email: string }, fecha: string) =>
  conTemporal(async (archivo) => {
    const db = new DatabaseSync(archivo);
    try {
      db.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; BEGIN");
      db.exec(ESQUEMA);
      for (const clave of CLAVES) {
        const { tabla, columnas } = TABLAS[clave];
        const ins = db.prepare(`INSERT INTO ${tabla} (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`);
        for (const fila of datos[clave] as Record<string, string | number | null>[]) ins.run(...columnas.map((c) => fila[c]!));
      }
      const info = db.prepare("INSERT INTO copia_info (clave, valor) VALUES (?, ?)");
      info.run("cuenta_id", cuenta.id);
      info.run("email", cuenta.email);
      info.run("fecha", fecha);
      info.run("origen", "web");
      db.exec(`PRAGMA user_version = ${VERSION_ESQUEMA}; COMMIT`);
    } finally { db.close(); }
    return readFile(archivo);
  });

// ---------- Leer ----------

const NO_ES_COPIA = "El archivo elegido no es una copia de seguridad de Liquidación.";
const DANADA = "La copia está dañada y no se puede usar.";

const momento = z.string().refine((s) => !Number.isNaN(Date.parse(s))).transform((s) => new Date(s).toISOString());
const fechaReal = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s); });
const id = z.string().uuid();

const FILAS = {
  profesionales: esquemas.profesional.extend({ id, creado: momento }),
  obras: esquemas.obraSocial.extend({ id, profesional_id: id, orden: z.number().int().min(0).max(1_000_000), creado: momento }),
  unidades: esquemas.unidad.extend({ id, obra_social_id: id }),
  aranceles: z.object({ id, obra_social_id: id, unidad_id: id.nullable(), cantidad: z.number().nullable(), monto: z.number().nullable() })
    .passthrough()
    .transform((f, ctx) => {
      const r = esquemas.arancel.safeParse({ ...f, unidadId: f.unidad_id });
      if (!r.success) { ctx.addIssue({ code: "custom", message: "Arancel inválido." }); return z.NEVER; }
      const { unidadId, ...d } = r.data;
      return { ...d, id: f.id, obra_social_id: f.obra_social_id, unidad_id: unidadId };
    }),
  prestaciones: esquemas.prestacion.extend({ id, obra_social_id: id, fecha: fechaReal, creado: momento, modificado: momento }),
};

/** Lee y valida un archivo de copia de esta cuenta. No cambia nada. */
export const leerCopia = (contenido: Buffer, cuenta: { id: string; email: string; limiteProfesionales: number; planNombre: string }) =>
  conTemporal(async (archivo): Promise<{ fecha: string; datos: DatosCopia }> => {
    if (contenido.subarray(0, 16).toString("latin1") !== "SQLite format 3\0") throw new ErrorHttp(400, NO_ES_COPIA);
    await writeFile(archivo, contenido, { mode: 0o600 });
    const db = new DatabaseSync(archivo, { readOnly: true, allowExtension: false });
    try {
      let info: Record<string, unknown>;
      try {
        db.exec("PRAGMA trusted_schema = OFF; PRAGMA cell_size_check = ON");
        info = Object.fromEntries(db.prepare("SELECT clave, valor FROM copia_info LIMIT 20").all().map((f) => [f.clave, f.valor]));
      } catch { throw new ErrorHttp(400, NO_ES_COPIA); }
      if (typeof info.cuenta_id !== "string" || typeof info.fecha !== "string" || Number.isNaN(Date.parse(info.fecha))) {
        throw new ErrorHttp(400, NO_ES_COPIA);
      }
      const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
      if (version > VERSION_ESQUEMA) {
        throw new ErrorHttp(400, "La copia se hizo con una versión más nueva de Liquidación y acá todavía no se puede restaurar.");
      }
      // El escritorio y la web tienen cuentas separadas (distinto id): se reconoce a la misma persona por el email.
      const email = typeof info.email === "string" ? info.email : "";
      if (info.cuenta_id !== cuenta.id && email.toLowerCase() !== cuenta.email.toLowerCase()) {
        throw new ErrorHttp(400, `Esta copia es de otra cuenta (${email || "desconocida"}). Para restaurarla, ingresá con esa cuenta.`);
      }

      const datos = {} as Record<keyof DatosCopia, unknown[]>;
      try {
        const chequeo = db.prepare("PRAGMA quick_check").get() as { quick_check: string };
        if (chequeo.quick_check !== "ok") throw new Error(chequeo.quick_check);
        for (const clave of CLAVES) {
          const { tabla, columnas } = TABLAS[clave];
          if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? AND sql NOT LIKE 'CREATE VIRTUAL%'").get(tabla)) {
            throw new Error(`Falta la tabla ${tabla}`);
          }
          datos[clave] = db.prepare(`SELECT ${columnas.join(", ")} FROM ${tabla}`).all().map((f) => FILAS[clave].parse({ ...f }));
        }
      } catch (err) {
        // Sin el contenido de la fila: el log no tiene que guardar datos de pacientes.
        console.error("Copia rechazada:", err instanceof z.ZodError ? err.issues[0]?.path.join(".") : (err as Error).message);
        throw new ErrorHttp(400, DANADA);
      }
      const cantidad = datos.profesionales.length;
      if (cantidad > cuenta.limiteProfesionales) {
        throw new ErrorHttp(400,
          `La copia tiene ${cantidad} profesionales y tu plan ${cuenta.planNombre} permite ${cuenta.limiteProfesionales}. ` +
          "Para restaurarla, cambiá de plan.");
      }
      return { fecha: new Date(info.fecha).toISOString(), datos: datos as unknown as DatosCopia };
    } finally { db.close(); }
  });
