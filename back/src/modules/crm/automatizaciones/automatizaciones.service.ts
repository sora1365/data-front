import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { filasDe } from '../../../common/db/filas';
import { correoPlausible, normalizarCorreo, personalizar } from '../campanias/campanias.reglas';
import { CorreoConector } from '../campanias/correo.conector';
import { CrmService } from '../crm.service';
import { SeguimientoService } from '../seguimiento/seguimiento.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import {
  ACCIONES,
  camposDe,
  describirCondicion,
  diaMas,
  disparador,
  DISPARADORES,
  esBucle,
  evaluar,
  OPERADORES,
  OPERADORES_POR_TIPO,
  PLANTILLAS,
  puedeContactar,
  resolverDestinatario,
  TIPOS_DE_TAREA,
  tocaRepetir,
  validarAutomatizacion,
  type Accion,
  type Entidad,
} from './automatizaciones.reglas';

/** Lo que una acción dejó dicho, para el historial. */
interface Resultado {
  accion: string;
  estado: 'ok' | 'omitida' | 'error' | 'programada';
  mensaje: string;
}

type Contexto = Record<string, any>;

/** Cada cuánto da una vuelta el motor. */
const VUELTA_MS = 20_000;

/** La llave del candado de Postgres: un motor a la vez aunque haya dos back. */
const CANDADO = 727_301;

/** Lo que se procesa por vuelta: si hay más, entra en la siguiente. */
const LOTE = 200;

/**
 * El motor de automatizaciones.
 *
 * Cada vuelta hace tres cosas, en este orden: aplica las reglas a los
 * eventos nuevos, barre las reglas por tiempo y hace las acciones que
 * esperaban. Corre bajo un candado de Postgres para que dos procesos del back
 * no hagan la misma vuelta: con eventos y esperas en la base, el segundo
 * mandaría el mismo correo otra vez.
 *
 * Una acción que falla **no tumba las demás**: se guarda su error y se sigue.
 * Una regla a medias se ve en el historial como «parcial», que es más útil que
 * una regla que no hizo nada porque la primera acción no encontró un correo.
 */
