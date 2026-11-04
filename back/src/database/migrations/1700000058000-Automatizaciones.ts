import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Automatizaciones: si pasa esto, y se cumple aquello, haz lo otro.
 *
 * **Los eventos los escribe la base, no los servicios.** Cada cambio que
 * interesa —una oportunidad que cambia de etapa, un lead que entra, una
 * propuesta aceptada, una venta cobrada— deja una fila en
 * `crm.automatizacion_evento` desde un trigger. Con eventos emitidos a mano
 * desde cada servicio, el día que alguien cambia el estado por otro camino —el
 * API del contable, una corrección en SQL, un módulo nuevo— la automatización
 * no se entera, y nada falla: simplemente no pasa.
 *
 * La tabla de eventos es una bandeja de salida: el motor la vacía con un
 * `UPDATE … RETURNING`, así que un evento se procesa una vez aunque haya dos
 * procesos del back levantados, y si el back está caído los eventos esperan.
 */
export class Automatizaciones1700000058000 implements MigrationInterface {
  name = 'Automatizaciones1700000058000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE crm.automatizacion (
        id          bigserial PRIMARY KEY,
        nombre      text NOT NULL,
        descripcion text NULL,
        activa      boolean NOT NULL DEFAULT false,

        -- Qué la dispara, de la lista de automatizaciones.reglas.ts. Texto y no
        -- CHECK: la lista crece con cada evento nuevo, y validarla en el
        -- código deja el mensaje de error donde alguien lo lee.
        disparador  text NOT NULL,
        -- Parámetro del disparador por tiempo: días u horas según el caso.
        umbral      integer NULL CHECK (umbral IS NULL OR umbral > 0),

        -- [{campo, operador, valor}], todas deben cumplirse.
        condiciones jsonb NOT NULL DEFAULT '[]',
        -- [{tipo, ..., tras_dias?, si?}], en orden.
        acciones    jsonb NOT NULL DEFAULT '[]',

        -- Control de frecuencia: no vuelve a dispararse para la misma
        -- oportunidad, lead o ticket antes de estos días. En nulo, una vez.
        repetir_cada_dias integer NULL CHECK (repetir_cada_dias IS NULL OR repetir_cada_dias > 0),

