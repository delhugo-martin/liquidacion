import { useCallback, useEffect, useMemo, useState } from "react";
import { CampoFecha } from "./componentes/CampoFecha";
import { api } from "./api";
import type { EstadoCopia, Afiliado, Arancel, Unidad, ObraSocial, Periodo, Prestacion, Profesional, Usuario } from "./tipos";
import { avisar, fechaCorta, isoATexto, mensajeDe, paraBuscar, pesos } from "./formato";
import { Profesionales } from "./componentes/Profesionales";
import { ObrasSociales } from "./componentes/ObrasSociales";
import { FormPrestacion } from "./componentes/FormPrestacion";
import { TablaPrestaciones } from "./componentes/TablaPrestaciones";
import { Aranceles } from "./componentes/Aranceles";
import { Administracion } from "./componentes/Administracion";
import { CambiarClave } from "./CambiarClave";
import { CopiaSeguridad } from "./componentes/CopiaSeguridad";

/** Lee y guarda en el navegador preferencias simples (último profesional, período). */
const recordar = {
  leer: (k: string) => { try { return localStorage.getItem(`fact.${k}`) ?? ""; } catch { return ""; } },
  guardar: (k: string, v: string) => { try { localStorage.setItem(`fact.${k}`, v); } catch { /* sin almacenamiento */ } },
};

type Vista = "facturacion" | "admin" | "clave" | "copia";

