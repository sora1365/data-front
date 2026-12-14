import {
  ConflictException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { DataSource, EntityManager } from 'typeorm';
import { SriService, SriInterrumpido } from './sri.service';

type Item = { ruc: string; intentos: number };
type Lote = { id: string; token: string; items: Item[] };
const intervaloMs = 1000 / 5;
const tabla = 'compania_representantes_jobs';
const cola = 'compania_representantes_cola';

@Injectable()
export class RepresentantesService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private timer?: NodeJS.Timeout;
  private cerrado = false;
  private readonly logger = new Logger(RepresentantesService.name);
  constructor(
    private readonly db: DataSource,
    private readonly sri: SriService,
  ) {}

  async iniciar() {
    return this.db.transaction(async (tx) => {
      const id = randomUUID();
      const [nuevo] = await tx.query(
        `INSERT INTO ${tabla}(id,estado) VALUES($1,'PENDIENTE') ON CONFLICT DO NOTHING RETURNING id`,
        [id],
      );
      if (!nuevo) {
        const actual = await this.estado(tx);
        throw new ConflictException({
          mensaje: 'Ya existe un proceso en ejecución',
          jobId: actual.jobId,
        });
      }
      return { jobId: id, estado: 'PENDIENTE', enProceso: true };
    });
  }

  async estado(tx: EntityManager = this.db.manager) {
    const [j] = await tx.query(
      `SELECT * FROM ${tabla} ORDER BY (finalizado_en IS NULL) DESC,iniciado_en DESC LIMIT 1`,
    );
    const procesados = j
      ? j.con_representantes + j.sin_representantes + j.fallidos
      : 0;
    const total = j?.total ?? 0;
    return {
      jobId: j?.id ?? null,
      estado: j?.estado ?? 'SIN_JOB',
      enProceso: !!j && !j.finalizado_en,
      total,
      procesados,
      pendientes: total - procesados,
      conRepresentantes: j?.con_representantes ?? 0,
      sinRepresentantes: j?.sin_representantes ?? 0,
      fallidos: j?.fallidos ?? 0,
      porcentaje:
        j?.estado === 'COMPLETADO'
          ? 100
          : total
            ? Math.floor((procesados * 10000) / total) / 100
            : 0,
      iniciadoEn: j?.iniciado_en ?? null,
      actualizadoEn: j?.actualizado_en ?? null,
      finalizadoEn: j?.finalizado_en ?? null,
      error: j?.error ?? null,
    };
  }

  onApplicationBootstrap() {
    this.programar(0);
  }
  onModuleDestroy() {
    this.cerrado = true;
    clearTimeout(this.timer);
  }
  private programar(ms: number) {
    if (this.cerrado) return;
    this.timer = setTimeout(async () => {
      let pausa = 5000;
      try {
        if (await this.procesarLote()) pausa = 0;
      } catch {
        this.logger.error(
          'No se pudo procesar la cola de representantes. Se reintentará.',
        );
      }
      this.programar(pausa);
    }, ms);
    this.timer.unref();
  }

  // La reserva vence tras un reinicio. Nunca se mantiene una transacción durante HTTP.
  private reservar(): Promise<Lote | null> {
    return this.db.transaction(async (tx) => {
      const [job] =
        await tx.query(`SELECT id,estado FROM ${tabla} WHERE finalizado_en IS NULL
    AND (reservado_hasta IS NULL OR reservado_hasta<=now()) FOR UPDATE SKIP LOCKED`);
      if (!job) return null;
      const { id } = job;
      if (job.estado === 'PENDIENTE') {
        await tx.query(
          `INSERT INTO ${cola}(job_id,ruc)
      SELECT DISTINCT $1::uuid,ruc FROM companias
      WHERE representantes_legales IS NULL AND ruc ~ '^[0-9]{13}$'`,
          [id],
        );
        await tx.query(
          `UPDATE ${tabla} SET total=(SELECT count(*) FROM ${cola} WHERE job_id=$1),estado='PROCESANDO' WHERE id=$1`,
          [id],
        );
      }
      const items: Item[] = await tx.query(
        `SELECT ruc,intentos FROM ${cola} WHERE job_id=$1 ORDER BY intentos,ruc LIMIT 5`,
        [id],
      );
      const token = randomUUID();
      await tx.query(
        `UPDATE ${tabla} SET token=$2,reservado_hasta=now()+interval '90 seconds',actualizado_en=now() WHERE id=$1`,
        [id, token],
      );
      return { id, token, items };
    });
  }

  async procesarLote() {
    const lote = await this.reservar();
    if (!lote) return false;
    const { id, token, items } = lote;
    const datos: {
      ruc: string;
      lista: Awaited<ReturnType<SriService['consultar']>>;
    }[] = [];
    const reintentar: string[] = [];
    const fallidos: string[] = [];
    let error: string | null = null;
    const consultar = async ({ ruc, intentos }: Item) => {
      try {
        datos.push({ ruc, lista: await this.sri.consultar(ruc) });
      } catch (e) {
        if (e instanceof SriInterrumpido) {
          error ??= e.message;
          return;
        }
        (intentos < 3 ? reintentar : fallidos).push(ruc);
      }
    };

    // Espaciar también el último inicio respecto al siguiente lote.
    const consultas: Promise<void>[] = [];
    for (const item of items) {
      if (this.cerrado || error !== null) break;
      consultas.push(consultar(item));
      await esperar(intervaloMs);
    }
    await Promise.all(consultas);
    await this.db.transaction(async (tx) => {
      const [job] = await tx.query(
        `SELECT * FROM ${tabla} WHERE id=$1 AND token=$2 FOR UPDATE`,
        [id, token],
      );
      if (!job) return;
      if (datos.length)
        await tx.query(
          `UPDATE companias c SET representantes_legales=d.lista,representantes_consultado_en=now()
    FROM jsonb_to_recordset($1::jsonb) AS d(ruc text,lista jsonb)
    WHERE c.ruc=d.ruc AND c.representantes_legales IS NULL`,
          [JSON.stringify(datos)],
        );
      const con = datos.filter((d) => d.lista.length).length;
      const completo =
        job.total ===
        job.con_representantes +
          job.sin_representantes +
          job.fallidos +
          datos.length +
          fallidos.length;
      if (error) await tx.query(`DELETE FROM ${cola} WHERE job_id=$1`, [id]);
      else {
        await tx.query(
          `DELETE FROM ${cola} WHERE job_id=$1 AND ruc=ANY($2::text[])`,
          [id, [...datos.map((d) => d.ruc), ...fallidos]],
        );
        if (reintentar.length)
          await tx.query(
            `UPDATE ${cola} SET intentos=intentos+1 WHERE job_id=$1 AND ruc=ANY($2::text[])`,
            [id, reintentar],
          );
      }
      await tx.query(
        `UPDATE ${tabla} SET con_representantes=con_representantes+$2,
    sin_representantes=sin_representantes+$3,fallidos=fallidos+$4,
    estado=$5,error=$6,actualizado_en=now(),finalizado_en=CASE WHEN $5='PROCESANDO' THEN NULL ELSE now() END,
    token=NULL,reservado_hasta=NULL WHERE id=$1`,
        [
          id,
          con,
          datos.length - con,
          fallidos.length,
          error ? 'FALLIDO' : completo ? 'COMPLETADO' : 'PROCESANDO',
          error,
        ],
      );
    });
    return true;
  }
}
