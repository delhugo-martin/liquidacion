import { useState } from "react";
import type { Prestacion } from "../tipos";
import { fechaCorta, pesos } from "../formato";
import { BotonConfirmar } from "./BotonConfirmar";

/** Cuántos registros se muestran por página: dibujar miles de filas juntas vuelve lenta la pantalla. */
const POR_PAGINA = 15;

export function TablaPrestaciones({ titulo, filas, total, busqueda, obra, editandoId, onEditar, onBorrar }: {
  titulo: string;
  /** Las que se muestran: si hay una búsqueda, solo las que coinciden. */
  filas: Prestacion[];
  /** Cuántas hay en el período, sin contar la búsqueda. */
  total: number;
  busqueda: string;
  obra: string;
  editandoId?: string;
  onEditar: (p: Prestacion) => void;
  onBorrar: (p: Prestacion) => void;
}) {
  const [pedida, setPedida] = useState(1);
  const paginas = Math.max(1, Math.ceil(filas.length / POR_PAGINA));
  const pagina = Math.min(pedida, paginas); // si se borraron registros, la página pedida puede ya no existir
  const desde = (pagina - 1) * POR_PAGINA;
  const visibles = filas.slice(desde, desde + POR_PAGINA);

  // El subtotal es de todas las filas (del período o de la búsqueda), no solo de las de esta página.
  const subtotal = filas.reduce((s, p) => s + p.monto, 0);

  return (
    <section className="panel">
      <div className="panel-h">
        <h2>{titulo}</h2>
        <span className="estado">{busqueda && `${filas.length} de `}{total} {total === 1 ? "registro" : "registros"}</span>
      </div>
      <div className="tabla-envoltura">
        <table className="ancha">
          <thead>
            <tr>
              <th>Plan</th><th>N° afiliado</th><th>Apellido y nombre</th><th>Fecha</th><th>Práctica</th>
              <th className="d">Cód.</th><th className="d">Monto</th><th>Cond. IVA</th><th>Marca</th><th />
            </tr>
          </thead>
          <tbody>
            {filas.length === 0 ? (
              <tr><td colSpan={10} className="vacio">
                {busqueda && total > 0
                  ? `Ninguna de las ${titulo.toLowerCase()} de este período coincide con “${busqueda}”.`
                  : `No hay ${titulo.toLowerCase()} de ${obra} en este período.`}
              </td></tr>
            ) : visibles.map((p) => (
              <tr key={p.id} className={p.id === editandoId ? "editando" : ""}>
                <td className="mono">{p.plan}</td>
                <td className="mono">{p.afiliado}</td>
                <td>{p.paciente}</td>
                <td className="mono">{fechaCorta(p.fecha)}</td>
                <td>{p.practica}</td>
                <td className="mono d">{p.codigo}</td>
                <td className="mono d">{pesos(p.monto)}</td>
                <td><span className={`pill ${p.iva === "GRAVADO" ? "g" : "ng"}`}>{p.iva === "GRAVADO" ? "Gravado" : "No gravado"}</span></td>
                <td className="marca">{p.marca}</td>
                <td><div className="acciones">
                  <button className="btn fantasma" onClick={() => { onEditar(p); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Editar</button>
                  <BotonConfirmar onConfirmar={() => onBorrar(p)} />
                </div></td>
              </tr>
            ))}
          </tbody>
          {filas.length > 0 && (
            <tfoot><tr><td colSpan={6}>{busqueda ? "Subtotal de la búsqueda" : "Subtotal"}{paginas > 1 && ` (los ${filas.length} registros)`}</td><td className="mono d">{pesos(subtotal)}</td><td colSpan={3} /></tr></tfoot>
          )}
        </table>
      </div>
      {paginas > 1 && (
        <nav className="paginacion" aria-label={`Páginas de ${titulo.toLowerCase()}`}>
          <span className="estado">{desde + 1} a {desde + visibles.length} de {filas.length}</span>
          <span className="espacio" />
          <button type="button" className="btn" disabled={pagina === 1} onClick={() => setPedida(1)}>Primera</button>
          <button type="button" className="btn" disabled={pagina === 1} onClick={() => setPedida(pagina - 1)}>Anterior</button>
          <span className="pagina" aria-live="polite">Página {pagina} de {paginas}</span>
          <button type="button" className="btn" disabled={pagina === paginas} onClick={() => setPedida(pagina + 1)}>Siguiente</button>
          <button type="button" className="btn" disabled={pagina === paginas} onClick={() => setPedida(paginas)}>Última</button>
        </nav>
      )}
    </section>
  );
}
