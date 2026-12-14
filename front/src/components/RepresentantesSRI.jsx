import { useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Clock3, LoaderCircle, UserRound, UserRoundMinus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { consultarRepresentantesJob, iniciarRepresentantesJob } from '../services/companias.service'

const numero = n => n.toLocaleString('es-EC')
const estados = {
  SIN_JOB: 'Consulta los RUC pendientes en el SRI.',
  PENDIENTE: 'Preparando la búsqueda…',
  PROCESANDO: 'Consultando representantes…',
  COMPLETADO: 'Búsqueda completada',
  FALLIDO: 'La búsqueda falló',
}

function PersonaSRI({ persona }) {
  return (
    <div className="flex items-center gap-2 py-1 text-left">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-blue-50 text-blue-700">
        <UserRound size={15} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <div className="font-semibold leading-snug whitespace-normal wrap-anywhere text-slate-800">
          {persona.nombre}
        </div>
        <div className="mono text-xs text-slate-600">
          <span className="sr-only">Identificación </span>{persona.identificacion}
        </div>
      </div>
    </div>
  )
}

export function RepresentantesSRI({ lista, compacto = false }) {
  if (lista == null) {
    return (
      <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-600">
        <Clock3 aria-hidden="true" /> Sin consultar
      </Badge>
    )
  }
  if (!lista.length) {
    return (
      <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-900">
        <UserRoundMinus aria-hidden="true" /> Sin representantes registrados
      </Badge>
    )
  }

  const adicionales = lista.slice(1).map(persona => (
    <PersonaSRI key={persona.identificacion} persona={persona} />
  ))
  return (
    <div className={compacto ? 'w-64' : 'divide-y divide-slate-100'}>
      <PersonaSRI persona={lista[0]} />
      {compacto && adicionales.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-blue-700 hover:underline">
            {adicionales.length === 1 ? '1 representante más' : `${adicionales.length} representantes más`}
          </summary>
          {adicionales}
        </details>
      ) : adicionales}
    </div>
  )
}

export function PanelRepresentantes({ alFinalizar }) {
  const [job, setJob] = useState(null)
  const [iniciando, setIniciando] = useState(false)
  const [aviso, setAviso] = useState('')
  const [sinConexion, setSinConexion] = useState(false)
  const activo = job?.enProceso
  const finalizar = useRef(alFinalizar)
  useEffect(() => { finalizar.current = alFinalizar }, [alFinalizar])

  useEffect(() => {
    if (job && !activo) return
    const controller = new AbortController()
    const { signal } = controller
    let timer
    async function consultar() {
      try {
        const siguiente = await consultarRepresentantesJob(signal)
        if (signal.aborted) return
        setSinConexion(false)
        setJob(siguiente)
        if (activo && !siguiente.enProceso) {
          setAviso('')
          finalizar.current()
        }
      } catch {
        if (signal.aborted) return
        setSinConexion(true)
        timer = setTimeout(consultar, 5000)
      }
    }
    // El POST y el conflicto solo dan el identificador. Obtener el detalle enseguida.
    timer = setTimeout(consultar, job?.total == null ? 0 : 5000)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [job, activo])

  async function iniciar() {
    setIniciando(true)
    setAviso('')
    try {
      setJob(await iniciarRepresentantesJob())
    } catch ({ response }) {
      if (response?.status === 409) {
        setAviso('Ya existe una búsqueda en ejecución. Se muestra su progreso.')
        setJob({ estado: 'PENDIENTE', enProceso: true, jobId: response.data?.jobId })
      } else {
        setAviso(response?.data?.mensaje || 'No se pudo confirmar el inicio de la búsqueda.')
        setJob(null)
      }
    } finally {
      setIniciando(false)
    }
  }

  const ocupado = iniciando || activo || !job
  const boton = iniciando ? 'Iniciando…' : !job ? 'Consultando estado…'
    : activo ? 'Procesando…' : 'Iniciar búsqueda'

  return (
    <section className="rounded-xl border bg-card p-4 shadow-sm" aria-label="Representantes legales SRI">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="companias-card-heading">
          <span className="companias-section-icon"><Users size={17} aria-hidden="true" /></span>
          <div>
            <h2 className="text-sm font-semibold">Representantes legales SRI</h2>
            <p className="text-sm text-muted-foreground" role="status">
              {job && estados[job.estado]}
            </p>
          </div>
        </div>
        <Button type="button" disabled={ocupado} onClick={iniciar}>
          {ocupado && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          {boton}
        </Button>
      </div>
      {aviso && <p role="status" className="mt-2 text-sm">{aviso}</p>}
      {sinConexion && <p role="alert">No se pudo actualizar el estado. Se reintentará en 5 segundos.</p>}
      {job?.estado === 'FALLIDO' && <p role="alert" className="text-destructive">{job.error || 'El SRI no pudo completar la consulta.'}</p>}
      {job?.total != null && !['SIN_JOB', 'PENDIENTE'].includes(job.estado) && (
        <div className="mt-3 text-sm tabular-nums">
          <div className="flex items-center gap-3">
            <progress className="h-2 flex-1 min-w-0 accent-blue-600" aria-label="Progreso de búsqueda" max="100" value={job.porcentaje} />
            <strong>{job.porcentaje}%</strong>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            <strong>{numero(job.procesados)} de {numero(job.total)} RUC</strong>
            <span>Pendientes {numero(job.pendientes)}</span>
            <span>Con representantes {numero(job.conRepresentantes)}</span>
            <span>Sin representantes {numero(job.sinRepresentantes)}</span>
            <span>Fallidos {numero(job.fallidos)}</span>
          </div>
        </div>
      )}
    </section>
  )
}
