import { Controller, Get, Post, HttpCode } from '@nestjs/common';
import { RepresentantesService } from './representantes.service';

@Controller('companias/representantes-legales/job')
export class RepresentantesController {
  constructor(private readonly jobs: RepresentantesService) {}
  @Post()
  @HttpCode(202)
  iniciar() {
    return this.jobs.iniciar();
  }
  @Get()
  estado() {
    return this.jobs.estado();
  }
}
