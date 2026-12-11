// ============================================================================
//  DATOS DEL SITIO: lo que hay que completar antes de publicar está acá.
// ============================================================================

/** Número de WhatsApp en formato internacional, sin + ni espacios: 549 + característica sin 0 + número sin 15. */
export const WHATSAPP = "5493543650090";

/** Email de contacto. */
export const EMAIL = "delhugomartin@gmail.com";

/**
 * Página de descarga: la última versión publicada en GitHub Releases (la misma de donde se actualiza la app),
 * así no hay que tocar el sitio en cada versión nueva.
 */
export const DESCARGA_WINDOWS = "https://github.com/delhugo-martin/liquidacion-releases/releases/latest/download/Liquidacion-Setup.exe";

/**
 * Términos y privacidad: mientras sea false, las páginas legales muestran el aviso de BORRADOR.
 * Ponelo en true cuando un abogado los haya revisado (y completá lo que esté entre corchetes).
 */
export const LEGALES_REVISADOS = false;

export interface Plan {
  nombre: string;
  para: string;
  precioMensual: number;
  /** Tiene que coincidir con la tabla `planes` de la nube. */
  profesionales: number;
  destacado?: boolean;
  /** Se puede probar gratis antes de pagar. */
  pruebaGratis?: boolean;
}

export const PLANES: Plan[] = [
  { nombre: "Básico", para: "Para quien factura a pocos médicos.", precioMensual: 5000, profesionales: 3, destacado: true, pruebaGratis: true },
  { nombre: "Profesional", para: "Para estudios de facturación.", precioMensual: 7000, profesionales: 5 },
];

/** El plan que se puede probar gratis. */
export const PLAN_PRUEBA = PLANES.find((p) => p.pruebaGratis);

// ----------------------------------------------------------------------------

export const enlaceWhatsApp = (texto = "Hola, quiero consultar por Liquidación") =>
  `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`;

export const enlaceEmail = (asunto = "Consulta por Liquidación") =>
  `mailto:${EMAIL}?subject=${encodeURIComponent(asunto)}`;

export const pesos = (n: number) => `$ ${n.toLocaleString("es-AR")}`;
