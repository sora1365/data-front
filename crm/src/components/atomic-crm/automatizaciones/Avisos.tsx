import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  marcarAvisoLeido,
  marcarTodosLeidos,
  misAvisos,
  type Aviso,
} from "../providers/friday/automatizaciones";

/** Cada cuánto se miran los avisos nuevos. */
const CADA_MS = 60_000;

/**
 * La campana: los avisos de quien está usando el CRM.
 *
 * Se preguntan cada minuto y no con una conexión abierta: un aviso de
 * «oportunidad parada catorce días» no pierde nada por llegar un minuto
 * tarde, y una conexión viva por pestaña no compensa.
 */
export const Avisos = () => {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [abierto, setAbierto] = useState(false);

  const cargar = useCallback(() => {
    misAvisos()
      .then(setAvisos)
      // Sin back o sin usuario la campana se queda vacía en silencio: no es
      // el sitio para enseñar ese error, ya lo enseña la pantalla.
      .catch(() => setAvisos([]));
  }, []);

  useEffect(() => {
    cargar();
    const reloj = setInterval(cargar, CADA_MS);
    return () => clearInterval(reloj);
  }, [cargar]);

  const sinLeer = avisos.filter((a) => !a.leido_en).length;

  return (
    <Popover
      open={abierto}
      onOpenChange={(v) => {
        setAbierto(v);
        if (v) cargar();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={sinLeer ? `Avisos: ${sinLeer} sin leer` : "Avisos"}
        >
          <Bell className="size-4" />
          {sinLeer > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] leading-4 text-center">
              {sinLeer > 9 ? "9+" : sinLeer}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between px-3 py-2 border-b">
          <span className="text-sm font-medium">Avisos</span>
          {sinLeer > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7"
              onClick={() => marcarTodosLeidos().then(setAvisos).catch(() => undefined)}
            >
              Marcar todos
            </Button>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {avisos.length === 0 && (
            <p className="text-sm text-muted-foreground px-3 py-4">Nada por ahora.</p>
          )}
          {avisos.map((a) => {
            const contenido = (
              <>
                <p className={`text-sm ${a.leido_en ? "text-muted-foreground" : "font-medium"}`}>
                  {a.titulo}
                </p>
                {a.texto && <p className="text-xs text-muted-foreground">{a.texto}</p>}
                <p className="text-[11px] text-muted-foreground">
                  {new Date(a.creado_en).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" })}
                </p>
              </>
            );
            const leer = () => {
              if (!a.leido_en) marcarAvisoLeido(a.id).then(setAvisos).catch(() => undefined);
              setAbierto(false);
            };
            return (
              <div key={a.id} className={`px-3 py-2 border-b last:border-b-0 ${a.leido_en ? "" : "bg-muted/40"}`}>
                {a.enlace ? (
                  <Link to={a.enlace} onClick={leer} className="block">
                    {contenido}
                  </Link>
                ) : (
                  <button type="button" onClick={leer} className="block text-left w-full">
                    {contenido}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="px-3 py-2 border-t">
          <Link to="/automatizaciones" className="text-xs underline" onClick={() => setAbierto(false)}>
            Automatizaciones
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
};
