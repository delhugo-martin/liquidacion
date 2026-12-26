import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type IpcMainInvokeEvent } from "electron";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { abrirBase, archivoBase, type Base } from "./base.js";
import { estadoActualizacion, iniciarActualizaciones, instalarAhora } from "./actualizaciones.js";
import { EXTENSION, estadoCopia, guardarCopia, leerCopia, reemplazarBase } from "./copia.js";
import { BLOQUEADA, Nube, type Cuenta } from "./nube.js";
import { atender } from "./rutas.js";
import { armarExportacion } from "./exportar.js";
import { ErrorHttp, esquemas, validar } from "./validacion.js";

// ---------- Configuración ----------

/** Dirección de la nube de cuentas. Para desarrollo: LIQ_NUBE_URL=http://localhost:3100 */
const NUBE_URL = (process.env.LIQ_NUBE_URL ?? "https://liquidacion-nube-production.up.railway.app").replace(/\/+$/, "");
const DEV_URL = app.isPackaged ? undefined : process.env.LIQ_DEV_URL; // servidor de Vite en `npm run dev`

// La contraseña viaja a la nube: en la app instalada solo se permite HTTPS.
if (app.isPackaged && !NUBE_URL.startsWith("https://")) {
  dialog.showErrorBox("Configuración inválida", "La dirección del servidor de cuentas tiene que empezar con https://");
  app.exit(1);
}

if (!app.requestSingleInstanceLock()) app.exit(0);

const nube = new Nube(NUBE_URL, path.join(app.getPath("userData"), "sesion.bin"));
let ventana: BrowserWindow | null = null;
let base: Base | null = null;
let cuenta: Cuenta | null = null;

// ---------- Sesión: la nube dice quién es, la base local se abre con su id ----------

const carpetaDatos = () => path.join(app.getPath("userData"), "datos");

function abrirCuenta(c: Cuenta) {
  if (cuenta?.id !== c.id) {
    base?.close();
    base = abrirBase(carpetaDatos(), c.id);
  }
  cuenta = c;
  return c;
}

function cerrarCuenta() {
  base?.close();
  base = null;
  cuenta = null;
}

/** La sesión ya no sirve: venció (401) o la cuenta quedó bloqueada (sin activar o pago vencido). */
const sinAcceso = (err: unknown) => [401, BLOQUEADA].includes((err as ErrorHttp).status);

async function atenderAuth(metodo: string, ruta: string, cuerpo: unknown) {
  if (metodo === "GET" && ruta === "/auth/yo") {
    try { return abrirCuenta(await nube.yo()); }
    catch (err) { if (sinAcceso(err)) cerrarCuenta(); throw err; }
  }
  if (metodo === "POST" && ruta === "/auth/login") {
    const d = validar(esquemas.login, cuerpo);
    return abrirCuenta(await nube.ingresar(d.email, d.password));
  }
  if (metodo === "POST" && ruta === "/auth/registro") {
    return nube.registrarse(validar(esquemas.registro, cuerpo)); // queda sin activar: no abre la cuenta
  }
  if (metodo === "POST" && ruta === "/auth/clave") {
    if (!cuenta) throw new ErrorHttp(401, "Tu sesión expiró. Volvé a ingresar.");
    const d = validar(esquemas.cambiarClave, cuerpo);
    try { return abrirCuenta(await nube.cambiarClave(d.actual, d.nueva)); }
    catch (err) { if (sinAcceso(err)) cerrarCuenta(); throw err; }
  }
  if (metodo === "POST" && ruta === "/auth/logout") {
    await nube.salir();
    cerrarCuenta();
    return undefined;
  }
  throw new ErrorHttp(404, "Ruta inexistente.");
}

/** Solo se aceptan pedidos de la ventana de la app (no de otras páginas que se pudieran abrir). */
function deLaApp(e: IpcMainInvokeEvent) {
  return ventana !== null && e.sender === ventana.webContents && e.senderFrame === ventana.webContents.mainFrame;
}

type Respuesta = { ok: true; datos: unknown } | { ok: false; status: number; error: string };

async function responder(fn: () => Promise<unknown>): Promise<Respuesta> {
  try {
    return { ok: true, datos: await fn() };
  } catch (err) {
    if (err instanceof ErrorHttp) return { ok: false, status: err.status, error: err.message };
    console.error(err);
    return { ok: false, status: 500, error: "Ocurrió un error inesperado. Probá de nuevo." };
  }
}

