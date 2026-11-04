import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  activarAutomatizacion,
  automatizaciones as pedirAutomatizaciones,
  borrarAutomatizacion,
  catalogoDeAutomatizaciones,
  guardarAutomatizacion,
  historialDeAutomatizaciones,
  nombreDeDestinatario,
  procesarAhora,
  reintentarEjecucion,
  simularAutomatizacion,
  usarPlantilla,
  type Accion,
  type Automatizacion,
  type Campo,
  type Catalogo,
  type Condicion,
  type Ejecucion,
  type Simulacion,
} from "../providers/friday/automatizaciones";

/**
 * Automatizaciones: si pasa esto, y se cumple aquello, haz lo otro.
 *
 * Se arman con listas, no con código: qué la dispara, qué tiene que cumplirse
 * y qué hacer, en orden. Cada acción puede esperar unos días y volver a mirar
 * una condición antes de hacerse, que es como se escribe «si a los tres días
 * no la abrió, llama».
 *
 * Las reglas nacen apagadas. Encender una es decidir que el CRM le escriba a
 * clientes o reparta trabajo solo, y eso se decide después de probarla.
 */
export const AutomatizacionesPage = () => {
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<Automatizacion | null>(null);
  const [pestana, setPestana] = useState("reglas");

  useEffect(() => {
    catalogoDeAutomatizaciones().then(setCatalogo).catch((e) => setError(e.message));
  }, []);

  if (error) {
    return (
      <Alert variant="destructive" className="m-1">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!catalogo) return <p className="text-sm text-muted-foreground p-1">Cargando…</p>;

  if (editando) {
    return (
      <Editor
        catalogo={catalogo}
        inicial={editando}
        alTerminar={() => {
          setEditando(null);
          setPestana("reglas");
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 p-1">
      <h1 className="text-xl font-semibold">Automatizaciones</h1>
      <Tabs value={pestana} onValueChange={setPestana}>
        <TabsList>
          <TabsTrigger value="reglas">Reglas</TabsTrigger>
          <TabsTrigger value="plantillas">Plantillas</TabsTrigger>
          <TabsTrigger value="historial">Historial</TabsTrigger>
        </TabsList>
        <TabsContent value="reglas" className="mt-3">
          <Reglas catalogo={catalogo} alEditar={setEditando} />
        </TabsContent>
        <TabsContent value="plantillas" className="mt-3">
          <Plantillas catalogo={catalogo} alUsar={setEditando} />
        </TabsContent>
        <TabsContent value="historial" className="mt-3">
          <Historial />
        </TabsContent>
      </Tabs>
    </div>
  );
};

AutomatizacionesPage.path = "/automatizaciones";

const NUEVA: Automatizacion = {
  nombre: "",
  descripcion: null,
  disparador: "oportunidad.etapa",
  umbral: null,
  condiciones: [],
  acciones: [{ tipo: "avisar", para: "responsable", titulo: "" }],
  repetir_cada_dias: null,
};

// ------------------------------------------------------------------ reglas

const Reglas = ({
  catalogo,
  alEditar,
}: {
  catalogo: Catalogo;
  alEditar: (a: Automatizacion) => void;
}) => {
  const [lista, setLista] = useState<Automatizacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setLista(await pedirAutomatizaciones());
      setError(null);
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const nombreDe = (codigo: string) =>
    catalogo.disparadores.find((d) => d.codigo === codigo)?.nombre ?? codigo;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => alEditar({ ...NUEVA, acciones: [...NUEVA.acciones] })}>
          Nueva regla
        </Button>
        <Button
          size="sm"
          variant="outline"
          title="El motor da una vuelta cada 20 segundos; esto la da ya."
          onClick={async () => {
            try {
              const r = await procesarAhora();
              setAviso(
                r.saltada
                  ? `No se procesó: ${r.saltada}.`
                  : `Procesado: ${r.eventos ?? 0} por eventos, ${r.tiempo ?? 0} por tiempo, ${r.pasos ?? 0} acciones que esperaban.`,
              );
              await cargar();
            } catch (e: any) {
              setError(e.message);
            }
          }}
        >
          Procesar ahora
        </Button>
      </div>
      {aviso && <p className="text-sm text-muted-foreground">{aviso}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}

      {lista?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Todavía no hay reglas. Empieza por una plantilla: ya traen lo de siempre
          —propuesta sin abrir, oportunidad parada, bienvenida— y nacen apagadas.
        </p>
      )}

      {lista?.map((a) => (
        <div key={a.id} className="border rounded-lg p-3 flex flex-wrap items-start gap-3">
          <Switch
            checked={Boolean(a.activa)}
            aria-label={a.activa ? "Desactivar" : "Activar"}
            onCheckedChange={async (v) => {
              try {
                await activarAutomatizacion(a.id!, v);
                await cargar();
              } catch (e: any) {
                setError(e.message);
              }
            }}
          />
          <div className="flex-1 min-w-60">
            <p className="text-sm font-medium">
              {a.nombre}{" "}
              {!a.activa && <span className="text-xs font-normal text-muted-foreground">(apagada)</span>}
            </p>
            <p className="text-xs text-muted-foreground">
              {nombreDe(a.disparador)}
              {a.umbral
                ? ` · ${a.umbral} ${catalogo.disparadores.find((d) => d.codigo === a.disparador)?.umbral?.unidad === "horas" ? "horas" : "días"}`
                : ""}
              {a.condiciones.length ? ` · ${a.condiciones.length} condición(es)` : ""}
              {` · ${a.acciones.length} acción(es)`}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Últimos 30 días: {a.hechas_30d ?? 0} aplicada(s)
              {a.errores_30d ? (
                <span className="text-destructive"> · {a.errores_30d} con error</span>
              ) : null}
              {a.en_espera ? ` · ${a.en_espera} acción(es) esperando` : ""}
              {a.ultima ? ` · última ${new Date(a.ultima).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" })}` : ""}
            </p>
          </div>
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => alEditar(a)}>
              Editar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (!window.confirm(`¿Borrar «${a.nombre}» y su historial?`)) return;
                await borrarAutomatizacion(a.id!).catch((e) => setError(e.message));
                await cargar();
              }}
            >
              Borrar
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
};

// -------------------------------------------------------------- plantillas

const Plantillas = ({
  catalogo,
  alUsar,
}: {
  catalogo: Catalogo;
  alUsar: (a: Automatizacion) => void;
}) => {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Se copian apagadas: revisa los textos, pruébalas sobre una oportunidad
        real y enciéndelas desde Reglas.
      </p>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {catalogo.plantillas.map((p) => (
          <div key={p.codigo} className="border rounded-lg p-3 flex flex-col gap-2">
            <p className="text-sm font-medium">{p.nombre}</p>
            <p className="text-xs text-muted-foreground flex-1">{p.descripcion}</p>
            <ul className="text-xs list-disc pl-4">
              {p.acciones.map((a, i) => (
                <li key={i}>
                  {catalogo.acciones.find((x) => x.codigo === a.tipo)?.nombre}
                  {a.para ? ` (${nombreDeDestinatario(a.para)})` : ""}
                  {a.tras_dias ? `, a los ${a.tras_dias} días` : ""}
                </li>
              ))}
            </ul>
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              onClick={async () => {
                try {
                  alUsar(await usarPlantilla(p.codigo));
                } catch (e: any) {
                  setError(e.message);
                }
              }}
            >
              Usar esta plantilla
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
};

// ------------------------------------------------------------------ editor

const Editor = ({
  catalogo,
  inicial,
  alTerminar,
}: {
  catalogo: Catalogo;
  inicial: Automatizacion;
  alTerminar: () => void;
}) => {
  const [regla, setRegla] = useState<Automatizacion>(inicial);
  const [errores, setErrores] = useState<string[]>([]);
  const [prueba, setPrueba] = useState("");
  const [simulacion, setSimulacion] = useState<Simulacion | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const d = catalogo.disparadores.find((x) => x.codigo === regla.disparador);
  const campos = d?.campos ?? [];
  const poner = (cambio: Partial<Automatizacion>) => setRegla((r) => ({ ...r, ...cambio }));

  const porEntidad = useMemo(() => {
    const grupos = new Map<string, typeof catalogo.disparadores>();
    for (const x of catalogo.disparadores) {
      grupos.set(x.entidad, [...(grupos.get(x.entidad) ?? []), x]);
    }
    return [...grupos.entries()];
  }, [catalogo]);

  const guardar = async () => {
    setOcupado(true);
    try {
      await guardarAutomatizacion(regla);
      alTerminar();
    } catch (e: any) {
      // El servidor dice todos los errores juntos, separados por punto.
      setErrores(String(e.message).split(/(?<=\.) (?=[A-ZÁÉÍÓÚ«])/));
    } finally {
      setOcupado(false);
    }
  };

  const probar = async () => {
    setOcupado(true);
    try {
      setSimulacion(await simularAutomatizacion(regla, Number(prueba)));
      setErrores([]);
    } catch (e: any) {
      setSimulacion(null);
      setErrores([e.message]);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 p-1 max-w-4xl">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{regla.id ? "Editar regla" : "Nueva regla"}</h1>
        <Button size="sm" variant="ghost" onClick={alTerminar}>
          Volver
        </Button>
      </div>

      <Seccion titulo="Nombre">
        <Input value={regla.nombre} onChange={(e) => poner({ nombre: e.target.value })} />
        <Textarea
          rows={2}
          placeholder="Para qué sirve (opcional)"
          value={regla.descripcion ?? ""}
          onChange={(e) => poner({ descripcion: e.target.value })}
        />
      </Seccion>

      <Seccion titulo="Cuando…">
        <select
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={regla.disparador}
          onChange={(e) => {
            const nuevo = catalogo.disparadores.find((x) => x.codigo === e.target.value);
            // Al cambiar de disparador las condiciones viejas pueden apuntar a
            // campos que ya no existen: se quitan en vez de dejar que el
            // servidor las rechace una a una.
            poner({
              disparador: e.target.value,
              umbral: nuevo?.umbral?.defecto ?? null,
              condiciones: regla.condiciones.filter((c) => nuevo?.campos.some((x) => x.codigo === c.campo)),
            });
          }}
        >
          {porEntidad.map(([entidad, lista]) => (
            <optgroup key={entidad} label={entidad}>
              {lista.map((x) => (
                <option key={x.codigo} value={x.codigo}>
                  {x.nombre}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {d?.umbral && (
          <label className="text-sm flex items-center gap-2">
            <Input
              className="h-8 w-24"
              type="number"
              min={1}
              value={regla.umbral ?? d.umbral.defecto}
              onChange={(e) => poner({ umbral: Number(e.target.value) })}
            />
            {d.umbral.texto}
          </label>
        )}
      </Seccion>

      <Seccion titulo="…y además se cumple (todas)">
        <Condiciones campos={campos} catalogo={catalogo} valor={regla.condiciones} alCambiar={(c) => poner({ condiciones: c })} />
      </Seccion>

      <Seccion titulo="Entonces">
        {regla.acciones.map((a, i) => (
          <AccionEditor
            key={i}
            indice={i}
            total={regla.acciones.length}
            accion={a}
            catalogo={catalogo}
            campos={campos}
            entidad={d?.entidad}
            alCambiar={(nueva) =>
              poner({ acciones: regla.acciones.map((x, j) => (j === i ? nueva : x)) })
            }
            alQuitar={() => poner({ acciones: regla.acciones.filter((_, j) => j !== i) })}
            alMover={(delta) => {
              const lista = [...regla.acciones];
              const [sacada] = lista.splice(i, 1);
              lista.splice(i + delta, 0, sacada);
              poner({ acciones: lista });
            }}
          />
        ))}
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => poner({ acciones: [...regla.acciones, { tipo: "crear_tarea", para: "responsable", texto: "", dias: 1 }] })}
        >
          + Otra acción
        </Button>
        <p className="text-[11px] text-muted-foreground">
          Variables para los textos: {catalogo.variables.map((v) => `{{${v}}}`).join(" ")}
        </p>
      </Seccion>

      <Seccion titulo="Frecuencia">
        <label className="text-sm flex flex-wrap items-center gap-2">
          No volver a aplicarla sobre lo mismo antes de
          <Input
            className="h-8 w-20"
            type="number"
            min={1}
            placeholder="—"
            value={regla.repetir_cada_dias ?? ""}
            onChange={(e) => poner({ repetir_cada_dias: e.target.value ? Number(e.target.value) : null })}
          />
          días.
        </label>
        <p className="text-[11px] text-muted-foreground">
          {d?.tipo === "tiempo"
            ? "Vacío: una sola vez por oportunidad, lead o ticket mientras siga cumpliendo."
            : "Vacío: cada vez que ocurra el evento."}{" "}
          Además, a un mismo cliente no le llega más de un mensaje automático cada
          48 horas, venga de la regla que venga, y nunca si se dio de baja.
        </p>
      </Seccion>

      <Seccion titulo="Probar sin hacer nada">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Sobre {d?.entidad ?? "el registro"} número</span>
          <Input className="h-8 w-28" inputMode="numeric" value={prueba} onChange={(e) => setPrueba(e.target.value)} />
          <Button size="sm" variant="outline" onClick={probar} disabled={!prueba || ocupado}>
            Probar
          </Button>
        </div>
        {simulacion && (
          <div className="text-sm border rounded-md p-2 flex flex-col gap-1">
            <p className={simulacion.cumple ? "" : "text-destructive"}>
              {simulacion.cumple ? "✓ Se cumple." : `✕ No se cumpliría: ${simulacion.falla}`}
            </p>
            {simulacion.acciones.map((a, i) => (
              <p key={i} className="text-xs">
                {i + 1}. {a.accion}
                {a.espera ? ` (a los ${a.espera} días)` : ""}
                {a.para ? ` → ${a.para}` : ""}
                {a.texto ? `: «${a.texto}»` : ""}
              </p>
            ))}
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Datos que ve la regla</summary>
              <pre className="whitespace-pre-wrap">{JSON.stringify(simulacion.datos, null, 2)}</pre>
            </details>
          </div>
        )}
      </Seccion>

      {errores.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            <ul className="list-disc pl-4">
              {errores.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex gap-2">
        <Button onClick={guardar} disabled={ocupado}>
          Guardar
        </Button>
        <Button variant="ghost" onClick={alTerminar}>
          Cancelar
        </Button>
      </div>
      {!regla.id && (
        <p className="text-xs text-muted-foreground">Se guarda apagada. Enciéndela desde la lista.</p>
      )}
    </div>
  );
};

const Seccion = ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
  <section className="border rounded-lg p-3 flex flex-col gap-2">
    <p className="text-xs uppercase tracking-wide text-muted-foreground">{titulo}</p>
    {children}
  </section>
);

const selector = "h-8 rounded-md border bg-background px-2 text-sm";

const Condiciones = ({
  campos,
  catalogo,
  valor,
  alCambiar,
}: {
  campos: Campo[];
  catalogo: Catalogo;
  valor: Condicion[];
  alCambiar: (c: Condicion[]) => void;
}) => (
  <div className="flex flex-col gap-2">
    {valor.length === 0 && <p className="text-xs text-muted-foreground">Sin condiciones: siempre.</p>}
    {valor.map((c, i) => {
      const campo = campos.find((x) => x.codigo === c.campo);
      const ops = catalogo.operadoresPorTipo[campo?.tipo ?? "texto"];
      const sinValor = c.operador === "vacio" || c.operador === "no_vacio";
      const cambiar = (cambio: Partial<Condicion>) =>
        alCambiar(valor.map((x, j) => (j === i ? { ...x, ...cambio } : x)));
      return (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <select className={selector} value={c.campo} onChange={(e) => cambiar({ campo: e.target.value })}>
            {campos.map((x) => (
              <option key={x.codigo} value={x.codigo}>
                {x.nombre}
              </option>
            ))}
          </select>
          <select className={selector} value={c.operador} onChange={(e) => cambiar({ operador: e.target.value })}>
            {ops.map((o) => (
              <option key={o} value={o}>
                {catalogo.operadores.find((x) => x.codigo === o)?.nombre ?? o}
              </option>
            ))}
          </select>
          {!sinValor && (
            <ValorDeCondicion campo={c.campo} catalogo={catalogo} valor={c.valor} alCambiar={(v) => cambiar({ valor: v })} />
          )}
          <Button size="sm" variant="ghost" onClick={() => alCambiar(valor.filter((_, j) => j !== i))}>
            Quitar
          </Button>
        </div>
      );
    })}
    <Button
      size="sm"
      variant="ghost"
      className="self-start"
      disabled={campos.length === 0}
      onClick={() => alCambiar([...valor, { campo: campos[0].codigo, operador: "igual", valor: "" }])}
    >
      + Condición
    </Button>
  </div>
);

/**
 * El valor de una condición: un desplegable cuando el CRM ya sabe los valores
 * posibles. Escrito a mano, «Negociación» no es «negociacion» y la regla no
 * se dispara nunca sin que nada avise.
 */
const ValorDeCondicion = ({
  campo,
  catalogo,
  valor,
  alCambiar,
}: {
  campo: string;
  catalogo: Catalogo;
  valor: Condicion["valor"];
  alCambiar: (v: string) => void;
}) => {
  const opciones: [string, string][] | null =
    campo === "etapa" || campo === "desde" || campo === "hasta"
      ? catalogo.etapas.map((e) => [e.codigo, e.nombre])
      : campo === "comercial"
        ? catalogo.comerciales.map((c) => [c.usuario, c.nombre])
        : campo === "temperatura"
          ? [["frio", "Frío"], ["tibio", "Tibio"], ["caliente", "Caliente"]]
          : null;
  const texto = Array.isArray(valor) ? valor.join(", ") : String(valor ?? "");
  if (opciones) {
    return (
      <select className={selector} value={texto} onChange={(e) => alCambiar(e.target.value)}>
        <option value="">—</option>
        {opciones.map(([c, n]) => (
          <option key={c} value={c}>
            {n}
          </option>
        ))}
      </select>
    );
  }
  return <Input className="h-8 w-48" value={texto} onChange={(e) => alCambiar(e.target.value)} />;
};

const DESTINATARIOS = [
  ["responsable", "El responsable"],
  ["supervisor", "Su supervisor (escalar)"],
] as const;

const AccionEditor = ({
  indice,
  total,
  accion: a,
  catalogo,
  campos,
  entidad,
  alCambiar,
  alQuitar,
  alMover,
}: {
  indice: number;
  total: number;
  accion: Accion;
  catalogo: Catalogo;
  campos: Campo[];
  entidad?: string;
  alCambiar: (a: Accion) => void;
  alQuitar: () => void;
  alMover: (delta: number) => void;
}) => {
  const poner = (cambio: Partial<Accion>) => alCambiar({ ...a, ...cambio });
  const [conCondicion, setConCondicion] = useState(Boolean(a.si?.length));

  const para = (
    <label className="text-xs text-muted-foreground flex flex-col gap-1">
      Para
      <select
        className={selector}
        value={a.para ?? "responsable"}
        onChange={(e) => poner({ para: e.target.value })}
      >
        {DESTINATARIOS.map(([c, n]) => (
          <option key={c} value={c}>
            {n}
          </option>
        ))}
        {catalogo.comerciales.map((c) => (
          <option key={c.usuario} value={`usuario:${c.usuario}`}>
            {c.nombre}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="border rounded-md p-3 flex flex-col gap-2 bg-muted/30">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground w-5">{indice + 1}.</span>
        <select
          className={selector}
          value={a.tipo}
          onChange={(e) => alCambiar({ tipo: e.target.value, tras_dias: a.tras_dias, si: a.si })}
        >
          {catalogo.acciones.map((x) => (
            <option key={x.codigo} value={x.codigo}>
              {x.nombre}
            </option>
          ))}
        </select>
        <label className="text-sm flex items-center gap-1">
          tras
          <Input
            className="h-8 w-16"
            type="number"
            min={0}
            value={a.tras_dias ?? 0}
            onChange={(e) => poner({ tras_dias: Number(e.target.value) || undefined })}
          />
          días
        </label>
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" disabled={indice === 0} onClick={() => alMover(-1)} aria-label="Subir">
            ↑
          </Button>
          <Button size="sm" variant="ghost" disabled={indice === total - 1} onClick={() => alMover(1)} aria-label="Bajar">
            ↓
          </Button>
          <Button size="sm" variant="ghost" onClick={alQuitar}>
            Quitar
          </Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {(a.tipo === "crear_tarea" || a.tipo === "avisar") && para}
        {a.tipo === "crear_tarea" && (
          <>
            <label className="text-xs text-muted-foreground flex flex-col gap-1">
              Tipo y plazo
              <div className="flex gap-2">
                <select className={selector} value={a.tipo_tarea ?? "seguimiento"} onChange={(e) => poner({ tipo_tarea: e.target.value })}>
                  {catalogo.tiposDeTarea.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <Input
                  className="h-8 w-16"
                  type="number"
                  min={0}
                  value={a.dias ?? 1}
                  onChange={(e) => poner({ dias: Number(e.target.value) })}
                />
                <span className="text-xs self-center">días</span>
              </div>
            </label>
            <label className="text-xs text-muted-foreground flex flex-col gap-1 sm:col-span-2">
              Texto de la tarea
              <Input value={a.texto ?? ""} onChange={(e) => poner({ texto: e.target.value })} />
            </label>
          </>
        )}
        {a.tipo === "avisar" && (
          <>
            <label className="text-xs text-muted-foreground flex flex-col gap-1">
              Título
              <Input value={a.titulo ?? ""} onChange={(e) => poner({ titulo: e.target.value })} />
            </label>
            <label className="text-xs text-muted-foreground flex flex-col gap-1 sm:col-span-2">
              Detalle (opcional)
              <Input value={a.texto ?? ""} onChange={(e) => poner({ texto: e.target.value })} />
            </label>
          </>
        )}
        {a.tipo === "enviar_correo" && (
          <>
            <label className="text-xs text-muted-foreground flex flex-col gap-1 sm:col-span-2">
              Asunto
              <Input value={a.asunto ?? ""} onChange={(e) => poner({ asunto: e.target.value })} />
            </label>
            <label className="text-xs text-muted-foreground flex flex-col gap-1 sm:col-span-2">
              Cuerpo (admite HTML)
              <Textarea rows={4} value={a.cuerpo ?? ""} onChange={(e) => poner({ cuerpo: e.target.value })} />
            </label>
          </>
        )}
        {a.tipo === "enviar_whatsapp" && (
          <label className="text-xs text-muted-foreground flex flex-col gap-1 sm:col-span-2">
            Plantilla aprobada por Meta
            {catalogo.plantillasWhatsapp.length === 0 ? (
              <span className="text-sm text-foreground">No hay plantillas aprobadas todavía.</span>
            ) : (
              <select className={selector} value={a.plantilla ?? ""} onChange={(e) => poner({ plantilla: e.target.value })}>
                <option value="">—</option>
                {catalogo.plantillasWhatsapp.map((p) => (
                  <option key={p.nombre} value={p.nombre}>
                    {p.nombre} ({p.variables} variable/s)
                  </option>
                ))}
              </select>
            )}
            <Input
              placeholder="Valores de las variables, separados por |"
              value={(a.variables ?? []).join(" | ")}
              onChange={(e) => poner({ variables: e.target.value.split("|").map((v) => v.trim()) })}
            />
          </label>
        )}
        {a.tipo === "mover_etapa" && (
          <label className="text-xs text-muted-foreground flex flex-col gap-1">
            A la etapa
            <select className={selector} value={a.etapa ?? ""} onChange={(e) => poner({ etapa: e.target.value })}>
              <option value="">—</option>
              {catalogo.etapas.map((e) => (
                <option key={e.codigo} value={e.codigo}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        {a.tipo === "asignar" && (
          <label className="text-xs text-muted-foreground flex flex-col gap-1">
            A
            <select className={selector} value={a.comercial ?? ""} onChange={(e) => poner({ comercial: e.target.value })}>
              <option value="">—</option>
              {catalogo.comerciales.map((c) => (
                <option key={c.usuario} value={c.usuario}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        {a.tipo === "iniciar_seguimiento" && (
          <label className="text-xs text-muted-foreground flex flex-col gap-1">
            Secuencia
            <select className={selector} value={a.secuencia ?? ""} onChange={(e) => poner({ secuencia: e.target.value })}>
              <option value="">—</option>
              {catalogo.secuencias.map((s) => (
                <option key={s.codigo} value={s.codigo}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        {a.tipo === "webhook" && (
          <label className="text-xs text-muted-foreground flex flex-col gap-1 sm:col-span-2">
            Dirección (Zapier, Make, n8n…)
            <Input placeholder="https://" value={a.url ?? ""} onChange={(e) => poner({ url: e.target.value })} />
          </label>
        )}
      </div>

      {entidad === "lead" && a.tipo === "crear_tarea" && (
        <p className="text-[11px] text-muted-foreground">
          Un lead sin contacto ni oportunidad no tiene dónde colgar una tarea: en ese caso se omite. Para leads nuevos, mejor un aviso.
        </p>
      )}

      <label className="text-sm flex items-center gap-2">
        <input
          type="checkbox"
          checked={conCondicion}
          onChange={(e) => {
            setConCondicion(e.target.checked);
            if (!e.target.checked) poner({ si: undefined });
          }}
        />
        Sólo si, al hacerla, se cumple…
      </label>
      {conCondicion && (
        <Condiciones campos={campos} catalogo={catalogo} valor={a.si ?? []} alCambiar={(si) => poner({ si })} />
      )}
    </div>
  );
};

// --------------------------------------------------------------- historial

const COLOR: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  ok: "default",
  parcial: "destructive",
  error: "destructive",
  omitida: "outline",
};

const NOMBRE_DE_ESTADO: Record<string, string> = {
  ok: "Hecha",
  parcial: "A medias",
  error: "Error",
  omitida: "Descartada",
};

const NOMBRE_DE_PASO: Record<string, string> = {
  ok: "hecha",
  omitida: "descartada",
  error: "error",
  cancelada: "cancelada",
};

const enlaceDe = (e: Ejecucion) =>
  e.entidad === "oportunidad" ? `/deals/${e.entidad_id}/show` : e.entidad === "lead" ? "/leads" : e.entidad === "ticket" ? "/tickets" : null;

const Historial = () => {
  const [estado, setEstado] = useState("");
  const [filas, setFilas] = useState<Ejecucion[]>([]);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setFilas(await historialDeAutomatizaciones({ estado }));
      setError(null);
    } catch (e: any) {
      setError(e.message);
    }
  }, [estado]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {["", "ok", "parcial", "error", "omitida"].map((e) => (
          <Button key={e || "todas"} size="sm" variant={estado === e ? "default" : "outline"} onClick={() => setEstado(e)}>
            {e ? NOMBRE_DE_ESTADO[e] : "Todas"}
          </Button>
        ))}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {filas.length === 0 && <p className="text-sm text-muted-foreground">Nada todavía.</p>}
      {filas.map((e) => {
        const enlace = enlaceDe(e);
        return (
          <div key={e.id} className="border rounded-lg p-3 text-sm flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={COLOR[e.estado]}>{NOMBRE_DE_ESTADO[e.estado]}</Badge>
              <span className="font-medium">{e.automatizacion_nombre}</span>
              <span className="text-xs text-muted-foreground">
                {e.entidad}{" "}
                {enlace ? (
                  <Link className="underline" to={enlace}>
                    #{e.entidad_id}
                  </Link>
                ) : (
                  `#${e.entidad_id}`
                )}{" "}
                · {new Date(e.ocurrido_en).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" })}
              </span>
              {(e.estado === "error" || e.estado === "parcial") && (
                <Button
                  size="sm"
                  variant="outline"
                  className="ml-auto"
                  onClick={async () => {
                    try {
                      await reintentarEjecucion(e.id);
                      await cargar();
                    } catch (err: any) {
                      setError(err.message);
                    }
                  }}
                >
                  Reintentar lo que falló
                </Button>
              )}
            </div>
            {e.estado === "omitida" && e.error && <p className="text-xs text-muted-foreground">{e.error}</p>}
            {e.detalle.map((r, i) => (
              <p key={i} className={`text-xs ${r.estado === "error" ? "text-destructive" : "text-muted-foreground"}`}>
                {r.estado === "ok" ? "✓" : r.estado === "programada" ? "⏱" : r.estado === "error" ? "✕" : "–"} {r.accion}: {r.mensaje}
              </p>
            ))}
            {e.pasos.map((p) => (
              <p key={p.id} className="text-xs text-muted-foreground">
                ⏱ Acción {p.indice + 1}: {p.estado === "pendiente"
                  ? `se hará el ${new Date(p.ejecutar_en).toLocaleDateString("es-EC")}`
                  : `${NOMBRE_DE_PASO[p.estado] ?? p.estado}${p.resultado ? ` — ${p.resultado}` : ""}`}
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
};
