# Representantes legales del SRI

La ruta para ambos métodos es `/companias/representantes-legales/job`.

## Integración del botón

1. Al abrir la vista, consultar con GET. Deshabilitar el botón hasta recibir el estado.
2. Al pulsar, bloquear el botón inmediatamente y enviar POST sin cuerpo.
   Tanto 202 como 409 indican que hay que consultar el estado.
3. Mientras `enProceso` sea verdadero, repetir GET cada 5 segundos después
   de recibir la respuesta anterior. Cancelar el temporizador al salir.
   Ante un error de red, volver a consultar GET antes de habilitar el botón.
4. Al terminar, refrescar la lista o ficha visible. Usar `estado` para distinguir
   éxito de fallo y advertir si hay RUC con intentos agotados.

### POST 202

```json
{
  "jobId": "23ccda82-00d2-46bc-89b2-32996bdc4abf",
  "estado": "PENDIENTE",
  "enProceso": true
}
```

### POST 409

```json
{
  "mensaje": "Ya existe un proceso en ejecución",
  "jobId": "23ccda82-00d2-46bc-89b2-32996bdc4abf"
}
```

### GET 200

Devuelve el proceso activo o el último registrado.

```json
{
  "jobId": "23ccda82-00d2-46bc-89b2-32996bdc4abf",
  "estado": "PROCESANDO",
  "enProceso": true,
  "total": 300000,
  "procesados": 75000,
  "pendientes": 225000,
  "conRepresentantes": 72000,
  "sinRepresentantes": 2990,
  "fallidos": 10,
  "porcentaje": 25,
  "iniciadoEn": "2026-12-14T08:00:00.000Z",
  "actualizadoEn": "2026-12-15T05:00:00.000Z",
  "finalizadoEn": null,
  "error": null
}
```

| Estado | enProceso | Vista sugerida |
|---|---|---|
| SIN_JOB | false | Botón habilitado. ID y fechas nulos, contadores en cero |
| PENDIENTE | true | Preparando RUC, indicador sin porcentaje |
| PROCESANDO | true | Barra con porcentaje de 0 a 100 |
| COMPLETADO | false | Resumen y fallidos. Con total cero mostrar «Sin pendientes» |
| FALLIDO | false | Mostrar error y permitir otro intento más tarde |

Los contadores miden RUC distintos de 13 dígitos de todas las compañías,
incluidas las ausentes del último archivo. Cada RUC procesado suma en una
sola categoría. El worker inicia hasta cinco peticiones por segundo (una cada 200 ms),
guarda avances cada cinco RUC y reintenta hasta tres veces al final de la cola.
Tras un reinicio la reserva vence en 90 segundos. HTTP 401, 403 o 429
interrumpen el job. Otro POST recoge los RUC aún sin resultado válido.

## Datos para mostrar

En GET `/companias` se encuentran en cada elemento de `datos`, en GET
`/companias/:expediente` en la raíz y en GET `/companias/:expediente/ficha`
dentro de `compania`.

```json
{
  "representantesLegales": [
    { "identificacion": "0123456789", "nombre": "NOMBRE DE EJEMPLO" }
  ],
  "representantesConsultadoEn": "2026-12-14T08:10:00.000Z"
}
```

Mantener la identificación como texto. Mostrar «Sin consultar» para null
y «Sin representantes registrados» para []. El campo anterior
`representante` pertenece al directorio de la Superintendencia.