@Injectable()
export class AutomatizacionesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutomatizacionesService.name);
  private reloj: NodeJS.Timeout | null = null;
  private girando = false;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly correo: CorreoConector,
    private readonly crm: CrmService,
    private readonly seguimiento: SeguimientoService,
    private readonly whatsapp: WhatsappService,
  ) {}

  onModuleInit() {
    // En las pruebas no corre: mandaría correos desde una base de prueba y
    // dejaría abierto el proceso de Jest.
    if (process.env.NODE_ENV === 'test' || process.env.AUTOMATIZACIONES === 'no') return;
    this.reloj = setInterval(() => void this.vuelta(), VUELTA_MS);
    this.reloj.unref();
  }

  onModuleDestroy() {
    if (this.reloj) clearInterval(this.reloj);
  }

  // =============================================================== el motor

  /** Una vuelta entera. Devuelve lo que hizo, para el botón «procesar ahora». */
  async vuelta() {
    if (this.girando) return { saltada: 'ya había una vuelta en curso' };
    this.girando = true;
    const candado = this.dataSource.createQueryRunner();
    try {
      await candado.connect();
      const [{ tomado }] = await candado.query(`SELECT pg_try_advisory_lock($1) AS tomado`, [CANDADO]);
      if (!tomado) return { saltada: 'otro proceso está dando la vuelta' };
      try {
        const eventos = await this.procesarEventos();
        const tiempo = await this.barrerTiempo();
        const pasos = await this.pasosVencidos();
        return { eventos, tiempo, pasos };
      } finally {
        await candado.query(`SELECT pg_advisory_unlock($1)`, [CANDADO]);
      }
    } catch (e) {
      this.logger.error('Falló la vuelta de automatizaciones', e as Error);
      return { error: (e as Error).message };
    } finally {
      await candado.release();
      this.girando = false;
    }
  }

  /**
   * Los eventos nuevos, reservados antes de mirarlos.
   *
   * Un evento sin reglas que lo escuchen se marca y ya: no se carga su
   * contexto ni se escribe nada, que es el caso de casi todos.
   */
  private async procesarEventos(): Promise<number> {
    const eventos = filasDe(await this.dataSource.query(
      `UPDATE crm.automatizacion_evento SET procesado_en = now()
        WHERE id IN (SELECT id FROM crm.automatizacion_evento
                      WHERE procesado_en IS NULL ORDER BY id LIMIT ${LOTE}
                      FOR UPDATE SKIP LOCKED)
       RETURNING id, tipo, entidad, entidad_id, datos`,
    ));
    if (eventos.length === 0) return 0;

    const reglas = await this.dataSource.query(
      `SELECT * FROM crm.automatizacion WHERE activa AND disparador = ANY($1)`,
      [[...new Set(eventos.map((e: any) => e.tipo))]],
    );
    let aplicadas = 0;
    for (const evento of eventos.sort((a: any, b: any) => Number(a.id) - Number(b.id))) {
      const suyas = reglas.filter((r: any) => r.disparador === evento.tipo);
      if (suyas.length === 0) continue;
      const contexto = await this.contexto(evento.entidad, Number(evento.entidad_id), evento.datos);
      if (!contexto) continue;
      for (const regla of suyas) {
        if (await this.aplicar(regla, contexto, Number(evento.id))) aplicadas += 1;
      }
    }
    return aplicadas;
  }

  /**
   * Las reglas por tiempo: qué cumple hoy el umbral.
   *
   * Cada consulta tiene además un **límite hacia atrás**. Sin él, activar
   * «propuesta sin abrir 3 días» dispararía sobre todas las propuestas sin
   * abrir de los últimos dos años el mismo minuto, y el comercial encontraría
   * cuatrocientas tareas por la mañana.
   */
  private async barrerTiempo(): Promise<number> {
    const reglas = await this.dataSource.query(
      `SELECT * FROM crm.automatizacion WHERE activa AND disparador = ANY($1)`,
      [DISPARADORES.filter((d) => d.tipo === 'tiempo').map((d) => d.codigo)],
    );
    let aplicadas = 0;
    for (const regla of reglas) {
      const d = disparador(regla.disparador)!;
      const umbral = Number(regla.umbral ?? d.umbral!.defecto);
      const ids = await this.candidatos(regla.disparador, umbral);
      for (const id of ids) {
        const contexto = await this.contexto(d.entidad, id, { umbral });
        if (!contexto) continue;
        if (await this.aplicar(regla, contexto, null)) aplicadas += 1;
      }
    }
    return aplicadas;
  }

  private async candidatos(codigo: string, umbral: number): Promise<number[]> {
    const sql: Record<string, string> = {
      'oportunidad.sin_actividad': `
        SELECT o.id FROM crm.oportunidad o
          JOIN crm.etapa e ON e.codigo = o.etapa
         WHERE o.archivada_en IS NULL AND NOT e.es_ganada AND NOT e.es_perdida
           AND greatest(
                 o.creada_en,
                 coalesce((SELECT max(h.ocurrido_en) FROM crm.oportunidad_etapa h WHERE h.oportunidad = o.id), o.creada_en),
                 coalesce((SELECT max(i.ocurrido_en) FROM crm.interaccion i
                            WHERE i.oportunidad = o.id AND i.canal <> 'sistema'), o.creada_en)
               ) < now() - make_interval(days => $1)`,
      'oportunidad.perdida_hace': `
        SELECT o.id FROM crm.oportunidad o
          JOIN crm.etapa e ON e.codigo = o.etapa AND e.es_perdida
          JOIN LATERAL (SELECT max(h.ocurrido_en) AS en FROM crm.oportunidad_etapa h
                         WHERE h.oportunidad = o.id AND h.hasta = o.etapa) p ON true
         WHERE o.archivada_en IS NULL
           AND p.en < now() - make_interval(days => $1)
           AND p.en >= now() - make_interval(days => $1 + 30)`,
      'lead.sin_respuesta': `
        SELECT l.id FROM crm.lead l
         WHERE l.primera_respuesta_en IS NULL AND l.estado = 'nuevo'
           AND l.recibido_en < now() - make_interval(hours => $1)
           AND l.recibido_en >= now() - interval '7 days'`,
      'proforma.sin_abrir': `
        SELECT p.id FROM crm.proforma p
         WHERE p.estado = 'enviada' AND p.vista_en IS NULL
           AND p.enviada_en < now() - make_interval(days => $1)
           AND p.enviada_en >= now() - make_interval(days => $1 + 30)`,
      'ticket.sin_respuesta': `
        SELECT t.id FROM crm.ticket t
         WHERE t.primera_respuesta_en IS NULL AND t.estado IN ('abierto','en_curso')
           AND t.creado_en < now() - make_interval(hours => $1)
           AND t.creado_en >= now() - interval '7 days'`,
      'venta.por_renovar': `
        SELECT v.id FROM crm.venta v
         WHERE v.renueva_en IS NOT NULL AND v.renovada_en IS NULL AND v.anulada_en IS NULL
           AND v.renueva_en BETWEEN current_date AND current_date + $1::int`,
    };
    const consulta = sql[codigo];
    if (!consulta) return [];
    const filas = await this.dataSource.query(`${consulta} LIMIT ${LOTE}`, [umbral]);
    return filas.map((f: any) => Number(f.id));
  }

  /**
   * Aplica una regla sobre algo. Devuelve si llegó a hacer alguna acción.
   *
   * El orden de los descartes importa para lo que se lee en el historial:
   * primero el bucle, que es un fallo de configuración; luego la frecuencia,
   * que es una decisión; y al final las condiciones.
   */
  private async aplicar(regla: any, ctx: Contexto, evento: number | null): Promise<boolean> {
    const d = disparador(regla.disparador)!;
    const ahora = new Date();
    const recientes = await this.dataSource.query(
      `SELECT ocurrido_en, estado FROM crm.automatizacion_ejecucion
        WHERE automatizacion = $1 AND entidad = $2 AND entidad_id = $3
        ORDER BY ocurrido_en DESC LIMIT 10`,
      [regla.id, ctx.entidad, ctx.id],
    );
    const hechas = recientes.filter((r: any) => r.estado !== 'omitida');

    // Una regla por tiempo cuyas condiciones no se cumplen se vuelve a mirar
    // en la siguiente vuelta: guardarla como omitida dejaría una fila cada
    // veinte segundos. Por eso se mira antes que nada y sin escribir.
    const veredicto = evaluar(regla.condiciones ?? [], ctx);
    if (d.tipo === 'tiempo' && !veredicto.cumple) return false;
    if (d.tipo === 'tiempo' && !tocaRepetir(hechas[0]?.ocurrido_en ?? null, regla.repetir_cada_dias, ahora)) {
      return false;
    }

    let omitida: string | null = null;
    if (esBucle(hechas.map((r: any) => r.ocurrido_en), ahora)) {
      omitida = 'Parada: se aplicó tres veces en diez minutos sobre lo mismo. Revisa si dos reglas se disparan entre sí.';
    } else if (
      d.tipo === 'evento' &&
      regla.repetir_cada_dias &&
      !tocaRepetir(hechas[0]?.ocurrido_en ?? null, regla.repetir_cada_dias, ahora)
    ) {
      omitida = `Ya se aplicó sobre esto hace menos de ${regla.repetir_cada_dias} días.`;
    } else if (!veredicto.cumple) {
      omitida = `No se cumple: ${describirCondicion(veredicto.falla!, camposDe(d))} (vale «${
        ctx[veredicto.falla!.campo] ?? 'vacío'
      }»).`;
    }

    const filas = filasDe(await this.dataSource.query(
      `INSERT INTO crm.automatizacion_ejecucion (automatizacion, evento, entidad, entidad_id, estado, error)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (automatizacion, evento) WHERE evento IS NOT NULL DO NOTHING
       RETURNING id`,
      [regla.id, evento, ctx.entidad, ctx.id, omitida ? 'omitida' : 'ok', omitida],
    ));
    if (!filas[0] || omitida) return false;
    const ejecucion = Number(filas[0].id);

    const resultados: Resultado[] = [];
    for (const [indice, accion] of (regla.acciones as Accion[]).entries()) {
      if (accion.tras_dias) {
        await this.dataSource.query(
          `INSERT INTO crm.automatizacion_paso
             (ejecucion, automatizacion, indice, entidad, entidad_id, datos_evento, ejecutar_en)
           VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7))`,
          [ejecucion, regla.id, indice, ctx.entidad, ctx.id, ctx._evento ?? {}, accion.tras_dias],
        );
        resultados.push({
          accion: ACCIONES[accion.tipo],
          estado: 'programada',
          mensaje: `Dentro de ${accion.tras_dias} día(s)${accion.si?.length ? ', si se sigue cumpliendo la condición' : ''}.`,
        });
        continue;
      }
      resultados.push(await this.hacer(regla, accion, ctx));
    }

    await this.dataSource.query(
      `UPDATE crm.automatizacion_ejecucion SET estado = $2, detalle = $3, error = $4 WHERE id = $1`,
      [ejecucion, estadoDe(resultados), JSON.stringify(resultados), primerError(resultados)],
    );
    return true;
  }

  /**
   * Las acciones que esperaban y ya les toca.
   *
   * Se recarga el contexto: la espera existe justo para mirar cómo está la
   * cosa **ahora** —si ya abrió la propuesta, si ya se ganó—, no cómo estaba
   * cuando se programó.
   */
  private async pasosVencidos(): Promise<number> {
    const pasos = filasDe(await this.dataSource.query(
      `UPDATE crm.automatizacion_paso SET hecho_en = now()
        WHERE id IN (SELECT id FROM crm.automatizacion_paso
                      WHERE estado = 'pendiente' AND hecho_en IS NULL AND ejecutar_en <= now()
                      ORDER BY ejecutar_en LIMIT ${LOTE} FOR UPDATE SKIP LOCKED)
       RETURNING *`,
    ));
    for (const paso of pasos) {
      const regla = (
        await this.dataSource.query(`SELECT * FROM crm.automatizacion WHERE id = $1`, [paso.automatizacion])
      )[0];
      const accion: Accion | undefined = regla?.acciones?.[paso.indice];
      let r: Resultado;
      if (!regla || !regla.activa) {
        r = { accion: '—', estado: 'omitida', mensaje: 'La regla se desactivó mientras esperaba.' };
      } else if (!accion) {
        r = { accion: '—', estado: 'omitida', mensaje: 'La regla cambió y esta acción ya no existe.' };
      } else {
        const ctx = await this.contexto(paso.entidad, Number(paso.entidad_id), paso.datos_evento);
        r = ctx
          ? await this.hacer(regla, accion, ctx)
          : { accion: ACCIONES[accion.tipo], estado: 'omitida', mensaje: 'Lo que la disparó ya no existe.' };
      }
      await this.dataSource.query(
        `UPDATE crm.automatizacion_paso SET estado = $2, resultado = $3 WHERE id = $1`,
        [paso.id, r.estado === 'programada' ? 'ok' : r.estado, r.mensaje],
      );
    }
    return pasos.length;
  }

  // ============================================================== acciones

  private async hacer(regla: any, accion: Accion, ctx: Contexto): Promise<Resultado> {
    const nombre = ACCIONES[accion.tipo];
    const r = (estado: Resultado['estado'], mensaje: string): Resultado => ({ accion: nombre, estado, mensaje });

    if (accion.si?.length) {
      const v = evaluar(accion.si, ctx);
      if (!v.cumple) {
        const d = disparador(regla.disparador)!;
        return r('omitida', `No se cumple: ${describirCondicion(v.falla!, camposDe(d))}.`);
      }
    }

    const texto = (t?: string) => personalizar(t ?? '', variables(ctx));
    const firma = `automatización «${regla.nombre}»`;

    try {
      switch (accion.tipo) {
        case 'crear_tarea': {
          const para = resolverDestinatario(accion.para, ctx.comercial, await this.supervisores());
          if (!para) return r('omitida', sinDestinatario(accion.para));
          if (!ctx.oportunidad_id && !ctx.contacto_id) {
            return r('omitida', 'No hay oportunidad ni contacto donde colgar la tarea: usa un aviso.');
          }
          await this.dataSource.query(
            `INSERT INTO crm.tarea (deal_id, contact_id, text, type, due_date, sales_id)
             VALUES ($1, $2, $3, $4, $5::date, $6)`,
            [
              ctx.oportunidad_id ?? null,
              ctx.oportunidad_id ? null : ctx.contacto_id,
              texto(accion.texto),
              accion.tipo_tarea ?? 'seguimiento',
              diaMas(accion.dias ?? 1),
              para,
            ],
          );
          return r('ok', `Tarea para ${para}: «${texto(accion.texto)}».`);
        }

        case 'avisar': {
          const para = resolverDestinatario(accion.para, ctx.comercial, await this.supervisores());
          if (!para) return r('omitida', sinDestinatario(accion.para));
          await this.dataSource.query(
            `INSERT INTO crm.aviso (para, titulo, texto, enlace, automatizacion) VALUES ($1, $2, $3, $4, $5)`,
            [para, texto(accion.titulo), texto(accion.texto) || null, ctx.enlace ?? null, regla.id],
          );
          return r('ok', `Aviso a ${para}: «${texto(accion.titulo)}».`);
        }

        case 'enviar_correo': {
          const destino = normalizarCorreo(ctx.correo ?? '');
          if (!destino || !correoPlausible(destino)) return r('omitida', 'No hay un correo válido del cliente.');
          const baja = await this.dataSource.query(
            `SELECT 1 FROM crm.consentimiento WHERE correo = $1 AND estado = 'revocado'`,
            [destino],
          );
          if (baja.length) return r('omitida', `${destino} se dio de baja: no se le escribe.`);
          if (!(await this.puedeEscribir('correo', destino))) {
            return r('omitida', `${destino} ya recibió un mensaje automático en las últimas 48 horas.`);
          }
          const enviado = await this.correo.enviar({
            para: destino,
            asunto: texto(accion.asunto),
            cuerpo: texto(accion.cuerpo),
          });
          await this.anotarEnvio('correo', destino, regla.id);
          await this.anotarInteraccion(ctx, 'correo', `Correo automático: ${texto(accion.asunto)}`, firma);
          return r('ok', `Correo a ${destino}${enviado.simulado ? ' (simulado: no hay proveedor configurado)' : ''}.`);
        }

        case 'enviar_whatsapp': {
          const conv = (
            await this.dataSource.query(
              `SELECT id, telefono FROM crm.conversacion
                WHERE ($1::bigint IS NOT NULL AND contacto_id = $1)
                   OR ($2::bigint IS NOT NULL AND lead_id = $2)
                ORDER BY ultimo_mensaje_en DESC NULLS LAST LIMIT 1`,
              [ctx.contacto_id ?? null, ctx.entidad === 'lead' ? ctx.id : null],
            )
          )[0];
          if (!conv) return r('omitida', 'No hay conversación de WhatsApp con este cliente.');
          if (!(await this.puedeEscribir('whatsapp', conv.telefono))) {
            return r('omitida', `${conv.telefono} ya recibió un mensaje automático en las últimas 48 horas.`);
          }
          await this.whatsapp.enviar(
            Number(conv.id),
            { plantilla: accion.plantilla, variables: (accion.variables ?? []).map((v) => texto(v)) },
            firma,
          );
          await this.anotarEnvio('whatsapp', conv.telefono, regla.id);
          return r('ok', `WhatsApp con la plantilla «${accion.plantilla}» a ${conv.telefono}.`);
        }

        case 'mover_etapa': {
          if (!ctx.oportunidad_id) return r('omitida', 'No hay oportunidad que mover.');
          if (ctx.etapa === accion.etapa) return r('omitida', `Ya está en «${accion.etapa}».`);
          await this.crm.moverEtapa(Number(ctx.oportunidad_id), accion.etapa!, null, firma);
          return r('ok', `Movida a «${accion.etapa}».`);
        }

        case 'asignar': {
          const existe = await this.dataSource.query(
            `SELECT 1 FROM crm.comercial WHERE usuario = $1 AND NOT disabled`,
            [accion.comercial],
          );
          if (!existe.length) return r('error', `«${accion.comercial}» no es un comercial activo.`);
          const sql: Record<string, string> = {
            oportunidad: `UPDATE crm.oportunidad SET comercial = $2, actualizada_en = now() WHERE id = $1`,
            proforma: `UPDATE crm.oportunidad SET comercial = $2, actualizada_en = now() WHERE id = $1`,
            lead: `UPDATE crm.lead SET asignado_a = $2, asignado_en = now(), actualizado_en = now() WHERE id = $1`,
            ticket: `UPDATE crm.ticket SET responsable = $2 WHERE id = $1`,
          };
          const id = ctx.entidad === 'proforma' ? ctx.oportunidad_id : ctx.id;
          await this.dataSource.query(sql[ctx.entidad], [id, accion.comercial]);
          return r('ok', `Asignada a ${accion.comercial}.`);
        }

        case 'iniciar_seguimiento': {
          if (!ctx.oportunidad_id) return r('omitida', 'No hay oportunidad sobre la que seguir.');
          await this.seguimiento.iniciar(accion.secuencia!, Number(ctx.oportunidad_id), firma);
          return r('ok', `Secuencia «${accion.secuencia}» iniciada.`);
        }

        case 'webhook': {
          const control = new AbortController();
          const alarma = setTimeout(() => control.abort(), 5000);
          try {
            const respuesta = await fetch(accion.url!, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'User-Agent': 'FRIDAY-CRM' },
              body: JSON.stringify({
                automatizacion: { id: Number(regla.id), nombre: regla.nombre },
                disparador: regla.disparador,
                entidad: ctx.entidad,
                id: ctx.id,
                datos: limpio(ctx),
              }),
              signal: control.signal,
            });
            if (!respuesta.ok) return r('error', `El sistema contestó ${respuesta.status}.`);
            return r('ok', `Avisado ${new URL(accion.url!).host} (${respuesta.status}).`);
          } finally {
            clearTimeout(alarma);
          }
        }
      }
    } catch (e: any) {
      return r('error', String(e?.message ?? e).slice(0, 300));
    }
    return r('error', 'Acción desconocida.');
  }

  private async supervisores(): Promise<Map<string, string | null>> {
    const filas = await this.dataSource.query(`SELECT usuario, supervisor FROM crm.comercial`);
    return new Map(filas.map((f: any) => [f.usuario, f.supervisor]));
  }

  private async puedeEscribir(canal: string, destino: string): Promise<boolean> {
    const ultimo = await this.dataSource.query(
      `SELECT max(enviado_en) AS en FROM crm.automatizacion_contacto WHERE canal = $1 AND destino = $2`,
      [canal, destino],
    );
    return puedeContactar(ultimo[0]?.en ?? null, new Date());
  }

  private anotarEnvio(canal: string, destino: string, automatizacion: number) {
    return this.dataSource.query(
      `INSERT INTO crm.automatizacion_contacto (canal, destino, automatizacion) VALUES ($1, $2, $3)`,
      [canal, destino, automatizacion],
    );
  }

  /**
   * Lo que se le mandó al cliente queda en su historial, como si lo hubiera
   * escrito una persona. Si no, la ficha enseña silencio donde hubo un correo,
   * y el comercial le escribe lo mismo al día siguiente.
   */
  private async anotarInteraccion(ctx: Contexto, canal: string, texto: string, autor: string) {
    if (!ctx.oportunidad_id && !ctx.contacto_id && ctx.entidad !== 'lead') return;
    await this.dataSource.query(
      `INSERT INTO crm.interaccion (canal, direccion, oportunidad, contacto, lead, texto, autor, ocurrido_en)
       VALUES ($1, 'saliente', $2, $3, $4, $5, $6, now())`,
      [
        canal,
        ctx.oportunidad_id ?? null,
        ctx.contacto_id ?? null,
        ctx.entidad === 'lead' ? ctx.id : null,
        texto,
        autor,
      ],
    );
  }

  // ============================================================== contexto

  /**
   * Todo lo que una regla puede mirar de lo que la disparó, con los mismos
   * nombres para todas las entidades: `comercial`, `empresa`, `correo`… Así
   * una plantilla de texto sirve igual para una oportunidad que para un lead.
   *
   * Nulo si ya no existe: lo borraron entre el evento y la vuelta.
   */
  async contexto(entidad: Entidad | string, id: number, datosEvento: any = {}): Promise<Contexto | null> {
    const contacto = (empresa: string) => `
      LEFT JOIN LATERAL (
        SELECT c.id,
               nullif(trim(c.first_name || ' ' || coalesce(c.last_name, '')), '') AS nombre,
               (SELECT x->>'email' FROM jsonb_array_elements(
                  CASE WHEN jsonb_typeof(c.email_jsonb) = 'array' THEN c.email_jsonb ELSE '[]' END) x
                 WHERE coalesce(x->>'email', '') <> '' LIMIT 1) AS correo,
               (SELECT coalesce(x->>'number', x->>'numero') FROM jsonb_array_elements(
                  CASE WHEN jsonb_typeof(c.phone_jsonb) = 'array' THEN c.phone_jsonb ELSE '[]' END) x
                 LIMIT 1) AS telefono
          FROM crm.contacto c WHERE c.company_id = ${empresa}
         ORDER BY c.principal DESC NULLS LAST, c.id LIMIT 1
      ) ct ON true`;

    const deOportunidad = (where: string) => `
      SELECT o.id AS oportunidad_id, o.name AS nombre, o.marca, o.producto,
             coalesce(pr.nombre, o.producto) AS producto_nombre, o.monto::float8 AS monto,
             o.etapa, e.nombre AS etapa_nombre, o.comercial, o.origen_segmento,
             o.company_id AS empresa_id, emp.name AS empresa,
             ct.id AS contacto_id, ct.nombre AS contacto, ct.correo, ct.telefono
        FROM crm.oportunidad o
        JOIN crm.etapa e ON e.codigo = o.etapa
        LEFT JOIN producto pr ON pr.codigo = o.producto
        LEFT JOIN crm.empresa emp ON emp.id = o.company_id
        ${contacto('o.company_id')}
       WHERE ${where}`;

    let fila: any;
    switch (entidad) {
      case 'oportunidad':
        fila = (await this.dataSource.query(deOportunidad('o.id = $1'), [id]))[0];
        if (fila) fila.enlace = `/deals/${id}/show`;
        break;
      case 'proforma': {
        const p = (
          await this.dataSource.query(
            `SELECT id, numero, total::float8 AS total, estado AS estado_propuesta, oportunidad, correo
               FROM crm.proforma WHERE id = $1`,
            [id],
          )
        )[0];
        if (!p) return null;
        const o = (await this.dataSource.query(deOportunidad('o.id = $1'), [p.oportunidad]))[0];
        fila = { ...o, numero: p.numero, total: p.total, estado_propuesta: p.estado_propuesta };
        // El correo al que se mandó la propuesta manda sobre el del contacto:
        // es el que el cliente está mirando.
        if (p.correo) fila.correo = p.correo;
        fila.enlace = `/deals/${p.oportunidad}/show`;
        break;
      }
      case 'lead':
        fila = (
          await this.dataSource.query(
            `SELECT l.nombre, l.marca, l.origen_canal, l.temperatura, l.puntaje, l.estado,
                    l.asignado_a AS comercial, l.correo, l.telefono, l.contacto_id,
                    l.oportunidad_id, l.empresa_id, coalesce(l.empresa_nombre, l.nombre) AS empresa,
                    l.nombre AS contacto
               FROM crm.lead l WHERE l.id = $1`,
            [id],
          )
        )[0];
        if (fila) fila.enlace = `/leads`;
        break;
      case 'ticket':
        fila = (
          await this.dataSource.query(
            `SELECT t.asunto AS nombre, t.tipo, t.prioridad, t.canal, t.estado,
                    t.responsable AS comercial, t.empresa_id, t.contacto_id,
                    coalesce(emp.name, t.solicitante_nombre) AS empresa,
                    t.solicitante_nombre AS contacto, t.solicitante_correo AS correo,
                    t.solicitante_telefono AS telefono
               FROM crm.ticket t LEFT JOIN crm.empresa emp ON emp.id = t.empresa_id
              WHERE t.id = $1`,
            [id],
          )
        )[0];
        if (fila) fila.enlace = `/tickets`;
        break;
      case 'venta':
        fila = (
          await this.dataSource.query(
            `SELECT v.marca, v.producto, coalesce(pr.nombre, v.producto) AS producto_nombre,
                    v.monto::float8 AS monto, v.comercial, v.periodicidad, v.estado,
                    to_char(v.renueva_en, 'YYYY-MM-DD') AS renueva_en,
                    v.oportunidad AS oportunidad_id, v.company_id AS empresa_id,
                    coalesce(emp.name, v.razon_social) AS empresa,
                    ct.id AS contacto_id, ct.nombre AS contacto, ct.correo, ct.telefono
               FROM crm.venta v
               LEFT JOIN producto pr ON pr.codigo = v.producto
               LEFT JOIN crm.empresa emp ON emp.id = v.company_id
               ${contacto('v.company_id')}
              WHERE v.id = $1`,
            [id],
          )
        )[0];
        if (fila) {
          fila.nombre = `${fila.empresa ?? 'Venta'} · ${fila.producto_nombre ?? ''}`.trim();
          fila.enlace = fila.oportunidad_id ? `/deals/${fila.oportunidad_id}/show` : null;
        }
        break;
      default:
        return null;
    }
    if (!fila) return null;
    const ctx: Contexto = { ...fila, ...(datosEvento ?? {}), entidad, id, _evento: datosEvento ?? {} };

    // En un cambio de etapa, el texto habla de la etapa del evento y no de la
    // actual: «pasó a Propuesta» tiene que decir Propuesta aunque cuando se
    // procese la tarjeta ya esté en otra.
    if (ctx.desde || ctx.hasta) {
      const nombres = new Map<string, string>(
        (await this.dataSource.query(`SELECT codigo, nombre FROM crm.etapa`)).map((e: any) => [e.codigo, e.nombre]),
      );
      if (ctx.desde) ctx.desde_nombre = nombres.get(ctx.desde) ?? ctx.desde;
      if (ctx.hasta) ctx.hasta_nombre = nombres.get(ctx.hasta) ?? ctx.hasta;
    }
    return ctx;
  }

  // ============================================================ gestión

  catalogo() {
    return Promise.all([
      this.dataSource.query(`SELECT codigo, nombre FROM crm.etapa ORDER BY orden`),
      this.dataSource.query(
        `SELECT usuario,
                coalesce(nullif(trim(first_name || ' ' || coalesce(last_name, '')), ''), usuario) AS nombre
           FROM crm.comercial WHERE NOT disabled ORDER BY nombre`,
      ),
      this.dataSource.query(`SELECT codigo, nombre FROM crm.secuencia WHERE activa ORDER BY nombre`),
      this.dataSource.query(
        `SELECT nombre, cuerpo, variables FROM crm.plantilla_whatsapp WHERE estado = 'aprobada' ORDER BY nombre`,
      ),
    ]).then(([etapas, comerciales, secuencias, plantillasWhatsapp]) => ({
      disparadores: DISPARADORES.map((d) => ({ ...d, campos: camposDe(d) })),
      operadores: Object.entries(OPERADORES).map(([codigo, nombre]) => ({ codigo, nombre })),
      operadoresPorTipo: OPERADORES_POR_TIPO,
      acciones: Object.entries(ACCIONES).map(([codigo, nombre]) => ({ codigo, nombre })),
      tiposDeTarea: TIPOS_DE_TAREA,
      plantillas: PLANTILLAS,
      variables: [
        'nombre', 'empresa', 'contacto', 'comercial', 'marca', 'producto_nombre', 'monto',
        'etapa', 'desde', 'numero', 'total', 'umbral', 'origen_canal', 'renueva_en',
      ],
      etapas,
      comerciales,
      secuencias,
      plantillasWhatsapp,
    }));
  }

  /** Las reglas, con lo que hicieron en los últimos treinta días. */
  listar() {
    return this.dataSource.query(
      `SELECT a.*,
              (SELECT count(*) FROM crm.automatizacion_ejecucion x
                WHERE x.automatizacion = a.id AND x.estado IN ('ok','parcial')
                  AND x.ocurrido_en > now() - interval '30 days')::int AS hechas_30d,
              (SELECT count(*) FROM crm.automatizacion_ejecucion x
                WHERE x.automatizacion = a.id AND x.estado = 'error'
                  AND x.ocurrido_en > now() - interval '30 days')::int AS errores_30d,
              (SELECT max(ocurrido_en) FROM crm.automatizacion_ejecucion x
                WHERE x.automatizacion = a.id AND x.estado <> 'omitida') AS ultima,
              (SELECT count(*) FROM crm.automatizacion_paso p
                WHERE p.automatizacion = a.id AND p.estado = 'pendiente')::int AS en_espera
         FROM crm.automatizacion a
        ORDER BY a.activa DESC, a.nombre`,
    );
  }

  async obtener(id: number) {
    const fila = (await this.dataSource.query(`SELECT * FROM crm.automatizacion WHERE id = $1`, [id]))[0];
    if (!fila) throw new NotFoundException(`No existe la automatización ${id}.`);
    return fila;
  }

  async guardar(entrada: any, usuario: string) {
    const { definicion, errores } = validarAutomatizacion(entrada);
    if (!definicion) throw new BadRequestException(errores.join(' '));
    const v = [
      definicion.nombre,
      definicion.descripcion,
      definicion.disparador,
      definicion.umbral,
      JSON.stringify(definicion.condiciones),
      JSON.stringify(definicion.acciones),
      definicion.repetir_cada_dias,
    ];
    if (entrada?.id) {
      const filas = filasDe(await this.dataSource.query(
        `UPDATE crm.automatizacion
            SET nombre = $2, descripcion = $3, disparador = $4, umbral = $5,
                condiciones = $6::jsonb, acciones = $7::jsonb, repetir_cada_dias = $8,
                actualizada_en = now()
          WHERE id = $1 RETURNING *`,
        [Number(entrada.id), ...v],
      ));
      if (!filas[0]) throw new NotFoundException(`No existe la automatización ${entrada.id}.`);
      return filas[0];
    }
    // Nace desactivada: activarla es una decisión aparte, con la regla ya
    // leída entera.
    const filas = await this.dataSource.query(
      `INSERT INTO crm.automatizacion
         (nombre, descripcion, disparador, umbral, condiciones, acciones, repetir_cada_dias, plantilla, creada_por)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9) RETURNING *`,
      [...v, entrada?.plantilla ?? null, usuario],
    );
    return filas[0];
  }

  desdePlantilla(codigo: string, usuario: string) {
    const p = PLANTILLAS.find((x) => x.codigo === codigo);
    if (!p) throw new NotFoundException(`No existe la plantilla «${codigo}».`);
    return this.guardar({ ...p, plantilla: p.codigo }, usuario);
  }

  /**
   * Activar o desactivar.
   *
   * Al desactivar se cancelan las acciones que estaban esperando: quien apaga
   * una regla espera que deje de pasar, no que siga mandando los correos de
   * la semana que viene.
   */
  async activar(id: number, activa: boolean) {
    await this.obtener(id);
    await this.dataSource.query(
      `UPDATE crm.automatizacion SET activa = $2, actualizada_en = now() WHERE id = $1`,
      [id, activa],
    );
    if (!activa) {
      await this.dataSource.query(
        `UPDATE crm.automatizacion_paso SET estado = 'cancelada', resultado = 'Se desactivó la regla.'
          WHERE automatizacion = $1 AND estado = 'pendiente'`,
        [id],
      );
    }
    return this.obtener(id);
  }

  async borrar(id: number) {
    const filas = filasDe(
      await this.dataSource.query(`DELETE FROM crm.automatizacion WHERE id = $1 RETURNING id`, [id]),
    );
    if (!filas[0]) throw new NotFoundException(`No existe la automatización ${id}.`);
    return { borrada: id };
  }

  /** El historial: qué se hizo, qué se descartó y por qué, y lo que espera. */
  historial(filtros: { automatizacion?: number; estado?: string; limite?: number }) {
    const params: any[] = [];
    const partes = ['true'];
    if (filtros.automatizacion) {
      params.push(filtros.automatizacion);
      partes.push(`x.automatizacion = $${params.length}`);
    }
    if (filtros.estado) {
      params.push(filtros.estado);
      partes.push(`x.estado = $${params.length}`);
    }
    params.push(Math.min(Math.max(filtros.limite ?? 100, 1), 500));
    return this.dataSource.query(
      `SELECT x.*, a.nombre AS automatizacion_nombre, ev.tipo AS evento_tipo,
              coalesce((SELECT json_agg(json_build_object(
                         'id', p.id, 'indice', p.indice, 'ejecutar_en', p.ejecutar_en,
                         'estado', p.estado, 'resultado', p.resultado) ORDER BY p.indice)
                          FROM crm.automatizacion_paso p WHERE p.ejecucion = x.id), '[]') AS pasos
         FROM crm.automatizacion_ejecucion x
         JOIN crm.automatizacion a ON a.id = x.automatizacion
         LEFT JOIN crm.automatizacion_evento ev ON ev.id = x.evento
        WHERE ${partes.join(' AND ')}
        ORDER BY x.ocurrido_en DESC
        LIMIT $${params.length}`,
      params,
    );
  }

  /**
   * Vuelve a hacer las acciones que fallaron de una ejecución.
   *
   * Sólo las que dieron error: repetir las que salieron bien mandaría otra vez
   * el correo que sí llegó.
   */
  async reintentar(id: number) {
    const x = (await this.dataSource.query(`SELECT * FROM crm.automatizacion_ejecucion WHERE id = $1`, [id]))[0];
    if (!x) throw new NotFoundException(`No existe la ejecución ${id}.`);
    if (x.estado !== 'error' && x.estado !== 'parcial') {
      throw new BadRequestException('Sólo se reintenta lo que falló.');
    }
    const regla = await this.obtener(Number(x.automatizacion));
    const ctx = await this.contexto(x.entidad, Number(x.entidad_id));
    if (!ctx) throw new BadRequestException('Lo que la disparó ya no existe.');

    const anteriores: Resultado[] = x.detalle ?? [];
    const nuevos: Resultado[] = [];
    for (const [i, accion] of (regla.acciones as Accion[]).entries()) {
      const previo = anteriores[i];
      nuevos.push(previo && previo.estado !== 'error' ? previo : await this.hacer(regla, accion, ctx));
    }
    await this.dataSource.query(
      `UPDATE crm.automatizacion_ejecucion SET estado = $2, detalle = $3, error = $4 WHERE id = $1`,
      [id, estadoDe(nuevos), JSON.stringify(nuevos), primerError(nuevos)],
    );
    return (await this.historial({ limite: 500 })).find((h: any) => Number(h.id) === id);
  }

  /**
   * Prueba una regla sobre algo concreto **sin hacer nada**.
   *
   * Es como se depura una automatización antes de activarla: qué datos ve,
   * si las condiciones se cumplen y qué haría, con los textos ya rellenos.
   */
  async simular(entrada: any, entidadId: number) {
    const { definicion, errores } = validarAutomatizacion(entrada);
    if (!definicion) throw new BadRequestException(errores.join(' '));
    const d = disparador(definicion.disparador)!;
    const ctx = await this.contexto(d.entidad, entidadId, { umbral: definicion.umbral });
    if (!ctx) throw new NotFoundException(`No existe ese ${d.entidad}.`);

    const veredicto = evaluar(definicion.condiciones, ctx);
    const supervisorDe = await this.supervisores();
    const vars = variables(ctx);
    return {
      datos: limpio(ctx),
      cumple: veredicto.cumple,
      falla: veredicto.falla ? describirCondicion(veredicto.falla, camposDe(d)) : null,
      acciones: definicion.acciones.map((a) => ({
        accion: ACCIONES[a.tipo],
        espera: a.tras_dias ?? 0,
        para: a.para ? resolverDestinatario(a.para, ctx.comercial, supervisorDe) ?? sinDestinatario(a.para) : null,
        texto: [a.titulo, a.texto, a.asunto].filter(Boolean).map((t) => personalizar(t!, vars)).join(' · ') || null,
      })),
    };
  }

  // ================================================================ avisos

  avisos(usuario: string) {
    return this.dataSource.query(
      `SELECT id, titulo, texto, enlace, creado_en, leido_en
         FROM crm.aviso WHERE para = $1
        ORDER BY leido_en IS NOT NULL, creado_en DESC LIMIT 50`,
      [usuario],
    );
  }

  async marcarLeido(id: number, usuario: string) {
    // Sólo los propios: con un id cualquiera se podrían marcar los de otro.
    await this.dataSource.query(
      `UPDATE crm.aviso SET leido_en = coalesce(leido_en, now()) WHERE id = $1 AND para = $2`,
      [id, usuario],
    );
    return this.avisos(usuario);
  }

  async marcarTodos(usuario: string) {
    await this.dataSource.query(
      `UPDATE crm.aviso SET leido_en = now() WHERE para = $1 AND leido_en IS NULL`,
      [usuario],
    );
    return this.avisos(usuario);
  }
}

