import { Injectable } from '@nestjs/common';

const URL_SRI =
  'https://srienlinea.sri.gob.ec/sri-catastro-sujeto-servicio-internet/rest/ConsolidadoContribuyente/obtenerPorNumerosRuc';

export class SriInterrumpido extends Error {}

@Injectable()
export class SriService {
  async consultar(
    ruc: string,
  ): Promise<{ nombre: string; identificacion: string }[]> {
    const res = await fetch(URL_SRI + '?ruc=' + encodeURIComponent(ruc), {
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    if (!res.ok) {
      void res.body?.cancel();
      if ([401, 403, 429].includes(res.status)) {
        throw new SriInterrumpido(
          'El SRI limitó el acceso (HTTP ' +
            res.status +
            '). Intente más tarde.',
        );
      }
      throw new Error('Respuesta HTTP inesperada');
    }
    const data = await res.json();
    const fila = Array.isArray(data) && data.find((x) => x?.numeroRuc === ruc);
    const lista = fila?.representantesLegales;
    if (lista === null) return [];
    if (!Array.isArray(lista))
      throw new Error('Respuesta sin datos del RUC solicitado');
    return lista.map((item) => {
      if (
        typeof item?.nombre !== 'string' ||
        !item.nombre.trim() ||
        typeof item.identificacion !== 'string' ||
        !item.identificacion.trim()
      )
        throw new Error('Representante inválido');
      return { nombre: item.nombre, identificacion: item.identificacion };
    });
  }
}
