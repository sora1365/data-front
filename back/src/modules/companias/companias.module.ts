import { RepresentantesController } from './jobs/representantes.controller';
import { RepresentantesService } from './jobs/representantes.service';
import { SriService } from './jobs/sri.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Compania } from './entities/compania.entity';
import { CompaniasController } from './companias.controller';
import { CompaniasService } from './companias.service';

@Module({
  imports: [TypeOrmModule.forFeature([Compania])],
  controllers: [RepresentantesController, CompaniasController],
  providers: [SriService, RepresentantesService, CompaniasService],
  exports: [CompaniasService],
})
export class CompaniasModule {}
