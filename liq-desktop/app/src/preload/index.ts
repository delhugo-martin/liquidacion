import { contextBridge, ipcRenderer } from "electron";

// Lo único que la interfaz puede pedirle a la app: no tiene acceso a archivos, a Node ni a la red.
contextBridge.exposeInMainWorld("liq", {
  pedir: (metodo: string, ruta: string, cuerpo?: unknown) => ipcRenderer.invoke("liq:pedir", metodo, ruta, cuerpo),
  exportar: (osId: string, query: Record<string, string>, formato: "csv" | "xlsx") =>
    ipcRenderer.invoke("liq:exportar", osId, query, formato),
  guardarCopia: () => ipcRenderer.invoke("liq:copia-guardar"),
  restaurarCopia: () => ipcRenderer.invoke("liq:copia-restaurar"),
  actualizacion: () => ipcRenderer.invoke("liq:actualizacion-estado"),
  instalarActualizacion: () => ipcRenderer.invoke("liq:actualizacion-instalar"),
  alActualizar: (fn: (estado: unknown) => void) => {
    ipcRenderer.on("liq:actualizacion", (_e, estado: unknown) => fn(estado));
  },
  alExpirarSesion: (fn: (mensaje: string) => void) => {
    ipcRenderer.on("liq:sesion-expirada", (_e, mensaje: unknown) => fn(typeof mensaje === "string" ? mensaje : "Tu sesión expiró. Volvé a ingresar."));
  },
});
