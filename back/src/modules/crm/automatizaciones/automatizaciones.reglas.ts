/**
 * Las reglas de las automatizaciones.
 *
 * Puras: qué dispara una regla, si sus condiciones se cumplen, si toca
 * repetirla, si el cliente ya recibió demasiado y si hay un bucle. Es lo que
 * decide si una automatización ayuda o si manda tres correos al mismo cliente
 * un domingo, y tiene que poder probarse sin base de datos ni reloj.
 *
 * Todo lo que llega del cliente —disparador, campos, operadores, acciones— se
 * busca en las listas de aquí. Nada de eso acaba en SQL tal cual.
 */

export type Entidad = 'oportunidad' | 'lead' | 'proforma' | 'ticket' | 'venta';

export type TipoDeCampo = 'texto' | 'numero' | 'lista';

export interface Campo {
  codigo: string;
  nombre: string;
  tipo: TipoDeCampo;
}

const CAMPOS_COMUNES: Campo[] = [
  { codigo: 'marca', nombre: 'Marca', tipo: 'texto' },
  { codigo: 'comercial', nombre: 'Responsable', tipo: 'texto' },
];

const CAMPOS_OPORTUNIDAD: Campo[] = [
  ...CAMPOS_COMUNES,
  { codigo: 'producto', nombre: 'Producto', tipo: 'texto' },
  { codigo: 'monto', nombre: 'Importe', tipo: 'numero' },
  { codigo: 'etapa', nombre: 'Etapa actual', tipo: 'texto' },
  { codigo: 'origen_segmento', nombre: 'Segmento de origen', tipo: 'texto' },
];

export const CAMPOS_POR_ENTIDAD: Record<Entidad, Campo[]> = {
  oportunidad: CAMPOS_OPORTUNIDAD,
  lead: [
    ...CAMPOS_COMUNES,
    { codigo: 'origen_canal', nombre: 'Canal de origen', tipo: 'texto' },
    { codigo: 'temperatura', nombre: 'Temperatura', tipo: 'lista' },
    { codigo: 'puntaje', nombre: 'Puntaje', tipo: 'numero' },
    { codigo: 'estado', nombre: 'Estado', tipo: 'texto' },
  ],
  proforma: [
    ...CAMPOS_OPORTUNIDAD,
    { codigo: 'total', nombre: 'Total de la propuesta', tipo: 'numero' },
  ],
  ticket: [
    { codigo: 'comercial', nombre: 'Responsable', tipo: 'texto' },
    { codigo: 'tipo', nombre: 'Tipo', tipo: 'texto' },
    { codigo: 'prioridad', nombre: 'Prioridad', tipo: 'texto' },
    { codigo: 'canal', nombre: 'Canal', tipo: 'texto' },
    { codigo: 'estado', nombre: 'Estado', tipo: 'texto' },
  ],
  venta: [
    ...CAMPOS_COMUNES,
    { codigo: 'producto', nombre: 'Producto', tipo: 'texto' },
    { codigo: 'monto', nombre: 'Importe', tipo: 'numero' },
    { codigo: 'periodicidad', nombre: 'Periodicidad', tipo: 'texto' },
  ],
};

export interface Disparador {
  codigo: string;
  nombre: string;
  entidad: Entidad;
  /** `evento`: lo escribe un trigger. `tiempo`: lo busca el barrido periódico. */
  tipo: 'evento' | 'tiempo';
  /** Para los de tiempo: en qué se mide el umbral y su valor por defecto. */
  umbral?: { unidad: 'dias' | 'horas'; defecto: number; texto: string };
  /** Campos propios del evento, además de los de la entidad. */
  extra?: Campo[];
}

const DE_ETAPA: Campo[] = [
  { codigo: 'desde', nombre: 'Etapa de la que sale', tipo: 'texto' },
  { codigo: 'hasta', nombre: 'Etapa a la que entra', tipo: 'texto' },
];

