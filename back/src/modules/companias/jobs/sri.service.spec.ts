import { SriService, SriInterrumpido } from './sri.service';
describe('Representantes del SRI', () => {
  const api = new SriService();
  const ruc = '0123456789001';
  afterEach(() => {
    jest.restoreAllMocks();
  });
  function responder(datos: unknown, status = 200) {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(Response.json(datos, { status }));
  }
  it('conserva ceros iniciales y solo los dos campos de cada representante', async () => {
    const lista = [
      { nombre: 'Uno', identificacion: '001' },
      { nombre: 'Dos', identificacion: '002' },
    ];
    responder([
      {
        numeroRuc: ruc,
        representantesLegales: lista.map((x) => ({ ...x, extra: true })),
      },
    ]);
    expect(await api.consultar(ruc)).toEqual(lista);
  });
  it('normaliza null para un RUC confirmado', async () => {
    responder([{ numeroRuc: ruc, representantesLegales: null }]);
    expect(await api.consultar(ruc)).toEqual([]);
  });
  it.each(
    [
      [],
      [{ numeroRuc: 'otro', representantesLegales: null }],
      [{ numeroRuc: ruc }],
      [{ numeroRuc: ruc, representantesLegales: [{}] }],
    ].map((datos) => ({ datos })),
  )('rechaza respuestas incompletas o ajenas %#', async ({ datos }) => {
    responder(datos);
    await expect(api.consultar(ruc)).rejects.toThrow();
  });
  it.each([401, 403, 429])('detiene el job ante HTTP %i', async (status) => {
    responder({}, status);
    await expect(api.consultar(ruc)).rejects.toThrow(SriInterrumpido);
  });
});
