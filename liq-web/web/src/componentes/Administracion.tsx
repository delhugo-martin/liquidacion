import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { CuentaAdmin, EstadoCuenta, Plan } from "../tipos";
import { avisar, fechaCorta, hoy, mensajeDe } from "../formato";
import { CampoFecha } from "./CampoFecha";
import { BotonConfirmar } from "./BotonConfirmar";

/**
 * Administración de cuentas (solo se muestra a cuentas administradoras; el servidor lo vuelve a verificar).
 * Activar = elegir plan y cargar hasta qué día pagó. Si vence, la persona tiene una semana de gracia y después se bloquea.
 */

type Filtro = "atender" | "todas";

const ESTADOS: Record<EstadoCuenta, { texto: string; clase: string }> = {
  pendiente: { texto: "Sin activar", clase: "ng" },
  gracia: { texto: "Vencida", clase: "mal" },
  vencida: { texto: "Bloqueada", clase: "mal" },
  activa: { texto: "Al día", clase: "g" },
};

/** Suma un mes a una fecha AAAA-MM-DD (31/01 → 28/02 o 29/02). */
function sumarMes(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const ultimoDia = new Date(Date.UTC(y!, m! + 1, 0)).getUTCDate();
  const f = new Date(Date.UTC(y!, m!, Math.min(d!, ultimoDia)));
  return f.toISOString().slice(0, 10);
}

/** +1 mes desde la fecha que paga hoy, o desde la que ya tenía si todavía no venció. */
const proximoVencimiento = (pagadoHasta: string | null) =>
  sumarMes(pagadoHasta && pagadoHasta >= hoy() ? pagadoHasta : hoy());

