import { app } from "electron";
import { autoUpdater } from "electron-updater";

/**
 * Actualizaciones automáticas (electron-updater + GitHub Releases).
 * Al abrir la app y cada 4 horas se fija si hay una versión publicada más nueva; si hay, la baja sola en segundo plano.
 * Cuando terminó de bajarla avisa a la ventana: se instala al cerrar la app, o al tocar "Reiniciar ahora".
 * Los datos no se tocan: están en la carpeta de datos, no en la carpeta de instalación.
 */

export type EstadoActualizacion =
  | { estado: "nada" }
  | { estado: "lista"; nueva: string };

let actual: EstadoActualizacion = { estado: "nada" };
let activas = false;

/** Solo en la app instalada (no en `npm run dev`), y en Linux solo si es AppImage. */
const sePuedeActualizar = () => app.isPackaged && (process.platform !== "linux" || !!process.env.APPIMAGE);

export function iniciarActualizaciones(alCambiar: (e: EstadoActualizacion) => void) {
  if (!sePuedeActualizar()) return;
  activas = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: () => {}, warn: console.warn, error: console.error, debug: () => {} };

  autoUpdater.on("update-downloaded", (info) => {
    actual = { estado: "lista", nueva: info.version };
    alCambiar(actual);
  });
  // Sin internet o sin versiones publicadas no pasa nada: se vuelve a probar más tarde.
  autoUpdater.on("error", (err) => console.error("Actualizaciones:", err?.message ?? err));

  const buscar = () => { autoUpdater.checkForUpdates().catch(() => {}); };
  setTimeout(buscar, 10_000); // dejar que la app arranque tranquila
  setInterval(buscar, 4 * 60 * 60 * 1000).unref();
}

/** Versión instalada y, si ya se bajó una más nueva, cuál. */
export const estadoActualizacion = () => ({ instalada: app.getVersion(), ...actual });

/** Cierra la app, instala la versión nueva sin preguntar y la vuelve a abrir. */
export function instalarAhora(antesDeCerrar: () => void) {
  if (!activas || actual.estado !== "lista") return false;
  antesDeCerrar();
  autoUpdater.quitAndInstall(true, true);
  return true;
}
