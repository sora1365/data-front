import { MigrationInterface, QueryRunner } from 'typeorm';

export class RepresentantesLegales1700000050000 implements MigrationInterface {
  private async esquema(q: QueryRunner): Promise<string> {
    const [tabla] = await q.query(`
      SELECT quote_ident(current_schema()) AS esquema
      FROM pg_class WHERE oid = 'companias'::regclass AND relkind IN ('r','p')
    `);
    if (!tabla) throw new Error('Se requiere la tabla física companias');
    return tabla.esquema;
  }

  async up(q: QueryRunner) {
    const esquema = await this.esquema(q);
    await q.query(`
      ALTER TABLE companias ADD COLUMN representantes_legales jsonb,
        ADD COLUMN representantes_consultado_en timestamptz;
      CREATE INDEX IF NOT EXISTS idx_companias_ruc ON companias(ruc);
      CREATE FUNCTION ${esquema}.limpiar_representantes_por_ruc() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        NEW.representantes_legales := NULL;
        NEW.representantes_consultado_en := NULL;
        RETURN NEW;
      END $$;
      CREATE TRIGGER limpiar_representantes BEFORE UPDATE OF ruc ON companias
        FOR EACH ROW WHEN (OLD.ruc IS DISTINCT FROM NEW.ruc)
        EXECUTE FUNCTION ${esquema}.limpiar_representantes_por_ruc();
      CREATE TABLE compania_representantes_jobs (
        id uuid PRIMARY KEY,
        estado text NOT NULL CHECK (estado IN ('PENDIENTE','PROCESANDO','COMPLETADO','FALLIDO')),
        total integer NOT NULL DEFAULT 0,
        con_representantes integer NOT NULL DEFAULT 0,
        sin_representantes integer NOT NULL DEFAULT 0,
        fallidos integer NOT NULL DEFAULT 0,
        iniciado_en timestamptz NOT NULL DEFAULT now(),
        actualizado_en timestamptz NOT NULL DEFAULT now(),
        finalizado_en timestamptz,
        error text,
        token uuid,
        reservado_hasta timestamptz
      );
      CREATE UNIQUE INDEX unico_job_representantes_activo
        ON compania_representantes_jobs ((1)) WHERE finalizado_en IS NULL;
      CREATE TABLE compania_representantes_cola (
        job_id uuid REFERENCES compania_representantes_jobs ON DELETE CASCADE,
        ruc text NOT NULL,
        intentos integer NOT NULL DEFAULT 0,
        PRIMARY KEY(job_id,ruc)
      );
      CREATE INDEX cola_representantes_orden ON compania_representantes_cola(job_id,intentos,ruc);
    `);
  }

  async down(q: QueryRunner) {
    const esquema = await this.esquema(q);
    await q.query(`
      DROP TRIGGER limpiar_representantes ON companias;
      DROP FUNCTION ${esquema}.limpiar_representantes_por_ruc();
      DROP TABLE compania_representantes_cola, compania_representantes_jobs;
      ALTER TABLE companias DROP COLUMN representantes_legales,
        DROP COLUMN representantes_consultado_en;
    `);
  }
}