ipcMain.handle("liq:pedir", (e, metodo: unknown, ruta: unknown, cuerpo: unknown) => responder(async () => {
  if (!deLaApp(e) || typeof metodo !== "string" || typeof ruta !== "string") throw new ErrorHttp(403, "Pedido no permitido.");
  if (ruta.startsWith("/auth/")) return atenderAuth(metodo, ruta, cuerpo);
  if (!base || !cuenta) throw new ErrorHttp(401, "Tu sesión expiró. Volvé a ingresar.");
  // Con contraseña temporal no se puede usar nada hasta elegir una nueva (la nube también lo controla).
  if (cuenta.debeCambiarClave) throw new ErrorHttp(403, "Antes de seguir tenés que elegir una contraseña nueva.");
  if (metodo === "GET" && ruta === "/copia") return estadoCopia(base);
  if (ruta.startsWith("/admin/")) {
    if (!cuenta.admin) throw new ErrorHttp(403, "Esta sección es solo para administradores.");
    try { return await nube.administrar(metodo, ruta, cuerpo); }
    catch (err) { if (sinAcceso(err)) cerrarCuenta(); throw err; }
  }
  // Agregar o borrar un profesional consulta a la nube: si la cuenta quedó bloqueada, se cierra.
  try { return await atender(base, nube, metodo, ruta, cuerpo); }
  catch (err) { if (sinAcceso(err)) cerrarCuenta(); throw err; }
}));

ipcMain.handle("liq:exportar", (e, osId: unknown, query: unknown, formato: unknown) => responder(async () => {
  if (!deLaApp(e) || typeof osId !== "string" || (formato !== "csv" && formato !== "xlsx") ||
      typeof query !== "object" || query === null) throw new ErrorHttp(403, "Pedido no permitido.");
  if (!base || !cuenta) throw new ErrorHttp(401, "Tu sesión expiró. Volvé a ingresar.");
  if (cuenta.debeCambiarClave) throw new ErrorHttp(403, "Antes de seguir tenés que elegir una contraseña nueva.");
  const { archivo, contenido } = await armarExportacion(base, osId, query as Record<string, string>, formato);
  const r = await dialog.showSaveDialog(ventana!, {
    title: "Guardar planilla",
    defaultPath: path.join(app.getPath("documents"), archivo),
    filters: formato === "xlsx" ? [{ name: "Excel", extensions: ["xlsx"] }] : [{ name: "CSV", extensions: ["csv"] }],
  });
  if (r.canceled || !r.filePath) return { guardado: null };
  await writeFile(r.filePath, contenido);
  return { guardado: r.filePath };
}));

// ---------- Copias de seguridad ----------

/** Cuenta y base abiertas, sin contraseña temporal pendiente. */
function cuentaLista() {
  if (!base || !cuenta) throw new ErrorHttp(401, "Tu sesión expiró. Volvé a ingresar.");
  if (cuenta.debeCambiarClave) throw new ErrorHttp(403, "Antes de seguir tenés que elegir una contraseña nueva.");
  return { db: base, c: cuenta };
}

const FILTRO_COPIA = [{ name: "Copia de seguridad de Liquidación", extensions: [EXTENSION] }];
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

ipcMain.handle("liq:copia-guardar", (e) => responder(async () => {
  if (!deLaApp(e)) throw new ErrorHttp(403, "Pedido no permitido.");
  const { db, c } = cuentaLista();
  const hoy = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(ventana!, {
    title: "Guardar copia de seguridad",
    defaultPath: path.join(app.getPath("documents"), `Liquidacion-copia-${hoy}.${EXTENSION}`),
    filters: FILTRO_COPIA,
  });
  if (r.canceled || !r.filePath) return { guardado: null };
  // La cuenta pudo cambiar mientras el diálogo estaba abierto.
  if (base !== db || cuenta?.id !== c.id) throw new ErrorHttp(401, "Tu sesión expiró. Volvé a ingresar.");
  const destino = r.filePath.toLowerCase().endsWith(`.${EXTENSION}`) ? r.filePath : `${r.filePath}.${EXTENSION}`;
  const { fecha } = guardarCopia(db, path.join(app.getPath("temp"), "liquidacion"), destino, c);
  return { guardado: destino, fecha };
}));

