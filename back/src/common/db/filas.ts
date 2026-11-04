/**
 * Las filas de un resultado de `dataSource.query`.
 *
 * Con Postgres, TypeORM devuelve el array de filas en un SELECT o un INSERT,
 * pero en un UPDATE o un DELETE —aunque lleven RETURNING— devuelve
 * `[filas, afectadas]`. Sin normalizarlo, recorrer el resultado de un
 * `UPDATE … RETURNING` da dos vueltas: una con el array de filas y otra con un
 * número, y nada falla de forma visible.
 */
export function filasDe<T = any>(resultado: unknown): T[] {
  return Array.isArray(resultado) && Array.isArray(resultado[0])
    ? (resultado[0] as T[])
    : ((resultado as T[]) ?? []);
}