// ---------------------------------------------------------------- ayudantes

function estadoDe(resultados: Resultado[]): 'ok' | 'parcial' | 'error' | 'omitida' {
  const errores = resultados.filter((r) => r.estado === 'error').length;
  const buenos = resultados.filter((r) => r.estado === 'ok' || r.estado === 'programada').length;
  if (errores && buenos) return 'parcial';
  if (errores) return 'error';
  if (!buenos) return 'omitida';
  return 'ok';
}

function primerError(resultados: Resultado[]): string | null {
  const e = resultados.find((r) => r.estado === 'error');
  return e ? `${e.accion}: ${e.mensaje}` : null;
}

function sinDestinatario(para: string | undefined): string {
  return para === 'supervisor'
    ? 'El responsable no tiene supervisor: no hay a quién escalar.'
    : 'No tiene responsable asignado.';
}

const dinero = (v: unknown) =>
  v === null || v === undefined || v === ''
    ? ''
    : `$${Number(v).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Las variables de los textos, con el dinero ya escrito como dinero. */
function variables(ctx: Contexto): Record<string, string | null> {
  const salida: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(ctx)) {
    if (k.startsWith('_') || (v !== null && typeof v === 'object')) continue;
    salida[k] = v === null || v === undefined ? null : String(v);
  }
  salida.monto = dinero(ctx.monto);
  salida.total = dinero(ctx.total);
  salida.etapa = ctx.hasta_nombre ?? ctx.etapa_nombre ?? ctx.etapa ?? null;
  salida.desde = ctx.desde_nombre ?? ctx.desde ?? null;
  salida.producto = ctx.producto_nombre ?? ctx.producto ?? null;
  return salida;
}

/** El contexto sin lo interno, para el webhook y la simulación. */
function limpio(ctx: Contexto) {
  return Object.fromEntries(Object.entries(ctx).filter(([k]) => !k.startsWith('_')));
}