ipcMain.handle("liq:copia-restaurar", (e) => responder(async () => {
  if (!deLaApp(e)) throw new ErrorHttp(403, "Pedido no permitido.");
  const { c } = cuentaLista();
  const r = await dialog.showOpenDialog(ventana!, {
    title: "Restaurar copia de seguridad",
    defaultPath: app.getPath("documents"),
    filters: FILTRO_COPIA,
    properties: ["openFile"],
  });
  const archivo = r.filePaths[0];
  if (r.canceled || !archivo) return { restaurada: false };
  if (cuenta?.id !== c.id || !base) throw new ErrorHttp(401, "Tu sesión expiró. Volvé a ingresar.");

  const info = leerCopia(archivo, cuenta);
  const actuales = estadoCopia(base).prestaciones;
  const confirmar = await dialog.showMessageBox(ventana!, {
    type: "warning",
    title: "Restaurar copia de seguridad",
    message: "¿Reemplazar los datos de esta computadora por los de la copia?",
    detail:
      `La copia es del ${fechaHora(info.fecha)} y tiene ${info.profesionales} ` +
      `${info.profesionales === 1 ? "profesional" : "profesionales"} y ${info.prestaciones} ` +
      `${info.prestaciones === 1 ? "prestación" : "prestaciones"}.\n\n` +
      `Ahora en esta computadora hay ${actuales} ${actuales === 1 ? "prestación" : "prestaciones"}: ` +
      "todo lo que se haya cargado después de la copia se va a perder. " +
      "(Por las dudas, la app guarda aparte una copia de lo que hay ahora.)",
    buttons: ["Restaurar", "Cancelar"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (confirmar.response !== 0) return { restaurada: false };
  if (cuenta?.id !== c.id || !base) throw new ErrorHttp(401, "Tu sesión expiró. Volvé a ingresar.");

  const archivoActual = archivoBase(carpetaDatos(), c.id);
  base.close();
  base = null;
  try {
    reemplazarBase(archivo, archivoActual, info);
  } finally {
    // Pase lo que pase se vuelve a abrir: la copia restaurada, o la base de antes si algo falló.
    base = abrirBase(carpetaDatos(), c.id);
  }
  // La nube lleva la cuenta de profesionales para el límite del plan (la copia ya se verificó contra el límite).
  try {
    const actualizada = await nube.informarProfesionales(info.profesionales);
    if (cuenta?.id === c.id) cuenta = actualizada;
  }
  catch (err) {
    if (sinAcceso(err)) { cerrarCuenta(); throw err; }
    console.error("No se pudo informar la cantidad de profesionales:", err);
  }
  return { restaurada: true, fecha: info.fecha, prestaciones: info.prestaciones };
}));

// ---------- Actualizaciones ----------

ipcMain.handle("liq:actualizacion-estado", (e) => (deLaApp(e) ? estadoActualizacion() : null));
ipcMain.handle("liq:actualizacion-instalar", (e) => deLaApp(e) && instalarAhora(cerrarCuenta));

// Cada 10 minutos se confirma con la nube que la cuenta sigue habilitada (por ejemplo, si se dio de baja).
setInterval(async () => {
  if (!cuenta) return;
  try { abrirCuenta(await nube.yo()); }
  catch (err) {
    if (sinAcceso(err)) {
      cerrarCuenta();
      const status = (err as ErrorHttp).status;
      ventana?.webContents.send("liq:sesion-expirada", status === BLOQUEADA ? (err as Error).message : "Tu sesión expiró. Volvé a ingresar.");
    }
  }
}, 10 * 60 * 1000).unref();

// ---------- Ventana ----------

const PAGINAS_LEGALES = /\/(terminos|privacidad)\.html$/;

function crearVentana() {
  ventana = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: "Liquidación",
    icon: path.join(__dirname, "../renderer/icono.png"), // el del instalador está en app/build/
    backgroundColor: "#f6f4f2",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  ventana.once("ready-to-show", () => ventana?.show());

  // La ventana nunca navega a otro lado. Términos y privacidad se abren en una ventana aparte, sin acceso a la app;
  // cualquier enlace web se abre en el navegador.
  ventana.webContents.on("will-navigate", (e) => e.preventDefault());
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    const u = new URL(url);
    if (PAGINAS_LEGALES.test(u.pathname) && (u.protocol === "file:" || (DEV_URL && url.startsWith(DEV_URL)))) {
      return { action: "allow", overrideBrowserWindowOptions: { width: 800, height: 700, autoHideMenuBar: true, webPreferences: { sandbox: true } } };
    }
    if (u.protocol === "https:") shell.openExternal(url);
    return { action: "deny" };
  });

  if (DEV_URL) ventana.loadURL(DEV_URL);
  else ventana.loadFile(path.join(__dirname, "../renderer/index.html"));
  ventana.on("closed", () => { ventana = null; });
}

app.on("second-instance", () => {
  if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); }
});

app.whenReady().then(() => {
  if (!DEV_URL) Menu.setApplicationMenu(null);
  nube.cargarSesionGuardada();
  crearVentana();
  iniciarActualizaciones(() => ventana?.webContents.send("liq:actualizacion", estadoActualizacion()));
});

app.on("window-all-closed", () => {
  cerrarCuenta();
  app.quit();
});