export const DISPARADORES: Disparador[] = [
  { codigo: 'oportunidad.creada', nombre: 'Se abre una oportunidad', entidad: 'oportunidad', tipo: 'evento' },
  {
    codigo: 'oportunidad.etapa',
    nombre: 'Una oportunidad cambia de etapa',
    entidad: 'oportunidad',
    tipo: 'evento',
    extra: DE_ETAPA,
  },
  { codigo: 'oportunidad.ganada', nombre: 'Se gana una oportunidad', entidad: 'oportunidad', tipo: 'evento' },
  { codigo: 'oportunidad.perdida', nombre: 'Se pierde una oportunidad', entidad: 'oportunidad', tipo: 'evento' },
  {
    codigo: 'oportunidad.sin_actividad',
    nombre: 'Una oportunidad abierta lleva días sin moverse',
    entidad: 'oportunidad',
    tipo: 'tiempo',
    umbral: { unidad: 'dias', defecto: 14, texto: 'días sin cambio de etapa ni conversación' },
  },
  {
    codigo: 'oportunidad.perdida_hace',
    nombre: 'Una oportunidad perdida cumple días (reactivación)',
    entidad: 'oportunidad',
    tipo: 'tiempo',
    umbral: { unidad: 'dias', defecto: 90, texto: 'días desde que se perdió' },
  },
  { codigo: 'lead.recibido', nombre: 'Entra un lead', entidad: 'lead', tipo: 'evento' },
  {
    codigo: 'lead.sin_respuesta',
    nombre: 'Un lead lleva horas sin respuesta',
    entidad: 'lead',
    tipo: 'tiempo',
    umbral: { unidad: 'horas', defecto: 2, texto: 'horas desde que entró sin primera respuesta' },
  },
  { codigo: 'proforma.enviada', nombre: 'Se envía una propuesta', entidad: 'proforma', tipo: 'evento' },
  { codigo: 'proforma.aceptada', nombre: 'El cliente acepta una propuesta', entidad: 'proforma', tipo: 'evento' },
  { codigo: 'proforma.rechazada', nombre: 'El cliente rechaza una propuesta', entidad: 'proforma', tipo: 'evento' },
  {
    codigo: 'proforma.sin_abrir',
    nombre: 'Una propuesta enviada sigue sin abrirse',
    entidad: 'proforma',
    tipo: 'tiempo',
    umbral: { unidad: 'dias', defecto: 3, texto: 'días desde que se envió' },
  },
  { codigo: 'ticket.creado', nombre: 'Entra un ticket', entidad: 'ticket', tipo: 'evento' },
  {
    codigo: 'ticket.sin_respuesta',
    nombre: 'Un ticket lleva horas sin respuesta',
    entidad: 'ticket',
    tipo: 'tiempo',
    umbral: { unidad: 'horas', defecto: 4, texto: 'horas desde que entró sin primera respuesta' },
  },
  { codigo: 'venta.facturada', nombre: 'Se factura una venta', entidad: 'venta', tipo: 'evento' },
  { codigo: 'venta.cobrada', nombre: 'Se cobra una venta', entidad: 'venta', tipo: 'evento' },
  {
    codigo: 'venta.por_renovar',
    nombre: 'Una venta periódica está por renovarse',
    entidad: 'venta',
    tipo: 'tiempo',
    umbral: { unidad: 'dias', defecto: 30, texto: 'días antes de la renovación' },
  },
];

export function disparador(codigo: unknown): Disparador | undefined {
  return DISPARADORES.find((d) => d.codigo === codigo);
}

/** Los campos sobre los que se puede poner condiciones con un disparador. */
export function camposDe(d: Disparador): Campo[] {
  return [...CAMPOS_POR_ENTIDAD[d.entidad], ...(d.extra ?? [])];
}

// ---------------------------------------------------------------- condiciones

