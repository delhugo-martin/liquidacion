export type Tipo = "consulta" | "practica";
export type Iva = "GRAVADO" | "NO GRAVADO";

/** La cuenta del facturista (viene de la nube): datos, plan y cuántos profesionales permite. */
export interface Usuario {
  id: string; email: string; nombre: string;
  plan: string; planNombre: string; limiteProfesionales: number; profesionales: number;
  admin: boolean;
  /** Último día pagado (AAAA-MM-DD), o null si nunca se activó. */
  pagadoHasta: string | null;
  /** activa: al día · gracia: venció pero todavía puede usarla · pendiente: sin activar · vencida: bloqueada */
  estado: EstadoCuenta;
  /** Solo en gracia: días que le quedan antes de bloquearse. */
  diasParaBloqueo: number | null;
  /** Ingresó con una contraseña temporal: tiene que elegir una nueva antes de seguir. */
  debeCambiarClave: boolean;
}
export type EstadoCuenta = "activa" | "gracia" | "pendiente" | "vencida";
/** Una cuenta, vista desde administración. */
export interface CuentaAdmin extends Usuario { creado: string }
export interface Plan { id: string; nombre: string; limiteProfesionales: number }
export interface Profesional { id: string; nombre: string; matricula: string; cuit: string }
export interface ObraSocial { id: string; nombre: string; cantidad: number }
/** `monto` es siempre en pesos: el fijo, o cantidad × valor de la unidad. */
export interface Arancel {
  id: string; tipo: Tipo; codigo: string; nombre: string; monto: number;
  unidadId: string | null; cantidad: number | null; unidad: string | null;
}
export interface Unidad { id: string; nombre: string; valor: number }
export interface Afiliado { afiliado: string; paciente: string; plan: string; marca: string }

export interface PrestacionDatos {
  tipo: Tipo;
  fecha: string; // AAAA-MM-DD
  plan: string;
  afiliado: string;
  paciente: string;
  codigo: string;
  practica: string;
  monto: number;
  iva: Iva;
  marca: string;
}
export interface Prestacion extends PrestacionDatos { id: string }

export interface Periodo { desde: string; hasta: string }

/** Copias de seguridad: cuándo fue la última y si hay que recordarla. */
export interface EstadoCopia { ultimaCopia: string | null; prestaciones: number; recordar: boolean }

/** Versión instalada y, si ya se bajó una más nueva, cuál. */
export type EstadoActualizacion = { instalada: string } & ({ estado: "nada" } | { estado: "lista"; nueva: string });
