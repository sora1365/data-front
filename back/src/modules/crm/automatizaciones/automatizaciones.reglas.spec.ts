import {
  cumpleCondicion,
  esBucle,
  evaluar,
  PLANTILLAS,
  puedeContactar,
  resolverDestinatario,
  tocaRepetir,
  validarAutomatizacion,
} from './automatizaciones.reglas';

describe('condiciones', () => {
  const ctx = { marca: 'ASCENDRA', monto: 1200, comercial: 'ana', producto: null, etapa: 'propuesta' };

  it('compara texto sin mayúsculas ni espacios', () => {
    expect(cumpleCondicion({ campo: 'marca', operador: 'igual', valor: ' ascendra ' }, ctx)).toBe(true);
    expect(cumpleCondicion({ campo: 'marca', operador: 'distinto', valor: 'friday' }, ctx)).toBe(true);
  });

  it('«es uno de» acepta lista o texto con comas', () => {
    expect(cumpleCondicion({ campo: 'etapa', operador: 'en', valor: ['contacto', 'propuesta'] }, ctx)).toBe(true);
    expect(cumpleCondicion({ campo: 'etapa', operador: 'en', valor: 'contacto, negociacion' }, ctx)).toBe(false);
  });

  it('un campo vacío no cumple «mayor» ni «menor»', () => {
    expect(cumpleCondicion({ campo: 'monto', operador: 'mayor', valor: 1000 }, ctx)).toBe(true);
    expect(cumpleCondicion({ campo: 'monto', operador: 'menor', valor: 500 }, { monto: null })).toBe(false);
  });

  it('vacío y con valor', () => {
    expect(cumpleCondicion({ campo: 'producto', operador: 'vacio' }, ctx)).toBe(true);
    expect(cumpleCondicion({ campo: 'comercial', operador: 'no_vacio' }, ctx)).toBe(true);
  });

  it('dice qué condición falló primero', () => {
    const r = evaluar(
      [
        { campo: 'marca', operador: 'igual', valor: 'ascendra' },
        { campo: 'monto', operador: 'mayor', valor: 5000 },
      ],
      ctx,
    );
    expect(r.cumple).toBe(false);
    expect(r.falla?.campo).toBe('monto');
  });
});

describe('validarAutomatizacion', () => {
  const base = {
    nombre: 'Prueba',
    disparador: 'oportunidad.etapa',
    condiciones: [{ campo: 'hasta', operador: 'igual', valor: 'propuesta' }],
    acciones: [{ tipo: 'avisar', para: 'responsable', titulo: 'Hola' }],
  };

  it('acepta una regla bien formada', () => {
    const r = validarAutomatizacion(base);
    expect(r.errores).toEqual([]);
    expect(r.definicion?.umbral).toBeNull();
  });

  it('rechaza campos que no son del disparador', () => {
    const r = validarAutomatizacion({
      ...base,
      condiciones: [{ campo: 'temperatura', operador: 'igual', valor: 'caliente' }],
    });
    expect(r.errores[0]).toMatch(/temperatura/);
  });

  it('rechaza operadores que no van con el tipo', () => {
    const r = validarAutomatizacion({
      ...base,
      condiciones: [{ campo: 'monto', operador: 'contiene', valor: '1' }],
    });
    expect(r.errores.length).toBe(1);
  });

  it('no deja mover de etapa un lead', () => {
    const r = validarAutomatizacion({
      ...base,
      disparador: 'lead.recibido',
      condiciones: [],
      acciones: [{ tipo: 'mover_etapa', etapa: 'propuesta' }],
    });
    expect(r.errores.join(' ')).toMatch(/no se puede hacer sobre un lead/);
  });

  it('el disparador por tiempo toma su umbral por defecto', () => {
    const r = validarAutomatizacion({ ...base, disparador: 'proforma.sin_abrir', condiciones: [] });
    expect(r.definicion?.umbral).toBe(3);
  });

  it('dice todos los errores juntos', () => {
    const r = validarAutomatizacion({ disparador: 'nada', acciones: [] });
    expect(r.errores.length).toBeGreaterThanOrEqual(3);
  });

  it('rechaza un webhook que no es http', () => {
    const r = validarAutomatizacion({
      ...base,
      acciones: [{ tipo: 'webhook', url: 'file:///etc/passwd' }],
    });
    expect(r.errores.join(' ')).toMatch(/http/);
  });

  it('guarda la espera y la condición de cada acción', () => {
    const r = validarAutomatizacion({
      ...base,
      acciones: [
        {
          tipo: 'avisar',
          para: 'supervisor',
          titulo: 'Escalada',
          tras_dias: 7,
          si: [{ campo: 'etapa', operador: 'distinto', valor: 'ganada' }],
        },
      ],
    });
    expect(r.definicion?.acciones[0]).toMatchObject({ tras_dias: 7, si: [{ campo: 'etapa' }] });
  });

  it.each(PLANTILLAS.map((p) => [p.codigo, p]))('la plantilla %s es válida', (_c, plantilla) => {
    expect(validarAutomatizacion(plantilla).errores).toEqual([]);
  });
});

describe('frecuencia y bucles', () => {
  const ahora = new Date('2026-10-28T12:00:00Z');

  it('sin «repetir», una sola vez', () => {
    expect(tocaRepetir(null, null, ahora)).toBe(true);
    expect(tocaRepetir('2026-01-01T00:00:00Z', null, ahora)).toBe(false);
  });

  it('con «repetir», cuando pasó el plazo', () => {
    expect(tocaRepetir('2026-10-25T12:00:00Z', 7, ahora)).toBe(false);
    expect(tocaRepetir('2026-10-21T12:00:00Z', 7, ahora)).toBe(true);
  });

  it('dos mensajes automáticos al mismo cliente, con 48 horas entre medias', () => {
    expect(puedeContactar('2026-10-27T12:00:00Z', ahora)).toBe(false);
    expect(puedeContactar('2026-10-26T11:00:00Z', ahora)).toBe(true);
    expect(puedeContactar(null, ahora)).toBe(true);
  });

  it('tres veces en diez minutos es un bucle', () => {
    const hace = (min: number) => new Date(ahora.getTime() - min * 60_000);
    expect(esBucle([hace(1), hace(3), hace(8)], ahora)).toBe(true);
    expect(esBucle([hace(1), hace(30), hace(60)], ahora)).toBe(false);
  });
});

describe('destinatario', () => {
  const sup = new Map<string, string | null>([['ana', 'beto'], ['beto', null]]);

  it('responsable, supervisor o alguien fijo', () => {
    expect(resolverDestinatario('responsable', 'ana', sup)).toBe('ana');
    expect(resolverDestinatario('supervisor', 'ana', sup)).toBe('beto');
    expect(resolverDestinatario('usuario:carla', 'ana', sup)).toBe('carla');
  });

  it('sin supervisor no se inventa uno', () => {
    expect(resolverDestinatario('supervisor', 'beto', sup)).toBeNull();
    expect(resolverDestinatario('responsable', null, sup)).toBeNull();
  });
});