export const OPERADORES = {
  igual: 'es',
  distinto: 'no es',
  en: 'es uno de',
  contiene: 'contiene',
  mayor: 'mayor que',
  menor: 'menor que',
  vacio: 'está vacío',
  no_vacio: 'tiene valor',
} as const;

export type Operador = keyof typeof OPERADORES;

export interface Condicion {
  campo: string;
  operador: Operador;
  valor?: string | number | string[] | null;
}

/** Los operadores que tienen sentido para cada tipo de campo. */
export const OPERADORES_POR_TIPO: Record<TipoDeCampo, Operador[]> = {
  texto: ['igual', 'distinto', 'en', 'contiene', 'vacio', 'no_vacio'],
  lista: ['igual', 'distinto', 'en', 'vacio', 'no_vacio'],
  numero: ['igual', 'distinto', 'mayor', 'menor', 'vacio', 'no_vacio'],
};

const vacio = (v: unknown) => v === null || v === undefined || String(v).trim() === '';

/** Comparación de texto sin mayúsculas ni espacios: «ASCENDRA» es «ascendra ». */
const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();

/**
 * Si una condición se cumple con estos datos.
 *
 * Un campo vacío **no cumple** «mayor que» ni «menor que»: tratar un importe
 * sin poner como cero haría que «importe menor que 500» disparara para cada
 * oportunidad a la que nadie le puso número todavía.
 */
export function cumpleCondicion(c: Condicion, contexto: Record<string, unknown>): boolean {
  const valor = contexto[c.campo];
  switch (c.operador) {
    case 'vacio':
      return vacio(valor);
    case 'no_vacio':
      return !vacio(valor);
    case 'igual':
      return !vacio(valor) && norm(valor) === norm(c.valor);
    case 'distinto':
      return norm(valor) !== norm(c.valor);
    case 'en': {
      const lista = (Array.isArray(c.valor) ? c.valor : String(c.valor ?? '').split(','))
        .map(norm)
        .filter(Boolean);
      return !vacio(valor) && lista.includes(norm(valor));
    }
    case 'contiene':
      return !vacio(valor) && norm(valor).includes(norm(c.valor));
    case 'mayor':
    case 'menor': {
      if (vacio(valor) || vacio(c.valor)) return false;
      const a = Number(valor);
      const b = Number(c.valor);
      if (Number.isNaN(a) || Number.isNaN(b)) return false;
      return c.operador === 'mayor' ? a > b : a < b;
    }
    default:
      return false;
  }
}

/**
 * Si se cumplen todas, y si no, cuál falló primero.
 *
 * La que falló se guarda en el historial: «no se disparó porque el importe era
 * 300» es la respuesta que alguien busca cuando una regla «no funciona».
 */
export function evaluar(
  condiciones: Condicion[],
  contexto: Record<string, unknown>,
): { cumple: boolean; falla?: Condicion } {
  for (const c of condiciones) {
    if (!cumpleCondicion(c, contexto)) return { cumple: false, falla: c };
  }
  return { cumple: true };
}

export function describirCondicion(c: Condicion, campos: Campo[]): string {
  const campo = campos.find((x) => x.codigo === c.campo)?.nombre ?? c.campo;
  const op = OPERADORES[c.operador] ?? c.operador;
  if (c.operador === 'vacio' || c.operador === 'no_vacio') return `${campo} ${op}`;
  const valor = Array.isArray(c.valor) ? c.valor.join(', ') : String(c.valor ?? '');
  return `${campo} ${op} «${valor}»`;
}

// ------------------------------------------------------------------ acciones

export const ACCIONES = {
  crear_tarea: 'Crear una tarea',
  avisar: 'Avisar a alguien en el CRM',
  enviar_correo: 'Mandar un correo al cliente',
  enviar_whatsapp: 'Mandar un WhatsApp con plantilla',
  mover_etapa: 'Mover la oportunidad de etapa',
  asignar: 'Asignar a un comercial',
  iniciar_seguimiento: 'Iniciar una secuencia de seguimiento',
  webhook: 'Avisar a otro sistema (webhook)',
} as const;

