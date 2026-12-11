/**
 * Cómo comunicarse con el administrador (lo ve quien olvidó la contraseña o necesita activar la cuenta).
 * ⚠ Completar antes de armar el instalador. Si queda vacío, se muestra un texto genérico.
 */
export const CONTACTO = {
  /** Número para WhatsApp con código de país y sin espacios ni signos, ej. "5493811234567". */
  whatsapp: "",
  email: "",
};

export const enlaceWhatsApp = (texto: string) =>
  `https://wa.me/${CONTACTO.whatsapp}?text=${encodeURIComponent(texto)}`;
