import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Usuario } from '../../../common/http/usuario.decorator';
import { AutomatizacionesService } from './automatizaciones.service';

@Controller('crm/automatizaciones')
export class AutomatizacionesController {
  constructor(private readonly automatizaciones: AutomatizacionesService) {}

  /** Disparadores, campos, acciones, plantillas y las listas para elegir. */
  @Get('catalogo')
  catalogo() {
    return this.automatizaciones.catalogo();
  }

  @Get()
  listar() {
    return this.automatizaciones.listar();
  }

  @Get('historial')
  historial(
    @Query('automatizacion') automatizacion?: string,
    @Query('estado') estado?: string,
    @Query('limite') limite?: string,
  ) {
    return this.automatizaciones.historial({
      automatizacion: automatizacion ? Number(automatizacion) : undefined,
      estado: estado || undefined,
      limite: limite ? Number(limite) : undefined,
    });
  }

  @Post('historial/:id/reintentar')
  @HttpCode(200)
  reintentar(@Param('id', ParseIntPipe) id: number, @Usuario() _usuario: string) {
    return this.automatizaciones.reintentar(id);
  }

  /** Da una vuelta del motor ya, sin esperar los veinte segundos. */
  @Post('procesar')
  @HttpCode(200)
  procesar(@Usuario() _usuario: string) {
    return this.automatizaciones.vuelta();
  }

  /** Prueba una regla —guardada o no— sobre algo concreto, sin hacer nada. */
  @Post('simular')
  @HttpCode(200)
  simular(@Body() body: { regla?: unknown; entidad_id?: number }) {
    if (!body?.regla || !body?.entidad_id) {
      throw new BadRequestException('Hace falta la regla y sobre qué probarla.');
    }
    return this.automatizaciones.simular(body.regla, Number(body.entidad_id));
  }

  @Post('plantilla/:codigo')
  desdePlantilla(@Param('codigo') codigo: string, @Usuario() usuario: string) {
    return this.automatizaciones.desdePlantilla(codigo, usuario);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.automatizaciones.obtener(id);
  }

  @Post()
  @HttpCode(200)
  guardar(@Body() body: Record<string, unknown>, @Usuario() usuario: string) {
    return this.automatizaciones.guardar(body ?? {}, usuario);
  }

  @Post(':id/activar')
  @HttpCode(200)
  activar(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { activa?: boolean },
    @Usuario() _usuario: string,
  ) {
    return this.automatizaciones.activar(id, body?.activa !== false);
  }

  @Delete(':id')
  borrar(@Param('id', ParseIntPipe) id: number, @Usuario() _usuario: string) {
    return this.automatizaciones.borrar(id);
  }
}

/**
 * Los avisos de quien pregunta.
 *
 * Cada uno ve los suyos por su `X-Usuario`. No es una barrera —no hay
 * autenticación en el CRM—, es a quién va cada cosa.
 */
@Controller('crm/avisos')
export class AvisosController {
  constructor(private readonly automatizaciones: AutomatizacionesService) {}

  @Get()
  avisos(@Usuario() usuario: string) {
    return this.automatizaciones.avisos(usuario);
  }

  @Post('leidos')
  @HttpCode(200)
  todos(@Usuario() usuario: string) {
    return this.automatizaciones.marcarTodos(usuario);
  }

  @Post(':id/leido')
  @HttpCode(200)
  leido(@Param('id', ParseIntPipe) id: number, @Usuario() usuario: string) {
    return this.automatizaciones.marcarLeido(id, usuario);
  }
}