export function Facturacion({ usuario, onSalir, onCuenta, onDatosReemplazados }: {
  usuario: Usuario; onSalir: () => void; onCuenta: (u: Usuario) => void;
  /** Se restauró una copia de seguridad: hay que volver a cargar todo. */
  onDatosReemplazados: () => void;
}) {
  const [profesionales, setProfesionales] = useState<Profesional[] | null>(null);
  const [profId, setProfId] = useState(recordar.leer("profesional"));
  const [verProfesionales, setVerProfesionales] = useState(false);
  const [vista, setVista] = useState<Vista>("facturacion");
  const alternar = (v: Vista) => setVista((actual) => (actual === v ? "facturacion" : v));
  const [copia, setCopia] = useState<EstadoCopia | null>(null);
  const [copiaPospuesta, setCopiaPospuesta] = useState(false);

  const [obras, setObras] = useState<ObraSocial[]>([]);
  const [osId, setOsId] = useState("");

  const [periodo, setPeriodo] = useState<Periodo>({ desde: recordar.leer("desde"), hasta: recordar.leer("hasta") });
  const [prestaciones, setPrestaciones] = useState<Prestacion[]>([]);
  const [aranceles, setAranceles] = useState<Arancel[]>([]);
  const [unidades, setUnidades] = useState<Unidad[]>([]);
  const [afiliados, setAfiliados] = useState<Afiliado[]>([]);
  const [editando, setEditando] = useState<Prestacion | null>(null);
  const [nombreArchivo, setNombreArchivo] = useState("");
  const [formato, setFormato] = useState<"xlsx" | "csv">(recordar.leer("formato") === "csv" ? "csv" : "xlsx");

  // Cómo se ven las tablas (no cambia los totales del período ni lo que se exporta)
  const [orden, setOrden] = useState<"nuevas" | "viejas">(recordar.leer("orden") === "viejas" ? "viejas" : "nuevas");
  const [busqueda, setBusqueda] = useState("");

  // --- Carga de datos ---

  const cargarProfesionales = useCallback(async () => {
    try {
      const lista = await api.profesionales();
      setProfesionales(lista);
      setProfId((actual) => (lista.some((p) => p.id === actual) ? actual : lista[0]?.id ?? ""));
    } catch (err) { avisar(mensajeDe(err)); setProfesionales([]); }
  }, []);

  const cargarObras = useCallback(async (pid: string) => {
    if (!pid) { setObras([]); setOsId(""); return; }
    try {
      const lista = await api.obrasSociales(pid);
      setObras(lista);
      setOsId((actual) => (lista.some((o) => o.id === actual) ? actual : lista[0]?.id ?? ""));
    } catch (err) { avisar(mensajeDe(err)); }
  }, []);

  const cargarDatosOs = useCallback(async (id: string, p: Periodo) => {
    if (!id) { setPrestaciones([]); setAranceles([]); setUnidades([]); setAfiliados([]); return; }
    try {
      const [pr, ar, un, af] = await Promise.all([api.prestaciones(id, p), api.aranceles(id), api.unidades(id), api.afiliados(id)]);
      setPrestaciones(pr); setAranceles(ar); setUnidades(un); setAfiliados(af);
    } catch (err) { avisar(mensajeDe(err)); }
  }, []);

  const cargarCopia = useCallback(() => { api.estadoCopia().then(setCopia, () => {}); }, []);

  const guardarCopia = async () => {
    try {
      const r = await api.guardarCopia();
      if (r.guardado) { avisar(`Copia guardada en ${r.guardado}`); cargarCopia(); }
    } catch (err) { avisar(mensajeDe(err)); }
  };

  useEffect(() => { cargarProfesionales(); cargarCopia(); }, [cargarProfesionales, cargarCopia]);
  useEffect(() => { recordar.guardar("profesional", profId); setEditando(null); cargarObras(profId); }, [profId, cargarObras]);
  useEffect(() => { setEditando(null); cargarDatosOs(osId, periodo); }, [osId, periodo, cargarDatosOs]);
  useEffect(() => { setNombreArchivo(""); setBusqueda(""); }, [osId]);

  const refrescar = () => { cargarDatosOs(osId, periodo); cargarObras(profId); };

  // --- Resumen ---

  const resumen = useMemo(() => {
    const consultas = prestaciones.filter((p) => p.tipo === "consulta");
    const practicas = prestaciones.filter((p) => p.tipo === "practica");
    const suma = (l: Prestacion[]) => l.reduce((s, p) => s + p.monto, 0);
    const gravado = suma(prestaciones.filter((p) => p.iva === "GRAVADO"));
    const noGravado = suma(prestaciones.filter((p) => p.iva === "NO GRAVADO"));
    return { consultas, practicas, gravado, noGravado, total: gravado + noGravado };
  }, [prestaciones]);

  // --- Búsqueda y orden de las tablas ---

  // Texto donde se busca, por prestación: nombre y n° de afiliado (con y sin barra). Se arma una sola vez por carga.
  const indice = useMemo(
    () => new Map(prestaciones.map((p) => [p.id, paraBuscar(`${p.paciente} ${p.afiliado} ${p.afiliado.replace(/[^\p{L}\p{N}]/gu, "")}`)])),
    [prestaciones]);

  const visibles = useMemo(() => {
    // Tienen que estar todas las palabras, en cualquier orden: "ana perez" encuentra "PÉREZ ANA".
    const palabras = paraBuscar(busqueda).split(/[\s,]+/).filter(Boolean);
    const ver = (filas: Prestacion[]) => {
      const f = palabras.length ? filas.filter((p) => palabras.every((w) => indice.get(p.id)!.includes(w))) : filas;
      return orden === "viejas" ? [...f].reverse() : f; // la app las entrega de la más nueva a la más vieja
    };
    return { consultas: ver(resumen.consultas), practicas: ver(resumen.practicas) };
  }, [resumen, indice, busqueda, orden]);
  const vistaTabla = `${osId}-${periodo.desde}-${periodo.hasta}-${orden}-${busqueda}`; // si cambia, se vuelve a la página 1

  const cambiarPeriodo = (p: Periodo) => {
    recordar.guardar("desde", p.desde); recordar.guardar("hasta", p.hasta); setPeriodo(p);
  };

  const borrar = async (p: Prestacion) => {
    try {
      await api.borrarPrestacion(p.id);
      if (editando?.id === p.id) setEditando(null);
      avisar("Prestación borrada"); refrescar();
    } catch (err) { avisar(mensajeDe(err)); }
  };

  const profesional = profesionales?.find((p) => p.id === profId);
  const obra = obras.find((o) => o.id === osId);
  // Nombre sugerido para el CSV, ej. "DASPU 01-11-26 al 30-11-26"; se usa si el campo queda vacío
  const fechaArchivo = (iso: string) => isoATexto(iso).replace(/\//g, "-");
  const nombreSugerido = obra
    ? [obra.nombre, periodo.desde ? `desde ${fechaArchivo(periodo.desde)}` : "", periodo.hasta ? `al ${fechaArchivo(periodo.hasta)}` : ""]
      .filter(Boolean).join(" ")
    : "";

  // --- Pantalla ---

  return (
    <div className="contenedor">
      <header className="encabezado">
        <div className="titulo">
          <div className="eyebrow">Facturación por obra social</div>
          {profesionales && profesionales.length > 0 ? (
            <div className="selector-prof">
              <label htmlFor="prof" className="sr">Profesional</label>
              <select id="prof" value={profId} onChange={(e) => setProfId(e.target.value)}>
                {profesionales.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
              <button className="btn" onClick={() => setVerProfesionales((v) => !v)}>
                {verProfesionales ? "Cerrar" : "Profesionales"}
              </button>
            </div>
          ) : (
            <h1>Bienvenido/a, {usuario.nombre}</h1>
          )}
        </div>
        <div className="cuenta">
          <span>{usuario.email}</span>
          <span className="plan" title="Profesionales que permite tu plan">
            Plan {usuario.planNombre} · hasta {usuario.limiteProfesionales} {usuario.limiteProfesionales === 1 ? "profesional" : "profesionales"}
          </span>
          {usuario.admin && (
            <button className={`btn${vista === "admin" ? " primario" : ""}`} onClick={() => alternar("admin")}>
              {vista === "admin" ? "Volver a facturación" : "Administrar cuentas"}
            </button>
          )}
          <button className={`btn fantasma${vista === "copia" ? " activo" : ""}`} aria-pressed={vista === "copia"}
            onClick={() => alternar("copia")}>Copia de seguridad</button>
          <button className={`btn fantasma${vista === "clave" ? " activo" : ""}`} aria-pressed={vista === "clave"}
            onClick={() => alternar("clave")}>Cambiar contraseña</button>
          <button className="btn fantasma" onClick={onSalir}>Salir</button>
        </div>
      </header>

      {usuario.estado === "gracia" && usuario.diasParaBloqueo !== null && (
        <div className="cartel-pago" role="alert">
          <strong>Tu suscripción venció el {fechaCorta(usuario.pagadoHasta!)}.</strong>{" "}
          {usuario.diasParaBloqueo === 1
            ? "Hoy es el último día para abonar: mañana la cuenta se bloquea."
            : `Te quedan ${usuario.diasParaBloqueo} días para abonar antes de que la cuenta se bloquee.`}{" "}
          Tus datos no se pierden: siguen guardados en esta PC.
        </div>
      )}

      {vista === "facturacion" && copia?.recordar && !copiaPospuesta && (
        <div className="cartel-copia" role="status">
          <p>
            <strong>
              {copia.ultimaCopia
                ? `Hace ${Math.floor((Date.now() - Date.parse(copia.ultimaCopia)) / 86_400_000)} días que no guardás una copia de seguridad.`
                : "Todavía no guardaste ninguna copia de seguridad."}
            </strong>{" "}
            Tus datos están solo en esta computadora: si se rompe, se pierden. Guardá la copia en un pendrive o en Drive.
          </p>
          <div className="acciones">
            <button type="button" className="btn primario" onClick={guardarCopia}>Guardar copia ahora</button>
            <button type="button" className="btn fantasma" onClick={() => setCopiaPospuesta(true)}>Más tarde</button>
          </div>
        </div>
      )}

      {vista === "copia" ? (
        <CopiaSeguridad estado={copia} onGuardar={guardarCopia} onRestaurada={onDatosReemplazados} />
      ) : vista === "clave" ? (
        <div className="cambiar-clave">
          <CambiarClave usuario={usuario} onCancelar={() => setVista("facturacion")} onListo={(u) => {
            onCuenta(u); setVista("facturacion");
            avisar("Contraseña cambiada. Se cerró la sesión en las otras computadoras.");
          }} />
        </div>
      ) : vista === "admin" && usuario.admin ? (
        <Administracion miId={usuario.id} />
      ) : profesionales === null ? (
        <div className="cargando">Cargando…</div>
      ) : profesionales.length === 0 || verProfesionales ? (
        <Profesionales
          lista={profesionales}
          onCambio={async (nuevoId) => { await cargarProfesionales(); if (nuevoId) setProfId(nuevoId); setVerProfesionales(false); }}
          primeraVez={profesionales.length === 0}
        />
      ) : (
        <>
          <ObrasSociales
            profesionalId={profId}
            obras={obras}
            seleccionada={osId}
            onSeleccionar={setOsId}
            onCambio={async (nuevaId) => { await cargarObras(profId); if (nuevaId) setOsId(nuevaId); }}
          />

          {!obra ? (
            <section className="panel vacio">
              Agregá la primera obra social de {profesional?.nombre} con el botón <strong>+ Obra social</strong>.
            </section>
          ) : (
            <>
              <div className="barra">
                <div className="campo angosto">
                  <label htmlFor="desde">Desde</label>
                  <CampoFecha id="desde" value={periodo.desde} onChange={(desde) => cambiarPeriodo({ ...periodo, desde })} />
                </div>
                <div className="campo angosto">
                  <label htmlFor="hasta">Hasta</label>
                  <CampoFecha id="hasta" value={periodo.hasta} onChange={(hasta) => cambiarPeriodo({ ...periodo, hasta })} />
                </div>
                <button className="btn" onClick={() => cambiarPeriodo({ desde: "", hasta: "" })}>Ver todo</button>
                <span className="espacio" />
                {prestaciones.length > 0 && (
                  <>
                    <div className="campo nombre-archivo">
                      <label htmlFor="nombreArchivo">Nombre del archivo</label>
                      <input id="nombreArchivo" value={nombreArchivo} onChange={(e) => setNombreArchivo(e.target.value)}
                        placeholder={nombreSugerido} maxLength={120} autoComplete="off" />
                    </div>
                    <div className="campo formato-archivo">
                      <label htmlFor="formato">Formato</label>
                      <select id="formato" value={formato}
                        onChange={(e) => { const f = e.target.value as "xlsx" | "csv"; setFormato(f); recordar.guardar("formato", f); }}>
                        <option value="xlsx">Excel (.xlsx)</option>
                        <option value="csv">CSV (.csv)</option>
                      </select>
                    </div>
                    <button className="btn" onClick={async () => {
                      try {
                        const ruta = await api.exportar(osId, periodo, nombreArchivo || nombreSugerido, formato);
                        if (ruta) avisar(`Planilla guardada en ${ruta}`);
                      } catch (err) { avisar(mensajeDe(err)); }
                    }}>Exportar</button>
                  </>
                )}
              </div>

              <section className="resumen" aria-label="Resumen del período">
                <div><span className="k">Consultas</span><span className="v">{resumen.consultas.length}</span></div>
                <div><span className="k">Prácticas</span><span className="v">{resumen.practicas.length}</span></div>
                <div><span className="k">Gravado</span><span className="v">{pesos(resumen.gravado)}</span></div>
                <div><span className="k">No gravado</span><span className="v">{pesos(resumen.noGravado)}</span></div>
                <div className="total"><span className="k">Total a facturar</span><span className="v">{pesos(resumen.total)}</span></div>
              </section>

              <FormPrestacion
                key={`${osId}-${editando?.id ?? "nueva"}`}
                obraSocialId={osId}
                aranceles={aranceles}
                afiliados={afiliados}
                editando={editando}
                onGuardado={() => {
                  if (!editando) setBusqueda(""); // que lo recién agregado no quede escondido por la búsqueda
                  setEditando(null); refrescar();
                }}
                onCancelar={() => setEditando(null)}
              />

              {prestaciones.length > 0 && (
                <div className="barra">
                  <div className="campo buscador">
                    <label htmlFor="buscar">Buscar</label>
                    <input id="buscar" type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
                      placeholder="Nombre o n° de afiliado" autoComplete="off" />
                  </div>
                  <div className="campo orden">
                    <label htmlFor="orden">Orden</label>
                    <select id="orden" value={orden}
                      onChange={(e) => { const o = e.target.value as "nuevas" | "viejas"; setOrden(o); recordar.guardar("orden", o); }}>
                      <option value="nuevas">Más nuevas primero</option>
                      <option value="viejas">Más viejas primero</option>
                    </select>
                  </div>
                </div>
              )}

              <TablaPrestaciones key={`consultas-${vistaTabla}`} titulo="Consultas" filas={visibles.consultas}
                total={resumen.consultas.length} busqueda={busqueda.trim()} obra={obra.nombre}
                editandoId={editando?.id} onEditar={setEditando} onBorrar={borrar} />
              <TablaPrestaciones key={`practicas-${vistaTabla}`} titulo="Prácticas" filas={visibles.practicas}
                total={resumen.practicas.length} busqueda={busqueda.trim()} obra={obra.nombre}
                editandoId={editando?.id} onEditar={setEditando} onBorrar={borrar} />

              <Aranceles key={obra.id} obraSocial={obra} aranceles={aranceles} unidades={unidades} onCambio={() => cargarDatosOs(osId, periodo)}
                onBorrarObra={async () => {
                  try { await api.borrarObraSocial(obra.id); avisar("Obra social borrada"); setOsId(""); cargarObras(profId); }
                  catch (err) { avisar(mensajeDe(err)); }
                }} />
            </>
          )}
        </>
      )}
    </div>
  );
}