export type TipoDeAccion = keyof typeof ACCIONES;

/**
 * A quién va una tarea o un aviso.
 *
 * `responsable` es el comercial de lo que disparó la regla; `supervisor`, el
 * suyo según la jerarquía de equipos —es el escalamiento—. Un usuario fijo va
 * como `usuario:nombre`.
 */
export type Destinatario = 'responsable' | 'supervisor' | `usuario:${string}`;

export interface Accion {
  tipo: TipoDeAccion;
  /** Espera antes de hacerla. Sin espera, se hace al disparar. */
  tras_dias?: number;
  /** Condiciones que se vuelven a mirar al hacerla: la bifurcación. */
  si?: Condicion[];

  // crear_tarea / avisar
  para?: Destinatario;
  texto?: string;
  titulo?: string;
  dias?: number;
  tipo_tarea?: string;
  // enviar_correo
  asunto?: string;
  cuerpo?: string;
  // enviar_whatsapp
  plantilla?: string;
  variables?: string[];
  // mover_etapa
  etapa?: string;
  // asignar
  comercial?: string;
  // iniciar_seguimiento
  secuencia?: string;
  // webhook
  url?: string;
}

/**
 * Los tipos de tarea, los mismos que la agenda del CRM (`defaultTaskTypes`).
 * Con otro valor la tarea se crea pero sale sin icono ni filtro en la agenda.
 */
export const TIPOS_DE_TAREA = [
  'ninguno',
  'llamada',
  'whatsapp',
  'correo',
  'reunion',
  'demostracion',
  'seguimiento',
  'propuesta',
] as const;

/** Qué entidades admite cada acción: mover de etapa sólo tiene sentido con una oportunidad. */
const ACCION_REQUIERE: Partial<Record<TipoDeAccion, Entidad[]>> = {
  mover_etapa: ['oportunidad', 'proforma'],
  iniciar_seguimiento: ['oportunidad', 'proforma'],
  asignar: ['oportunidad', 'lead', 'ticket'],
};

function destinatarioValido(v: unknown): v is Destinatario {
  return (
    v === 'responsable' ||
    v === 'supervisor' ||
    (typeof v === 'string' && /^usuario:\S.{0,119}$/.test(v))
  );
}

export interface DefinicionDeAutomatizacion {
  nombre: string;
  descripcion: string | null;
  disparador: string;
  umbral: number | null;
  condiciones: Condicion[];
  acciones: Accion[];
  repetir_cada_dias: number | null;
}

/**
 * Comprueba una automatización que llega del cliente y la devuelve limpia.
 *
 * Dice **todo** lo que está mal de una vez: el constructor es un formulario
 * largo, y descubrir los errores de uno en uno al guardar hace que la gente
 * deje de usarlo.
 */
