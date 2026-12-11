import { useState, type FormEvent } from "react";
import { api } from "./api";
import type { Usuario } from "./tipos";
import { mensajeDe } from "./formato";
import { CONTACTO, enlaceWhatsApp } from "./contacto";
import { VersionInstalada } from "./componentes/Actualizacion";

export function Ingreso({ onIngreso }: { onIngreso: (u: Usuario) => void }) {
  const [modo, setModo] = useState<"ingresar" | "registrarse">("ingresar");
  const [email, setEmail] = useState("");
  const [nombre, setNombre] = useState("");
  const [password, setPassword] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [creada, setCreada] = useState(false);
  const [olvido, setOlvido] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setEnviando(true);
    try {
      if (modo === "ingresar") {
        onIngreso(await api.ingresar(email, password));
      } else {
        // La cuenta nueva queda pendiente de activación: no entra hasta que se registre el pago.
        await api.registrarse({ email, nombre, password, aceptaTerminos: acepta });
        setCreada(true);
        setModo("ingresar");
        setPassword("");
      }
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setEnviando(false);
    }
  };

  const registro = modo === "registrarse";

  if (creada) {
    return (
      <main className="ingreso">
        <div className="tarjeta">
          <div className="eyebrow">Facturación por obra social</div>
          <h1>¡Cuenta creada!</h1>
          <p className="texto-tarjeta">
            Tu cuenta <strong>{email}</strong> queda <strong>pendiente de activación</strong>. Cuando confirmemos el pago te
            vamos a avisar, y ahí vas a poder ingresar con tu email y contraseña.
          </p>
          <button className="btn primario" onClick={() => setCreada(false)}>Volver al ingreso</button>
        </div>
      </main>
    );
  }

  if (olvido) {
    return (
      <main className="ingreso">
        <div className="tarjeta">
          <div className="eyebrow">Facturación por obra social</div>
          <h1>¿Olvidaste tu contraseña?</h1>
          <p className="texto-tarjeta">
            Comunicate con nosotros{CONTACTO.whatsapp || CONTACTO.email ? "" : " por el mismo medio por el que contrataste la aplicación"} y
            te pasamos una <strong>contraseña temporal</strong>. Al ingresar con ella, la aplicación te pide que elijas una nueva.
          </p>
          {(CONTACTO.whatsapp || CONTACTO.email) && (
            <ul className="contacto-lista">
              {CONTACTO.whatsapp && (
                <li>
                  WhatsApp:{" "}
                  <a href={enlaceWhatsApp(`Hola, olvidé la contraseña de Liquidación. Mi email de la cuenta es ${email.trim() || "…"}`)}
                    target="_blank" rel="noreferrer">escribinos</a>
                </li>
              )}
              {CONTACTO.email && <li>Email: <strong className="seleccionable">{CONTACTO.email}</strong></li>}
            </ul>
          )}
          <p className="texto-tarjeta tenue">
            Tus datos no se pierden: quedan guardados en esta computadora y los vas a ver igual al volver a ingresar.
          </p>
          <button className="btn primario" onClick={() => setOlvido(false)}>Volver al ingreso</button>
        </div>
      </main>
    );
  }

  return (
    <main className="ingreso">
      <form className="tarjeta" onSubmit={enviar}>
        <div className="eyebrow">Facturación por obra social</div>
        <h1>{registro ? "Crear cuenta" : "Ingresar"}</h1>

        {registro && (
          <div className="campo">
            <label htmlFor="nombre">Tu nombre</label>
            <input id="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required autoComplete="name" />
          </div>
        )}
        <div className="campo">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </div>
        <div className="campo">
          <label htmlFor="password">Contraseña</label>
          <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
            minLength={registro ? 10 : undefined} autoComplete={registro ? "new-password" : "current-password"} />
          {registro && <small>Mínimo 10 caracteres.</small>}
        </div>

        {registro && (
          <label className="check">
            <input type="checkbox" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} required />
            <span>
              Acepto los <a href="./terminos.html" target="_blank" rel="noreferrer">términos y condiciones</a> y la{" "}
              <a href="./privacidad.html" target="_blank" rel="noreferrer">política de privacidad</a>. Los datos de pacientes que
              cargue son responsabilidad del profesional para quien facturo.
            </span>
          </label>
        )}

        {error && <p className="error" role="alert">{error}</p>}

        <div className="aviso-local">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
          <p>
            <strong>Tus datos se guardan en esta computadora.</strong> Profesionales, pacientes y prestaciones quedan solo acá:
            por internet únicamente se verifica tu cuenta. Si cambiás de computadora, los datos no se pasan solos.
          </p>
        </div>

        <button className="btn primario" disabled={enviando}>
          {enviando ? "Un momento…" : registro ? "Crear cuenta" : "Ingresar"}
        </button>
        <button type="button" className="btn fantasma" onClick={() => { setModo(registro ? "ingresar" : "registrarse"); setError(""); }}>
          {registro ? "Ya tengo cuenta" : "Crear una cuenta nueva"}
        </button>
        {!registro && (
          <button type="button" className="enlace" onClick={() => setOlvido(true)}>¿Olvidaste tu contraseña?</button>
        )}
      </form>
      <VersionInstalada />
    </main>
  );
}
