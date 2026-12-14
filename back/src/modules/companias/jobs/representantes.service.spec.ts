import { DataSource } from 'typeorm';
import { RepresentantesService } from './representantes.service';
import { RepresentantesLegales1700000050000 } from '../../../database/migrations/1700000050000-RepresentantesLegales';
import { SriInterrumpido } from './sri.service';

const integrar = process.env.TEST_REPRESENTANTES_PG === '1' ? it : it.skip;
integrar(
  'ejecuta el job con tablas de sesión y SRI simulado',
  async () => {
    const { AppDataSource } = await import('../../../data-source');
    const db = await AppDataSource.initialize();
    const runner = db.createQueryRunner();
    try {
      await runner.connect();
      await runner.query('SET search_path TO pg_temp');
      await runner.query('CREATE TEMP TABLE companias(ruc text)');
      const migration = new RepresentantesLegales1700000050000();
      await migration.up(runner);
      await runner.query(
        "INSERT INTO companias VALUES ('0000000000001'),('0000000000001'),('0000000000002'),('0000000000003'),(NULL),('x')",
      );
      const consultar = jest
        .fn()
        .mockResolvedValueOnce([{ identificacion: '01', nombre: 'Uno' }])
        .mockResolvedValueOnce([])
        .mockRejectedValue(new Error());
      const service = new RepresentantesService(
        {
          manager: runner.manager,
          transaction: runner.manager.transaction.bind(runner.manager),
        } as DataSource,
        { consultar },
      );
      expect((await service.estado()).estado).toBe('SIN_JOB');
      await service.iniciar();
      await expect(service.iniciar()).rejects.toMatchObject({ status: 409 });
      await service.procesarLote();
      expect(await service.estado()).toMatchObject({
        estado: 'PROCESANDO',
        total: 3,
        procesados: 2,
        porcentaje: 66.66,
      });
      for (let i = 0; i < 3; i++) await service.procesarLote();
      expect(await service.estado()).toMatchObject({
        estado: 'COMPLETADO',
        fallidos: 1,
        conRepresentantes: 1,
        sinRepresentantes: 1,
        porcentaje: 100,
      });
      expect(consultar).toHaveBeenCalledTimes(6);
      expect(
        await runner.query(
          'SELECT ruc FROM companias WHERE representantes_legales IS NOT NULL',
        ),
      ).toHaveLength(3);
      consultar.mockRejectedValueOnce(new SriInterrumpido('Límite'));
      await service.iniciar();
      await service.procesarLote();
      expect(await service.estado()).toMatchObject({
        estado: 'FALLIDO',
        total: 1,
        enProceso: false,
      });
      consultar.mockResolvedValueOnce([]);
      await service.iniciar();
      await service.procesarLote();
      await service.iniciar();
      await service.procesarLote();
      expect(await service.estado()).toMatchObject({
        estado: 'COMPLETADO',
        total: 0,
        porcentaje: 100,
      });
      await runner.query("UPDATE companias SET representantes_legales='[]'");
      await runner.query("UPDATE companias SET ruc='nuevo'");
      expect(
        await runner.query(
          'SELECT ruc FROM companias WHERE representantes_legales IS NOT NULL',
        ),
      ).toHaveLength(0);
      await migration.down(runner);
      await runner.query('ALTER TABLE companias RENAME TO base_prueba');
      await runner.query(
        'CREATE TEMP VIEW companias AS SELECT ruc FROM base_prueba',
      );
      await expect(migration.up(runner)).rejects.toThrow(
        'tabla física companias',
      );
    } finally {
      await runner.release();
      await db.destroy();
    }
  },
  40000,
);

it('espacia los inicios 200 ms y permite solapar respuestas lentas', async () => {
  const inicios: number[] = [];
  const items = Array.from({ length: 5 }, (_, i) => ({
    ruc: String(i),
    intentos: 0,
  }));
  const transaction = jest
    .fn()
    .mockResolvedValueOnce({ id: 'job', token: 'token', items })
    .mockResolvedValueOnce(undefined);
  const service = new RepresentantesService(
    { transaction } as unknown as DataSource,
    {
      async consultar() {
        inicios.push(Date.now());
        await new Promise((resolve) => setTimeout(resolve, 350));
        return [];
      },
    },
  );
  await service.procesarLote();
  expect(inicios).toHaveLength(5);
  for (let i = 1; i < inicios.length; i++) {
    expect(inicios[i] - inicios[i - 1]).toBeGreaterThanOrEqual(195);
  }
  expect(inicios[4] - inicios[0]).toBeLessThan(1300);
});