export function validarAutomatizacion(entrada: any): {
  definicion?: DefinicionDeAutomatizacion;
  errores: string[];
} {
  const errores: string[] = [];
  const nombre = String(entrada?.nombre ?? '').trim();
  if (!nombre) errores.push('Ponle un nombre.');

  const d = disparador(entrada?.disparador);
  if (!d) errores.push('Elige qué la dispara.');

  let umbral: number | null = null;
  if (d?.tipo === 'tiempo') {
    umbral = Number(entrada?.umbral ?? d.umbral!.defecto);
    if (!Number.isInteger(umbral) || umbral < 1 || umbral > 3650) {
      errores.push(`El umbral va en ${d.umbral!.unidad}, un número entero de 1 en adelante.`);
    }
  }

  const campos = d ? camposDe(d) : [];
  const condiciones: Condicion[] = [];
  const revisarCondiciones = (lista: unknown, donde: string) => {
    const salida: Condicion[] = [];
    for (const [i, c] of (Array.isArray(lista) ? lista : []).entries()) {
      const campo = campos.find((x) => x.codigo === c?.campo);
      if (!campo) {
        errores.push(`${donde} ${i + 1}: el campo «${c?.campo}» no existe para este disparador.`);
        continue;
      }
      if (!OPERADORES_POR_TIPO[campo.tipo].includes(c?.operador)) {
        errores.push(`${donde} ${i + 1}: «${c?.operador}» no sirve con ${campo.nombre}.`);
        continue;
      }
      const sinValor = c.operador === 'vacio' || c.operador === 'no_vacio';
      if (!sinValor && vacio(Array.isArray(c.valor) ? c.valor.join('') : c.valor)) {
        errores.push(`${donde} ${i + 1}: falta el valor de ${campo.nombre}.`);
        continue;
      }
      if (campo.tipo === 'numero' && !sinValor && Number.isNaN(Number(c.valor))) {
        errores.push(`${donde} ${i + 1}: ${campo.nombre} se compara con un número.`);
        continue;
      }
      salida.push({ campo: campo.codigo, operador: c.operador, valor: sinValor ? null : c.valor });
    }
    return salida;
  };
  condiciones.push(...revisarCondiciones(entrada?.condiciones, 'Condición'));

  const acciones: Accion[] = [];
  const lista = Array.isArray(entrada?.acciones) ? entrada.acciones : [];
  if (lista.length === 0) errores.push('Añade al menos una acción.');
  for (const [i, a] of lista.entries()) {
    const n = `Acción ${i + 1}`;
    if (!Object.prototype.hasOwnProperty.call(ACCIONES, a?.tipo)) {
      errores.push(`${n}: tipo desconocido.`);
      continue;
    }
    const tipo = a.tipo as TipoDeAccion;
    const requiere = ACCION_REQUIERE[tipo];
    if (d && requiere && !requiere.includes(d.entidad)) {
      errores.push(`${n}: «${ACCIONES[tipo]}» no se puede hacer sobre un ${d.entidad}.`);
    }
    const tras = a.tras_dias === undefined || a.tras_dias === null || a.tras_dias === '' ? 0 : Number(a.tras_dias);
    if (!Number.isInteger(tras) || tras < 0 || tras > 365) {
      errores.push(`${n}: la espera va de 0 a 365 días.`);
    }
    const limpia: Accion = { tipo, ...(tras > 0 ? { tras_dias: tras } : {}) };
    const si = revisarCondiciones(a.si, `${n}, condición`);
    if (si.length) limpia.si = si;

    const texto = (v: unknown) => String(v ?? '').trim();
    switch (tipo) {
      case 'crear_tarea':
      case 'avisar':
        if (!destinatarioValido(a.para)) errores.push(`${n}: di para quién es.`);
        if (tipo === 'crear_tarea' && !texto(a.texto)) errores.push(`${n}: falta el texto de la tarea.`);
        if (tipo === 'avisar' && !texto(a.titulo)) errores.push(`${n}: falta el título del aviso.`);
        Object.assign(limpia, {
          para: a.para,
          ...(texto(a.texto) ? { texto: texto(a.texto) } : {}),
          ...(texto(a.titulo) ? { titulo: texto(a.titulo) } : {}),
        });
        if (tipo === 'crear_tarea') {
          const dias = a.dias === undefined || a.dias === '' ? 1 : Number(a.dias);
          if (!Number.isInteger(dias) || dias < 0 || dias > 365) {
            errores.push(`${n}: el plazo de la tarea va de 0 a 365 días.`);
          }
          limpia.dias = dias;
          if (texto(a.tipo_tarea)) {
            if (!(TIPOS_DE_TAREA as readonly string[]).includes(texto(a.tipo_tarea))) {
              errores.push(`${n}: el tipo de tarea es uno de ${TIPOS_DE_TAREA.join(', ')}.`);
            }
            limpia.tipo_tarea = texto(a.tipo_tarea);
          }
        }
        break;
      case 'enviar_correo':
        if (!texto(a.asunto) || !texto(a.cuerpo)) errores.push(`${n}: el correo necesita asunto y cuerpo.`);
        Object.assign(limpia, { asunto: texto(a.asunto), cuerpo: texto(a.cuerpo) });
        break;
      case 'enviar_whatsapp':
        if (!texto(a.plantilla)) errores.push(`${n}: elige la plantilla aprobada por Meta.`);
        Object.assign(limpia, {
          plantilla: texto(a.plantilla),
          variables: (Array.isArray(a.variables) ? a.variables : []).map(texto),
        });
        break;
      case 'mover_etapa':
        if (!texto(a.etapa)) errores.push(`${n}: elige la etapa.`);
        limpia.etapa = texto(a.etapa);
        break;
      case 'asignar':
        if (!texto(a.comercial)) errores.push(`${n}: elige a quién.`);
        limpia.comercial = texto(a.comercial);
        break;
      case 'iniciar_seguimiento':
        if (!texto(a.secuencia)) errores.push(`${n}: elige la secuencia.`);
        limpia.secuencia = texto(a.secuencia);
        break;
      case 'webhook':
        if (!/^https?:\/\/\S+$/i.test(texto(a.url))) errores.push(`${n}: la dirección empieza por http:// o https://.`);
        limpia.url = texto(a.url);
        break;
    }
    acciones.push(limpia);
  }

  let repetir: number | null = null;
  if (entrada?.repetir_cada_dias !== undefined && entrada?.repetir_cada_dias !== null && entrada?.repetir_cada_dias !== '') {
    repetir = Number(entrada.repetir_cada_dias);
    if (!Number.isInteger(repetir) || repetir < 1) {
      errores.push('«Repetir cada» es un número de días, o vacío para una sola vez.');
    }
  }

  if (errores.length) return { errores };
  return {
    errores,
    definicion: {
      nombre,
      descripcion: String(entrada?.descripcion ?? '').trim() || null,
      disparador: d!.codigo,
      umbral,
      condiciones,
      acciones,
      repetir_cada_dias: repetir,
    },
  };
}

