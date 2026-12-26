// Convierte una cuenta en administradora: npm run hacer-admin -- tu@email.com
import { pool } from "./db.js";

const email = (process.argv[2] ?? "").trim().toLowerCase();
try {
  if (!email) throw new Error("Falta el email. Ejemplo: npm run hacer-admin -- tu@email.com");
  const { rowCount } = await pool.query("UPDATE usuarios SET admin = true WHERE lower(email) = $1", [email]);
  if (!rowCount) throw new Error(`No hay ninguna cuenta con el email ${email}. Creala primero desde el sitio.`);
  console.log(`Listo: ${email} es administrador. Volvé a ingresar para ver "Administrar cuentas".`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
