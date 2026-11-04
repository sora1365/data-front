# Automatizaciones

«Si pasa esto, y se cumple aquello, haz lo otro.» Módulo 5 del requerimiento.

```
trigger en la base ──► crm.automatizacion_evento ──┐
                                                    ├─► motor (cada 20 s) ─► acciones ─► historial
barrido por tiempo ─────────────────────────────────┘                      └─► esperas (automatizacion_paso)
```

## Los eventos los escribe la base

Cambio de etapa, ganada, perdida, lead recibido, propuesta enviada, aceptada
o rechazada, ticket creado y venta facturada o cobrada los escriben **triggers**
en `crm.automatizacion_evento`, no los servicios. Con eventos emitidos desde el
código, el día que el estado cambia por otro camino —el API del contable, una
corrección en SQL, un módulo nuevo— la regla no se entera y nada falla.

El primer asiento de `oportunidad_etapa` (el de la apertura, sin `desde`) no
cuenta como cambio de etapa: ya tiene su evento, `oportunidad.creada`.

## Los disparadores por tiempo miran hacia atrás con límite

«Propuesta sin abrir 3 días», «oportunidad parada 14 días»… se buscan en cada
vuelta, y cada consulta tiene un **límite hacia atrás** (30 días más el umbral,
o 7 días para leads y tickets). Sin él, encender una regla dispararía sobre todo
el histórico el mismo minuto.

Sin «repetir cada», una regla por tiempo se aplica **una vez** por oportunidad,
lead o ticket. Si sus condiciones no se cumplen no se escribe nada: se vuelve a
mirar en la vuelta siguiente.

## Esperas y bifurcaciones

Cada acción puede llevar `tras_dias` y su propia condición `si`. La espera se
guarda en `crm.automatizacion_paso` —un reinicio del back no la pierde— y al
cumplirse se **recarga el contexto**: la espera existe para mirar cómo está la
cosa entonces, no cuando se programó. Desactivar una regla cancela sus esperas.

## Lo que impide que el CRM moleste

- **Frecuencia por cliente**: un mensaje automático (correo o WhatsApp) cada 48 h
  como mucho por destino, venga de la regla que venga.
- **Consentimiento**: a un correo dado de baja no se le escribe.
- **Bucles**: la misma regla tres veces en diez minutos sobre lo mismo se para y
  lo deja escrito.
- **Nacen apagadas**: reglas nuevas y plantillas se guardan desactivadas.

## Lo que se guarda

Cada aplicación queda en `crm.automatizacion_ejecucion` con el resultado de cada
acción, **también las descartadas** («no se cumple: importe vale 300», «se dio de
baja»). Una acción que falla no tumba las demás: la ejecución queda «a medias» y
se puede reintentar sólo lo que falló.

Los avisos internos van a `crm.aviso` (la campana del CRM): una tarea es algo que
hay que hacer; un aviso, algo que hay que saber.

## Un motor a la vez

La vuelta corre bajo `pg_try_advisory_lock`. Con dos procesos del back, el
segundo se salta la vuelta en vez de mandar el mismo correo otra vez.
`AUTOMATIZACIONES=no` apaga el motor.

## Endpoints

| Método | Ruta | Para |
|---|---|---|
| `GET` | `/crm/automatizaciones/catalogo` | Disparadores, campos, acciones, plantillas |
| `GET` / `POST` | `/crm/automatizaciones` | Listar / guardar (valida todo junto) |
| `POST` | `/crm/automatizaciones/plantilla/:codigo` | Copiar una plantilla, apagada |
| `POST` | `/crm/automatizaciones/:id/activar` | `{activa}` |
| `POST` | `/crm/automatizaciones/simular` | Probar sobre un registro sin hacer nada |
| `POST` | `/crm/automatizaciones/procesar` | Dar una vuelta ya |
| `GET` | `/crm/automatizaciones/historial` | Ejecuciones y esperas |
| `POST` | `/crm/automatizaciones/historial/:id/reintentar` | Sólo lo que falló |
| `GET` | `/crm/avisos` | Los avisos de quien pregunta (`X-Usuario`) |
