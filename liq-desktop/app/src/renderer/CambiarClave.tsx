import { useState, type FormEvent } from "react";
import { api } from "./api";
import type { Usuario } from "./tipos";
import { mensajeDe } from "./formato";

/**
 * Elegir una contraseña nueva.
 * - obligatoria: ingresó con la contraseña temporal que le generó el administrador; no puede seguir sin cambiarla.
 * - si no: la cambia porque quiere, desde la pantalla principal.
 */
export function CambiarClave({ usuario, obligatoria = false, onListo, onCancelar }: {
  usuario: Usuario; obligatoria?: boolean; onListo: (u: Usuario) => void; onCancelar: () => void;
}) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetida, setRepetida] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (nueva !== repetida) { setError("Las dos contraseñas nuevas no coinciden."); return; }
    if (nueva === actual) { setError("La contraseña nueva tiene que ser distinta de la actual."); return; }
    setEnviando(true);
    try {
      onListo(await api.cambiarClave(actual, nueva));
    } catch (err) {
      setError(mensajeDe(err));
      setEnviando(false);
    }
  };

  return (
    <form className="tarjeta" onSubmit={enviar}>
      <div className="eyebrow">{usuario.email}</div>
      <h1>{obligatoria ? "Elegí una contraseña nueva" : "Cambiar contraseña"}</h1>
      <p className="texto-tarjeta">
        {obligatoria
          ? "Ingresaste con una contraseña temporal. Para seguir, elegí una propia que solo sepas vos."
          : "Al cambiarla se cierra la sesión en las otras computadoras donde hayas ingresado."}
      </p>

      <div className="campo">
        <label htmlFor="clave-actual">{obligatoria ? "Contraseña temporal" : "Contraseña actual"}</label>
        <input id="clave-actual" type="password" value={actual} onChange={(e) => setActual(e.target.value)} required
          autoComplete="current-password" autoFocus />
      </div>
      <div className="campo">
        <label htmlFor="clave-nueva">Contraseña nueva</label>
        <input id="clave-nueva" type="password" value={nueva} onChange={(e) => setNueva(e.target.value)} required
          minLength={10} autoComplete="new-password" />
        <small>Mínimo 10 caracteres.</small>
      </div>
      <div className="campo">
        <label htmlFor="clave-repetida">Repetí la contraseña nueva</label>
        <input id="clave-repetida" type="password" value={repetida} onChange={(e) => setRepetida(e.target.value)} required
          minLength={10} autoComplete="new-password" />
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <button className="btn primario" disabled={enviando}>{enviando ? "Un momento…" : "Guardar contraseña"}</button>
      <button type="button" className="btn fantasma" onClick={onCancelar}>{obligatoria ? "Salir" : "Cancelar"}</button>
    </form>
  );
}
