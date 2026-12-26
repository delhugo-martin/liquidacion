export const pesos = (n: number) =>
  "$ " + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "2026-09-18" -> "18/09/26". Vacío si no hay fecha. */
export const isoATexto = (iso: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y!.slice(2)}`;
};
export const fechaCorta = isoATexto;

/** "18/09/26" -> "2026-09-18". Devuelve null si está incompleta o no existe (ej. 31/02/26). */
export const textoAFecha = (texto: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(texto);
  if (!m) return null;
  const [d, mes, a] = [Number(m[1]), Number(m[2]), 2000 + Number(m[3])];
  const f = new Date(Date.UTC(a, mes - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== mes - 1 || f.getUTCDate() !== d) return null;
  return `${a}-${m[2]}-${m[1]}`;
};

/**
 * Montos en pesos. Un punto o una coma seguidos de tres cifras son miles: "28458", "28.458" y "28,458" son 28458.
 * Solo una o dos cifras al final son centavos ("28.458,00", "28458,5"). Devuelve NaN si no se entiende (ej. "28.4580").
 */
export const leerMonto = (texto: string) => {
  const s = texto.replace(/\$|\s/g, "");
  if (/^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/.test(s)) return Number(s.replace(/[.,]/g, ""));
  const m = /^(\d+|[1-9]\d{0,2}([.,])\d{3}(?:\2\d{3})*)(?:([.,])(\d{1,2}))?$/.exec(s);
  if (!m || (m[2] && m[2] === m[3])) return NaN;
  return Number(`${m[1]!.replace(/[.,]/g, "")}.${m[4] ?? "0"}`);
};

/** Cantidades de unidades (ej. 2,5 UB): acá la coma siempre es decimal. "2,5", "2.5" y "1,125" llevan decimales; "2.000" son dos mil. */
export const leerCantidad = (texto: string) => {
  let s = texto.replace(/\s/g, "");
  if (s.includes(",") || /^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  return s === "" ? NaN : Number(s);
};

/** Cantidad de unidades: 2.5 -> "2,5" (hasta 4 decimales). */
export const cantidadTexto = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 4 });

export const montoEditable = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2 });

export const hoy = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/** Para buscar sin que importen mayúsculas ni acentos: "PÉREZ" -> "perez". */
export const paraBuscar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Avisos breves al pie de la pantalla. */
export const avisar = (mensaje: string) => window.dispatchEvent(new CustomEvent("aviso", { detail: mensaje }));

export const mensajeDe = (err: unknown) => (err instanceof Error ? err.message : "Ocurrió un error inesperado.");