        plantilla   text NULL,
        creada_por  text NOT NULL,
        creada_en   timestamptz NOT NULL DEFAULT now(),
        actualizada_en timestamptz NOT NULL DEFAULT now()
      )
    `);

    await q.query(`
      CREATE TABLE crm.automatizacion_evento (
        id          bigserial PRIMARY KEY,
        tipo        text NOT NULL,
        entidad     text NOT NULL,
        entidad_id  bigint NOT NULL,
        datos       jsonb NOT NULL DEFAULT '{}',
        ocurrido_en timestamptz NOT NULL DEFAULT now(),
        procesado_en timestamptz NULL
      )
    `);
    await q.query(`
      CREATE INDEX idx_crm_auto_evento_pendiente ON crm.automatizacion_evento (id)
       WHERE procesado_en IS NULL
    `);

    /**
     * Cada vez que una regla se aplicó —o se descartó— sobre algo.
     *
     * Las descartadas también se guardan: «¿por qué no le llegó el correo?»
     * se contesta con «se dio de baja» o «ya recibió otro hace un día», y sin
     * esa fila la respuesta es encogerse de hombros.
     */
    await q.query(`
      CREATE TABLE crm.automatizacion_ejecucion (
        id            bigserial PRIMARY KEY,
        automatizacion bigint NOT NULL REFERENCES crm.automatizacion(id) ON DELETE CASCADE,
        evento        bigint NULL REFERENCES crm.automatizacion_evento(id) ON DELETE SET NULL,
        entidad       text NOT NULL,
        entidad_id    bigint NOT NULL,
        estado        text NOT NULL CHECK (estado IN ('ok','parcial','error','omitida')),
        detalle       jsonb NOT NULL DEFAULT '[]',
        error         text NULL,
        ocurrido_en   timestamptz NOT NULL DEFAULT now()
      )
    `);
    // Un evento no se aplica dos veces con la misma regla, aunque se
    // reprocese.
    await q.query(`
      CREATE UNIQUE INDEX idx_crm_auto_ejec_evento ON crm.automatizacion_ejecucion (automatizacion, evento)
       WHERE evento IS NOT NULL
    `);
    await q.query(`
      CREATE INDEX idx_crm_auto_ejec_entidad
        ON crm.automatizacion_ejecucion (automatizacion, entidad, entidad_id, ocurrido_en DESC)
    `);

    /**
     * Las acciones que esperan: «a los tres días, si no la abrió, llama».
     *
     * Se guarda el paso y no un temporizador en memoria: un reinicio del back
     * —cada despliegue— borraría todas las esperas en curso sin dejar rastro.
     */
    await q.query(`
      CREATE TABLE crm.automatizacion_paso (
        id            bigserial PRIMARY KEY,
        ejecucion     bigint NOT NULL REFERENCES crm.automatizacion_ejecucion(id) ON DELETE CASCADE,
        automatizacion bigint NOT NULL REFERENCES crm.automatizacion(id) ON DELETE CASCADE,
        indice        smallint NOT NULL,
        entidad       text NOT NULL,
        entidad_id    bigint NOT NULL,
        datos_evento  jsonb NOT NULL DEFAULT '{}',
        ejecutar_en   timestamptz NOT NULL,
        estado        text NOT NULL DEFAULT 'pendiente'
                      CHECK (estado IN ('pendiente','ok','omitida','error','cancelada')),
        resultado     text NULL,
        hecho_en      timestamptz NULL
      )
    `);
    await q.query(`
      CREATE INDEX idx_crm_auto_paso_pendiente ON crm.automatizacion_paso (ejecutar_en)
       WHERE estado = 'pendiente'
    `);

    /**
     * Lo que se le mandó a cada destino, para el control de frecuencia.
     *
     * Por destino —correo o teléfono— y no por regla: tres reglas distintas
     * que le escriben al mismo cliente el mismo día son tres correos para
     * él, aunque para el CRM sean tres cosas.
     */
    await q.query(`
      CREATE TABLE crm.automatizacion_contacto (
        id            bigserial PRIMARY KEY,
        canal         text NOT NULL,
        destino       text NOT NULL,
        automatizacion bigint NULL REFERENCES crm.automatizacion(id) ON DELETE SET NULL,
        enviado_en    timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(`
      CREATE INDEX idx_crm_auto_contacto ON crm.automatizacion_contacto (canal, destino, enviado_en DESC)
    `);

    /**
     * Avisos internos: la campana del CRM.
     *
     * Una tarea es algo que hay que hacer; un aviso es algo que hay que saber
     * —«la propuesta de X lleva tres días sin abrirse», «te escalaron esta
     * venta»—. Meter los avisos como tareas llena la agenda de cosas que no
     * se tachan nunca.
     */
    await q.query(`
      CREATE TABLE crm.aviso (
        id          bigserial PRIMARY KEY,
        para        text NOT NULL,
        titulo      text NOT NULL,
        texto       text NULL,
        enlace      text NULL,
        automatizacion bigint NULL REFERENCES crm.automatizacion(id) ON DELETE SET NULL,
        creado_en   timestamptz NOT NULL DEFAULT now(),
        leido_en    timestamptz NULL
      )
    `);
    await q.query(`CREATE INDEX idx_crm_aviso_para ON crm.aviso (para, leido_en, creado_en DESC)`);

    // -------------------------------------------------------------- triggers

    await q.query(`
      CREATE FUNCTION crm.automatizacion_registrar(p_tipo text, p_entidad text, p_id bigint, p_datos jsonb)
      RETURNS void LANGUAGE sql AS $$
        INSERT INTO crm.automatizacion_evento (tipo, entidad, entidad_id, datos)
        VALUES (p_tipo, p_entidad, p_id, coalesce(p_datos, '{}'::jsonb))
      $$
    `);

    await q.query(`
      CREATE FUNCTION crm.automatizacion_tg_oportunidad() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM crm.automatizacion_registrar('oportunidad.creada', 'oportunidad', NEW.id, '{}'::jsonb);
        RETURN NULL;
      END $$
    `);
    await q.query(`
      CREATE TRIGGER automatizacion_oportunidad AFTER INSERT ON crm.oportunidad
        FOR EACH ROW EXECUTE FUNCTION crm.automatizacion_tg_oportunidad()
    `);

    /**
     * El cambio de etapa, y además ganada o perdida como eventos propios.
     *
     * El primer asiento —el de la apertura, sin `desde`— no es un cambio de
     * etapa: es la creación, que ya tiene su evento. Contarlo dos veces
     * dispararía las reglas de «entró en contacto» al abrir cada oportunidad.
     */
    await q.query(`
      CREATE FUNCTION crm.automatizacion_tg_etapa() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE e record;
      BEGIN
        IF NEW.desde IS NULL OR NEW.desde = NEW.hasta THEN RETURN NULL; END IF;
        SELECT es_ganada, es_perdida INTO e FROM crm.etapa WHERE codigo = NEW.hasta;
        PERFORM crm.automatizacion_registrar('oportunidad.etapa', 'oportunidad', NEW.oportunidad,
          jsonb_build_object('desde', NEW.desde, 'hasta', NEW.hasta));
        IF e.es_ganada THEN
          PERFORM crm.automatizacion_registrar('oportunidad.ganada', 'oportunidad', NEW.oportunidad,
            jsonb_build_object('desde', NEW.desde));
        ELSIF e.es_perdida THEN
          PERFORM crm.automatizacion_registrar('oportunidad.perdida', 'oportunidad', NEW.oportunidad,
            jsonb_build_object('desde', NEW.desde));
        END IF;
        RETURN NULL;
      END $$
    `);
    await q.query(`
      CREATE TRIGGER automatizacion_etapa AFTER INSERT ON crm.oportunidad_etapa
        FOR EACH ROW EXECUTE FUNCTION crm.automatizacion_tg_etapa()
    `);

    await q.query(`
      CREATE FUNCTION crm.automatizacion_tg_lead() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM crm.automatizacion_registrar('lead.recibido', 'lead', NEW.id, '{}'::jsonb);
        RETURN NULL;
      END $$
    `);
    await q.query(`
      CREATE TRIGGER automatizacion_lead AFTER INSERT ON crm.lead
        FOR EACH ROW EXECUTE FUNCTION crm.automatizacion_tg_lead()
    `);

    await q.query(`
      CREATE FUNCTION crm.automatizacion_tg_proforma() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.estado IN ('enviada','aceptada','rechazada') THEN
          PERFORM crm.automatizacion_registrar('proforma.' || NEW.estado, 'proforma', NEW.id,
            jsonb_build_object('desde', OLD.estado));
        END IF;
        RETURN NULL;
      END $$
    `);
    await q.query(`
      CREATE TRIGGER automatizacion_proforma AFTER UPDATE OF estado ON crm.proforma
        FOR EACH ROW WHEN (OLD.estado IS DISTINCT FROM NEW.estado)
        EXECUTE FUNCTION crm.automatizacion_tg_proforma()
    `);

    await q.query(`
      CREATE FUNCTION crm.automatizacion_tg_ticket() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM crm.automatizacion_registrar('ticket.creado', 'ticket', NEW.id, '{}'::jsonb);
        RETURN NULL;
      END $$
    `);
    await q.query(`
      CREATE TRIGGER automatizacion_ticket AFTER INSERT ON crm.ticket
        FOR EACH ROW EXECUTE FUNCTION crm.automatizacion_tg_ticket()
    `);

    await q.query(`
      CREATE FUNCTION crm.automatizacion_tg_venta() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.estado IN ('facturada','cobrada') THEN
          PERFORM crm.automatizacion_registrar('venta.' || NEW.estado, 'venta', NEW.id,
            jsonb_build_object('desde', OLD.estado));
        END IF;
        RETURN NULL;
      END $$
    `);
    await q.query(`
      CREATE TRIGGER automatizacion_venta AFTER UPDATE OF estado ON crm.venta
        FOR EACH ROW WHEN (OLD.estado IS DISTINCT FROM NEW.estado)
        EXECUTE FUNCTION crm.automatizacion_tg_venta()
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const [trigger, tabla] of [
      ['automatizacion_venta', 'crm.venta'],
      ['automatizacion_ticket', 'crm.ticket'],
      ['automatizacion_proforma', 'crm.proforma'],
      ['automatizacion_lead', 'crm.lead'],
      ['automatizacion_etapa', 'crm.oportunidad_etapa'],
      ['automatizacion_oportunidad', 'crm.oportunidad'],
    ]) {
      await q.query(`DROP TRIGGER IF EXISTS ${trigger} ON ${tabla}`);
    }
    for (const funcion of [
      'automatizacion_tg_venta',
      'automatizacion_tg_ticket',
      'automatizacion_tg_proforma',
      'automatizacion_tg_lead',
      'automatizacion_tg_etapa',
      'automatizacion_tg_oportunidad',
    ]) {
      await q.query(`DROP FUNCTION IF EXISTS crm.${funcion}()`);
    }
    await q.query(`DROP FUNCTION IF EXISTS crm.automatizacion_registrar(text, text, bigint, jsonb)`);
    await q.query(`DROP TABLE IF EXISTS crm.aviso`);
    await q.query(`DROP TABLE IF EXISTS crm.automatizacion_contacto`);
    await q.query(`DROP TABLE IF EXISTS crm.automatizacion_paso`);
    await q.query(`DROP TABLE IF EXISTS crm.automatizacion_ejecucion`);
    await q.query(`DROP TABLE IF EXISTS crm.automatizacion_evento`);
    await q.query(`DROP TABLE IF EXISTS crm.automatizacion`);
  }
}