export function Administracion({ miId }: { miId: string }) {
  const [cuentas, setCuentas] = useState<CuentaAdmin[] | null>(null);
  const [planes, setPlanes] = useState<Plan[]>([]);
  const [filtro, setFiltro] = useState<Filtro>("atender");
  const [buscar, setBuscar] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  /** Contraseña temporal recién generada: se muestra una sola vez, hasta que se cierra el cartel. */
  const [temporal, setTemporal] = useState<{ nombre: string; email: string; clave: string } | null>(null);

  const cargar = async () => {
    try {
      const [c, p] = await Promise.all([api.cuentasAdmin(), api.planesAdmin()]);
      setCuentas(c);
      setPlanes(p);
    } catch (err) {
      avisar(mensajeDe(err));
      setCuentas([]);
    }
  };
  useEffect(() => { cargar(); }, []);

  const necesitaAtencion = (c: CuentaAdmin) => c.estado !== "activa";
  const paraAtender = cuentas?.filter(necesitaAtencion).length ?? 0;

  const visibles = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (cuentas ?? [])
      .filter((c) => filtro === "todas" || q !== "" || necesitaAtencion(c))
      .filter((c) => !q || c.nombre.toLowerCase().includes(q) || c.email.toLowerCase().includes(q));
  }, [cuentas, filtro, buscar]);

  const guardar = async (c: CuentaAdmin, plan: string, pagadoHasta: string | null) => {
    try {
      const nueva = await api.guardarCuentaAdmin(c.id, { plan, pagadoHasta });
      setCuentas((lista) => lista?.map((x) => (x.id === c.id ? nueva : x)) ?? null);
      setEditando(null);
      avisar(pagadoHasta ? `${c.nombre}: plan ${nueva.planNombre}, pagado hasta ${fechaCorta(pagadoHasta)}` : `${c.nombre}: cuenta desactivada`);
    } catch (err) { avisar(mensajeDe(err)); }
  };

  const generarClave = async (c: CuentaAdmin) => {
    try {
      const { clave } = await api.claveTemporalAdmin(c.id);
      setTemporal({ nombre: c.nombre, email: c.email, clave });
      setEditando(null);
    } catch (err) { avisar(mensajeDe(err)); }
  };

  const copiar = async (texto: string) => {
    try { await navigator.clipboard.writeText(texto); avisar("Copiado"); }
    catch { avisar("No se pudo copiar: seleccioná el texto y copialo a mano."); }
  };

  return (
    <section className="panel">
      <div className="panel-h">
        <h2>Cuentas</h2>
        <div className="barra-admin">
          <div className="segmentado" role="group" aria-label="Qué cuentas mostrar">
            <button type="button" aria-pressed={filtro === "atender"} onClick={() => setFiltro("atender")}>
              Para atender{paraAtender > 0 && <span className="contador">{paraAtender}</span>}
            </button>
            <button type="button" aria-pressed={filtro === "todas"} onClick={() => setFiltro("todas")}>
              Todas{cuentas && <span className="contador">{cuentas.length}</span>}
            </button>
          </div>
          <label htmlFor="buscar-cuenta" className="sr">Buscar cuenta</label>
          <input id="buscar-cuenta" className="buscar" type="search" placeholder="Buscar por nombre o email"
            value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          <button type="button" className="btn" onClick={cargar}>Actualizar</button>
        </div>
      </div>

      {temporal && (
        <div className="clave-temporal" role="status">
          <div>
            <div>Contraseña temporal de <strong>{temporal.nombre}</strong> <span className="tenue">({temporal.email})</span>:</div>
            <div className="clave mono seleccionable">{temporal.clave}</div>
            <small className="tenue">
              Pasásela por WhatsApp o en persona. No se vuelve a mostrar: si la perdés, generá otra.
              Al ingresar con ella, la aplicación le pide elegir una nueva. Sus sesiones abiertas se cerraron.
            </small>
          </div>
          <div className="acciones">
            <button type="button" className="btn" onClick={() => copiar(temporal.clave)}>Copiar</button>
            <button type="button" className="btn fantasma" onClick={() => setTemporal(null)}>Listo</button>
          </div>
        </div>
      )}

      <div className="tabla-envoltura">
        <table className="ancha">
          <thead>
            <tr>
              <th>Cuenta</th><th>Alta</th><th>Plan</th><th className="d">Profesionales</th>
              <th>Pagado hasta</th><th>Estado</th><th />
            </tr>
          </thead>
          <tbody>
            {cuentas === null ? (
              <tr><td colSpan={7} className="vacio">Cargando…</td></tr>
            ) : visibles.length === 0 ? (
              <tr><td colSpan={7} className="vacio">
                {buscar ? "Ninguna cuenta coincide con la búsqueda." : filtro === "atender" ? "No hay cuentas para atender: todas están al día." : "Todavía no hay cuentas."}
              </td></tr>
            ) : visibles.map((c) => editando === c.id ? (
              <FilaEdicion key={c.id} cuenta={c} planes={planes} esYo={c.id === miId}
                onGuardar={(plan, hasta) => guardar(c, plan, hasta)} onCancelar={() => setEditando(null)}
                onClaveTemporal={() => generarClave(c)} />
            ) : (
              <tr key={c.id}>
                <td className="celda-cuenta">
                  <div>{c.nombre}{c.admin && <span className="pill neutro">Admin</span>}</div>
                  <div className="tenue">{c.email}</div>
                </td>
                <td className="mono">{fechaCorta(c.creado)}</td>
                <td>{c.planNombre}</td>
                <td className={`d mono${c.profesionales > c.limiteProfesionales ? " excedido" : ""}`}
                  title={c.profesionales > c.limiteProfesionales ? "Tiene más profesionales que los que permite su plan" : undefined}>
                  {c.profesionales} / {c.limiteProfesionales}
                </td>
                <td className="mono">{c.admin ? <span className="tenue">—</span> : c.pagadoHasta ? fechaCorta(c.pagadoHasta) : <span className="tenue">—</span>}</td>
                <td>
                  {c.admin ? <span className="pill g">Siempre activa</span> : (
                    <span className={`pill ${ESTADOS[c.estado].clase}`}>
                      {ESTADOS[c.estado].texto}
                      {c.estado === "gracia" && c.diasParaBloqueo !== null &&
                        ` · se bloquea en ${c.diasParaBloqueo} ${c.diasParaBloqueo === 1 ? "día" : "días"}`}
                    </span>
                  )}
                </td>
                <td><div className="acciones">
                  <button type="button" className={`btn ${c.estado === "pendiente" && !c.admin ? "primario" : "fantasma"}`}
                    onClick={() => setEditando(c.id)}>
                    {c.admin ? "Editar" : c.estado === "pendiente" ? "Activar" : c.estado === "activa" ? "Editar" : "Registrar pago"}
                  </button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function FilaEdicion({ cuenta, planes, esYo, onGuardar, onCancelar, onClaveTemporal }: {
  cuenta: CuentaAdmin; planes: Plan[]; esYo: boolean;
  onGuardar: (plan: string, pagadoHasta: string | null) => void; onCancelar: () => void; onClaveTemporal: () => void;
}) {
  const [plan, setPlan] = useState(cuenta.plan);
  // Al activar o registrar un pago se propone +1 mes; al editar una cuenta al día, se deja la fecha que tiene.
  const [hasta, setHasta] = useState(cuenta.estado === "activa" && cuenta.pagadoHasta ? cuenta.pagadoHasta : proximoVencimiento(cuenta.pagadoHasta));
  const limite = planes.find((p) => p.id === plan)?.limiteProfesionales;

  return (
    <tr className="editando">
      <td className="celda-cuenta">
        <div>{cuenta.nombre}</div>
        <div className="tenue">{cuenta.email}</div>
        {!esYo && (
          <div className="olvido-clave" title="Para quien olvidó su contraseña: genera una temporal y cierra sus sesiones">
            <BotonConfirmar texto="Contraseña temporal" confirmar="¿Generar una nueva?" onConfirmar={onClaveTemporal} />
          </div>
        )}
      </td>
      <td className="mono">{fechaCorta(cuenta.creado)}</td>
      <td>
        <label htmlFor={`plan-${cuenta.id}`} className="sr">Plan</label>
        <select id={`plan-${cuenta.id}`} value={plan} onChange={(e) => setPlan(e.target.value)}>
          {planes.map((p) => <option key={p.id} value={p.id}>{p.nombre} ({p.limiteProfesionales})</option>)}
        </select>
      </td>
      <td className={`d mono${limite !== undefined && cuenta.profesionales > limite ? " excedido" : ""}`}>
        {cuenta.profesionales} / {limite ?? "?"}
      </td>
      <td colSpan={2}>
        <div className="editar-pago">
          <label htmlFor={`hasta-${cuenta.id}`} className="sr">Pagado hasta</label>
          <CampoFecha id={`hasta-${cuenta.id}`} value={hasta} onChange={setHasta} required />
          <button type="button" className="btn" title="Suma un mes a la fecha" onClick={() => setHasta(sumarMes(hasta || hoy()))}>+1 mes</button>
        </div>
      </td>
      <td><div className="acciones">
        {cuenta.pagadoHasta && !cuenta.admin && !esYo && (
          <BotonConfirmar texto="Desactivar" confirmar="¿Desactivar?" onConfirmar={() => onGuardar(plan, null)} />
        )}
        <button type="button" className="btn fantasma" onClick={onCancelar}>Cancelar</button>
        <button type="button" className="btn primario" disabled={!hasta} onClick={() => onGuardar(plan, hasta)}>Guardar</button>
      </div></td>
    </tr>
  );
}
