import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { InfoCopia } from "../tipos";
import { avisar, hoy, mensajeDe } from "../formato";

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const cuantas = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;

/** Le pide al servidor la copia y la baja a la carpeta de descargas. */
async function descargar(nombre: string) {
  const url = URL.createObjectURL(await api.bajarCopia());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${nombre}.liqcopia`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Descargar una copia de todos los datos de la cuenta, o restaurar una (también las de la versión de escritorio). */
export function CopiaSeguridad({ onRestaurada }: { onRestaurada: () => void }) {
  const [ultima, setUltima] = useState<string | null | undefined>(undefined);
  const [ocupado, setOcupado] = useState(false);
  const [elegida, setElegida] = useState<{ archivo: File; info: InfoCopia } | null>(null);
  const refArchivo = useRef<HTMLInputElement>(null);

  const cargar = () => { api.estadoCopia().then((e) => setUltima(e.ultimaCopia), () => {}); };
  useEffect(cargar, []);

  /** Deshabilita los botones mientras dura la operación y muestra el error si falla. */
  const hacer = async (fn: () => Promise<void>) => {
    setOcupado(true);
    try { await fn(); } catch (err) { avisar(mensajeDe(err)); } finally { setOcupado(false); }
  };

  const guardar = () => hacer(async () => {
    await descargar(`Liquidacion-copia-${hoy()}`);
    avisar("Copia guardada en tu carpeta de descargas");
    cargar();
  });

  const elegir = (archivo: File | undefined) => {
    if (refArchivo.current) refArchivo.current.value = ""; // permite volver a elegir el mismo archivo
    if (archivo) hacer(async () => setElegida({ archivo, info: await api.revisarCopia(archivo) }));
  };

  const restaurar = () => hacer(async () => {
    if (!elegida) return;
    // Por las dudas, primero baja lo que hay ahora: si esto falla, no se reemplaza nada.
    if (elegida.info.actuales > 0) await descargar(`Liquidacion-antes-de-restaurar-${hoy()}`);
    const r = await api.restaurarCopia(elegida.archivo);
    avisar(`Copia del ${fechaHora(r.fecha)} restaurada`);
    onRestaurada();
  });

  return (
    <section className="panel copia">
      <div className="panel-h"><h2>Copia de seguridad</h2></div>
      <div className="copia-cuerpo">
        <p className="texto-tarjeta">
          Tus datos están guardados en el sitio: los ves desde cualquier computadora con tu cuenta. Además podés bajar una copia
          para tenerla vos. El archivo tiene datos de pacientes: guardalo en un lugar seguro.
        </p>
        {ultima !== undefined && (
          <p className="ultima-copia">
            {ultima ? <>Última copia: <strong>{fechaHora(ultima)}</strong></> : <>Todavía no guardaste ninguna copia.</>}
          </p>
        )}

        {elegida ? (
          <div className="copia-confirmar" role="alert">
            <p><strong>¿Reemplazar todos los datos de tu cuenta por los de la copia?</strong></p>
            <p>
              La copia es del {fechaHora(elegida.info.fecha)} y tiene {cuantas(elegida.info.profesionales, "profesional", "profesionales")} y{" "}
              {cuantas(elegida.info.prestaciones, "prestación", "prestaciones")}. Ahora en tu cuenta hay{" "}
              {cuantas(elegida.info.actuales, "prestación", "prestaciones")}: lo que hayas cargado después de la copia se va a perder.
              {elegida.info.actuales > 0 && " Por las dudas, antes se baja a tu computadora una copia de lo que hay ahora."}
            </p>
            <div className="acciones">
              <button type="button" className="btn" disabled={ocupado} onClick={() => setElegida(null)}>Cancelar</button>
              <button type="button" className="btn peligro-lleno" disabled={ocupado} onClick={restaurar}>
                {ocupado ? "Un momento…" : "Restaurar"}
              </button>
            </div>
          </div>
        ) : (
          <div className="copia-opciones">
            <div className="copia-opcion">
              <h3>Guardar una copia</h3>
              <p>Baja un archivo <code>.liqcopia</code> con todos tus datos.</p>
              <button type="button" className="btn primario" disabled={ocupado} onClick={guardar}>Guardar copia</button>
            </div>
            <div className="copia-opcion">
              <h3>Restaurar una copia</h3>
              <p>
                Reemplaza los datos de tu cuenta por los de la copia. También sirve para traer los datos de la aplicación de
                escritorio, si usás el mismo email. Antes de reemplazar te muestra de qué fecha es y te pide confirmar.
              </p>
              <input ref={refArchivo} type="file" accept=".liqcopia" hidden onChange={(e) => elegir(e.target.files?.[0])} />
              <button type="button" className="btn" disabled={ocupado} onClick={() => refArchivo.current?.click()}>Restaurar copia…</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