// --------------------------------------------------------------- frecuencia

/**
 * Si toca volver a aplicar una regla sobre lo mismo.
 *
 * Sin «repetir», una vez y nunca más: «oportunidad parada 14 días» no debe
 * avisar cada diez minutos mientras siga parada. Con «repetir cada 7», vuelve a
 * avisar a la semana si sigue igual.
 */
export function tocaRepetir(
  ultima: Date | string | null,
  repetirCadaDias: number | null,
  ahora: Date,
): boolean {
  if (!ultima) return true;
  if (!repetirCadaDias) return false;
  return ahora.getTime() - new Date(ultima).getTime() >= repetirCadaDias * 86_400_000;
}

/**
 * Horas mínimas entre dos mensajes automáticos al mismo cliente.
 *
 * Para todas las reglas juntas: el cliente no distingue entre la de
 * bienvenida y la de seguimiento; recibe dos correos en una mañana y se da de
 * baja de los dos.
 */
export const HORAS_ENTRE_MENSAJES = 48;

export function puedeContactar(ultimoEnvio: Date | string | null, ahora: Date): boolean {
  if (!ultimoEnvio) return true;
  return ahora.getTime() - new Date(ultimoEnvio).getTime() >= HORAS_ENTRE_MENSAJES * 3_600_000;
}

/**
 * Freno contra bucles.
 *
 * Una regla que mueve a «negociación» y otra que, al entrar en negociación,
 * devuelve a «propuesta» se disparan entre sí para siempre. Si la misma regla
 * ya se aplicó tres veces sobre lo mismo en diez minutos, se para y se deja
 * escrito: es más fácil explicar una regla parada que mil tareas creadas.
 */
