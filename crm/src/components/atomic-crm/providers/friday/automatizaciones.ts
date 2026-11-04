import { usuarioActual } from "./dataProvider";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

async function pedir(ruta: string, opciones: RequestInit = {}) {
  const respuesta = await fetch(`${API}/crm${ruta}`, {
    ...opciones,
    headers: {
      "Content-Type": "application/json",
      "X-Usuario": usuarioActual(),
      ...(opciones.headers as Record<string, string>),
    },
  });
  if (!respuesta.ok) {
    let mensaje = `${respuesta.status} ${respuesta.statusText}`;
    try {
      const cuerpo = await respuesta.json();
      if (cuerpo?.message) mensaje = cuerpo.message;
    } catch {
      /* el cuerpo no era JSON */
    }
    throw new Error(mensaje);
  }
  return respuesta.json();
}

export type TipoDeCampo = "texto" | "numero" | "lista";

export interface Campo {
  codigo: string;
  nombre: string;
  tipo: TipoDeCampo;
}

export interface Disparador {
  codigo: string;
  nombre: string;
  entidad: "oportunidad" | "lead" | "proforma" | "ticket" | "venta";
  tipo: "evento" | "tiempo";
  umbral?: { unidad: "dias" | "horas"; defecto: number; texto: string };
  campos: Campo[];
}

export interface Condicion {
  campo: string;
  operador: string;
  valor?: string | number | string[] | null;
}

export interface Accion {
  tipo: string;
  tras_dias?: number;
  si?: Condicion[];
  para?: string;
  texto?: string;
  titulo?: string;
  dias?: number;
  tipo_tarea?: string;
  asunto?: string;
  cuerpo?: string;
  plantilla?: string;
  variables?: string[];
  etapa?: string;
  comercial?: string;
  secuencia?: string;
  url?: string;
}

export interface Automatizacion {
  id?: string;
  nombre: string;
  descripcion: string | null;
  activa?: boolean;
  disparador: string;
  umbral: number | null;
  condiciones: Condicion[];
  acciones: Accion[];
  repetir_cada_dias: number | null;
  plantilla?: string | null;
  hechas_30d?: number;
  errores_30d?: number;
  ultima?: string | null;
  en_espera?: number;
}

export interface Plantilla extends Automatizacion {
  codigo: string;
}

export interface Catalogo {
  disparadores: Disparador[];
  operadores: { codigo: string; nombre: string }[];
  operadoresPorTipo: Record<TipoDeCampo, string[]>;
  acciones: { codigo: string; nombre: string }[];
  tiposDeTarea: string[];
  plantillas: Plantilla[];
  variables: string[];
  etapas: { codigo: string; nombre: string }[];
  comerciales: { usuario: string; nombre: string }[];
  secuencias: { codigo: string; nombre: string }[];
  plantillasWhatsapp: { nombre: string; cuerpo: string; variables: number }[];
}

export interface Ejecucion {
  id: string;
  automatizacion: string;
  automatizacion_nombre: string;
  evento_tipo: string | null;
  entidad: string;
  entidad_id: string;
  estado: "ok" | "parcial" | "error" | "omitida";
  detalle: { accion: string; estado: string; mensaje: string }[];
  error: string | null;
  ocurrido_en: string;
  pasos: { id: number; indice: number; ejecutar_en: string; estado: string; resultado: string | null }[];
}

export interface Simulacion {
  datos: Record<string, unknown>;
  cumple: boolean;
  falla: string | null;
  acciones: { accion: string; espera: number; para: string | null; texto: string | null }[];
}

export interface Aviso {
  id: string;
  titulo: string;
  texto: string | null;
  enlace: string | null;
  creado_en: string;
  leido_en: string | null;
}

export const catalogoDeAutomatizaciones = (): Promise<Catalogo> =>
  pedir("/automatizaciones/catalogo");

export const automatizaciones = (): Promise<Automatizacion[]> => pedir("/automatizaciones");

export const guardarAutomatizacion = (a: Automatizacion): Promise<Automatizacion> =>
  pedir("/automatizaciones", { method: "POST", body: JSON.stringify(a) });

export const usarPlantilla = (codigo: string): Promise<Automatizacion> =>
  pedir(`/automatizaciones/plantilla/${codigo}`, { method: "POST" });

export const activarAutomatizacion = (id: string, activa: boolean): Promise<Automatizacion> =>
  pedir(`/automatizaciones/${id}/activar`, { method: "POST", body: JSON.stringify({ activa }) });

export const borrarAutomatizacion = (id: string) =>
  pedir(`/automatizaciones/${id}`, { method: "DELETE" });

export const historialDeAutomatizaciones = (
  filtros: { automatizacion?: string; estado?: string } = {},
): Promise<Ejecucion[]> => {
  const busca = new URLSearchParams();
  for (const [k, v] of Object.entries(filtros)) if (v) busca.set(k, v);
  return pedir(`/automatizaciones/historial${busca.size ? `?${busca}` : ""}`);
};

export const reintentarEjecucion = (id: string): Promise<Ejecucion> =>
  pedir(`/automatizaciones/historial/${id}/reintentar`, { method: "POST" });

export const procesarAhora = () => pedir("/automatizaciones/procesar", { method: "POST" });

export const simularAutomatizacion = (regla: Automatizacion, entidad_id: number): Promise<Simulacion> =>
  pedir("/automatizaciones/simular", { method: "POST", body: JSON.stringify({ regla, entidad_id }) });

export const misAvisos = (): Promise<Aviso[]> => pedir("/avisos");

export const marcarAvisoLeido = (id: string): Promise<Aviso[]> =>
  pedir(`/avisos/${id}/leido`, { method: "POST" });

export const marcarTodosLeidos = (): Promise<Aviso[]> => pedir("/avisos/leidos", { method: "POST" });

/** Cómo se lee a quién va algo en la pantalla. */
export function nombreDeDestinatario(para: string | undefined): string {
  if (!para) return "—";
  if (para === "responsable") return "el responsable";
  if (para === "supervisor") return "su supervisor";
  return para.replace(/^usuario:/, "");
}
