import { useEffect, useState } from "react";
import type { EstadoActualizacion } from "../tipos";

/** Avisa cuando ya se bajó una versión nueva: se instala sola al cerrar la app, o ahora con "Reiniciar". */
export function Actualizacion() {
  const [estado, setEstado] = useState<EstadoActualizacion | null>(null);
  const [instalando, setInstalando] = useState(false);
  const [oculto, setOculto] = useState(false);

  useEffect(() => {
    window.liq.alActualizar(setEstado);
    window.liq.actualizacion().then((e) => { if (e) setEstado(e); }, () => {});
  }, []);

  if (!estado || estado.estado !== "lista" || oculto) return null;

  return (
    <div className="actualizacion" role="status">
      <div>
        <strong>Versión {estado.nueva} lista para instalar.</strong>{" "}
        <span>Se instala sola al cerrar la aplicación. Tus datos no se tocan.</span>
      </div>
      <div className="acciones">
        <button type="button" className="btn primario" disabled={instalando}
          onClick={async () => { setInstalando(true); if (!(await window.liq.instalarActualizacion())) setInstalando(false); }}>
          {instalando ? "Reiniciando…" : "Reiniciar ahora"}
        </button>
        <button type="button" className="btn fantasma" onClick={() => setOculto(true)}>Después</button>
      </div>
    </div>
  );
}

/** Versión instalada, para mostrar chiquito (sirve cuando alguien pide ayuda). */
export function VersionInstalada() {
  const [version, setVersion] = useState("");
  useEffect(() => { window.liq.actualizacion().then((e) => setVersion(e?.instalada ?? ""), () => {}); }, []);
  return version ? <div className="version-app">Versión {version}</div> : null;
}