export const MAXIMO_EN_RAFAGA = 3;
export const VENTANA_DE_RAFAGA_MIN = 10;

export function esBucle(recientes: (Date | string)[], ahora: Date): boolean {
  const desde = ahora.getTime() - VENTANA_DE_RAFAGA_MIN * 60_000;
  return recientes.filter((f) => new Date(f).getTime() >= desde).length >= MAXIMO_EN_RAFAGA;
}

/**
 * A quién va una tarea o un aviso, ya resuelto a un usuario.
 *
 * Nulo cuando no hay nadie: un aviso «al supervisor» de alguien que no tiene
 * supervisor no se manda a cualquiera; se omite y se dice por qué.
 */
export function resolverDestinatario(
  para: Destinatario | undefined,
  responsable: string | null | undefined,
  supervisorDe: Map<string, string | null>,
): string | null {
  if (!para) return null;
  if (para.startsWith('usuario:')) return para.slice('usuario:'.length).trim() || null;
  if (!responsable) return null;
  if (para === 'responsable') return responsable;
  return supervisorDe.get(responsable) ?? null;
}

/** El día `YYYY-MM-DD` dentro de `dias` días, contando en la zona de la máquina. */
export function diaMas(dias: number, desde = new Date()): string {
  const d = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- plantillas

export interface PlantillaDeAutomatizacion extends DefinicionDeAutomatizacion {
  codigo: string;
}

/**
 * Las automatizaciones de siempre, listas para copiar.
 *
 * Se copian **desactivadas**: activar una regla es decidir que el CRM le
 * escriba a clientes o reparta trabajo solo, y eso lo decide una persona
 * después de leerla, no un clic en «usar plantilla».
 */
export const PLANTILLAS: PlantillaDeAutomatizacion[] = [
  {
    codigo: 'propuesta_aceptada_arranque',
    nombre: 'Propuesta aceptada: arrancar el servicio',
    descripcion:
      'Cuando el cliente acepta, la venta ya pasa a facturación sola. Esto añade lo que falta: la tarea de arranque para el responsable y el aviso a su supervisor.',
    disparador: 'proforma.aceptada',
    umbral: null,
    condiciones: [],
    acciones: [
      {
        tipo: 'crear_tarea',
        para: 'responsable',
        texto: 'Arrancar el servicio de {{empresa}} (propuesta {{numero}}, {{total}})',
        dias: 2,
      },
      {
        tipo: 'avisar',
        para: 'supervisor',
        titulo: '{{empresa}} aceptó la propuesta {{numero}}',
        texto: 'Por {{total}}. Responsable: {{comercial}}.',
      },
    ],
    repetir_cada_dias: null,
  },
  {
    codigo: 'propuesta_sin_abrir',
    nombre: 'Propuesta sin abrir: llamar',
    descripcion: 'Si a los 3 días nadie abrió la propuesta, probablemente no le llegó. Tarea de llamar.',
    disparador: 'proforma.sin_abrir',
    umbral: 3,
    condiciones: [],
    acciones: [
      {
        tipo: 'crear_tarea',
        para: 'responsable',
        texto: 'Llamar a {{empresa}}: no ha abierto la propuesta {{numero}}',
        dias: 0,
        tipo_tarea: 'llamada',
      },
    ],
    repetir_cada_dias: null,
  },
  {
    codigo: 'oportunidad_parada_escalar',
    nombre: 'Oportunidad parada: avisar y escalar',
    descripcion:
      'A los 14 días sin movimiento, aviso al responsable. Si una semana después sigue igual, aviso a su supervisor.',
    disparador: 'oportunidad.sin_actividad',
    umbral: 14,
    condiciones: [],
    acciones: [
      {
        tipo: 'avisar',
        para: 'responsable',
        titulo: '{{nombre}} lleva {{umbral}} días parada',
        texto: '{{empresa}} · {{etapa}} · {{monto}}',
      },
      {
        tipo: 'avisar',
        para: 'supervisor',
        tras_dias: 7,
        si: [{ campo: 'etapa', operador: 'distinto', valor: 'ganada' }],
        titulo: 'Escalada: {{nombre}} sigue parada',
        texto: '{{empresa}} · responsable {{comercial}} · {{monto}}',
      },
    ],
    repetir_cada_dias: 30,
  },
  {
    codigo: 'lead_sin_respuesta',
    nombre: 'Lead sin respuesta en 2 horas',
    descripcion: 'El tiempo de primera respuesta es lo que más pesa en si un lead convierte.',
    disparador: 'lead.sin_respuesta',
    umbral: 2,
    condiciones: [],
    acciones: [
      {
        tipo: 'avisar',
        para: 'responsable',
        titulo: 'Lead sin contestar: {{nombre}}',
        texto: 'Entró por {{origen_canal}} hace {{umbral}} horas.',
      },
      {
        tipo: 'avisar',
        para: 'supervisor',
        titulo: 'Lead sin contestar de {{comercial}}: {{nombre}}',
      },
    ],
    repetir_cada_dias: null,
  },
  {
    codigo: 'bienvenida_cliente',
    nombre: 'Bienvenida al cliente nuevo',
    descripcion: 'Correo de bienvenida al ganar la venta, y tarea de llamada de cortesía a la semana.',
    disparador: 'oportunidad.ganada',
    umbral: null,
    condiciones: [],
    acciones: [
      {
        tipo: 'enviar_correo',
        asunto: 'Bienvenidos, {{empresa}}',
        cuerpo:
          '<p>Hola {{contacto}}:</p><p>Gracias por confiar en nosotros. {{comercial}} será tu contacto para todo lo que necesites.</p>',
      },
      {
        tipo: 'crear_tarea',
        para: 'responsable',
        tras_dias: 7,
        texto: 'Llamada de cortesía a {{empresa}}: ¿cómo va el arranque?',
        dias: 0,
        tipo_tarea: 'llamada',
      },
    ],
    repetir_cada_dias: null,
  },
  {
    codigo: 'reactivar_perdidas',
    nombre: 'Reactivar lo perdido hace 3 meses',
    descripcion: 'Lo que se perdió por presupuesto o por tiempo a veces vuelve. Tarea de volver a llamar.',
    disparador: 'oportunidad.perdida_hace',
    umbral: 90,
    condiciones: [],
    acciones: [
      {
        tipo: 'crear_tarea',
        para: 'responsable',
        texto: 'Volver a llamar a {{empresa}}: se perdió hace {{umbral}} días ({{nombre}})',
        dias: 3,
        tipo_tarea: 'llamada',
      },
    ],
    repetir_cada_dias: null,
  },
  {
    codigo: 'ticket_sin_respuesta',
    nombre: 'Ticket sin respuesta: escalar',
    descripcion: 'A las 4 horas sin primera respuesta, aviso al responsable y a su supervisor.',
    disparador: 'ticket.sin_respuesta',
    umbral: 4,
    condiciones: [],
    acciones: [
      { tipo: 'avisar', para: 'responsable', titulo: 'Ticket sin responder: {{nombre}}' },
      { tipo: 'avisar', para: 'supervisor', titulo: 'Ticket sin responder de {{comercial}}: {{nombre}}' },
    ],
    repetir_cada_dias: null,
  },
  {
    codigo: 'renovacion',
    nombre: 'Renovación en 30 días',
    descripcion: 'Un mes antes de que toque renovar, tarea para el responsable.',
    disparador: 'venta.por_renovar',
    umbral: 30,
    condiciones: [],
    acciones: [
      {
        tipo: 'crear_tarea',
        para: 'responsable',
        texto: 'Preparar la renovación de {{empresa}} ({{producto}}, {{monto}})',
        dias: 7,
      },
    ],
    repetir_cada_dias: null,
  },
];
