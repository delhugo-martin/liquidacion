import { useState } from "react";
import { api } from "../api";
import type { EstadoCopia } from "../tipos";
import { avisar, mensajeDe } from "../formato";

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Guardar una copia de todos los datos de la cuenta, o restaurar una (en esta PC o en otra). */
export function CopiaSeguridad({ estado, onGuardar, onRestaurada }: {
  estado: EstadoCopia | null; onGuardar: () => Promise<void>; onRestaurada: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);

  const guardar = async () => { setOcupado(true); await onGuardar(); setOcupado(false); };

  const restaurar = async () => {
    setOcupado(true);
    try {
      const r = await api.restaurarCopia();
      if (r.restaurada) {
        avisar(`Copia del ${fechaHora(r.fecha!)} restaurada`);
        onRestaurada();
        return;
      }
    } catch (err) { avisar(mensajeDe(err)); }
    setOcupado(false);
  };

  return (
    <section className="panel copia">
      <div className="panel-h"><h2>Copia de seguridad</h2></div>
      <div className="copia-cuerpo">
        <p className="texto-tarjeta">
          Tus datos (profesionales, obras sociales, aranceles y prestaciones) están <strong>solo en esta computadora</strong>.
          Guardá una copia seguido en un pendrive, en Google Drive o mandátela por email: si la PC se rompe o cambiás
          de computadora, la restaurás y seguís donde estabas.
        </p>
        <p className="ultima-copia">
          {estado?.ultimaCopia
            ? <>Última copia: <strong>{fechaHora(estado.ultimaCopia)}</strong></>
            : <>Todavía no guardaste ninguna copia.</>}
        </p>

        <div className="copia-opciones">
          <div className="copia-opcion">
            <h3>Guardar una copia</h3>
            <p>Crea un archivo <code>.liqcopia</code> con todos tus datos. Elegís dónde guardarlo.</p>
            <button type="button" className="btn primario" disabled={ocupado} onClick={guardar}>Guardar copia</button>
          </div>
          <div className="copia-opcion">
            <h3>Restaurar una copia</h3>
            <p>
              Reemplaza los datos de esta computadora por los de la copia. Solo se pueden restaurar copias de tu cuenta.
              Antes de reemplazar te muestra de qué fecha es y te pide confirmar.
            </p>
            <button type="button" className="btn" disabled={ocupado} onClick={restaurar}>Restaurar copia…</button>
          </div>
        </div>
      </div>
    </section>
  );
}
