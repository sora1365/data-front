import { Module } from '@nestjs/common';
import { CampaniasModule } from '../campanias/campanias.module';
import { CrmModule } from '../crm.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { AutomatizacionesController, AvisosController } from './automatizaciones.controller';
import { AutomatizacionesService } from './automatizaciones.service';

/**
 * Módulo aparte y no dentro de `CrmModule`: las automatizaciones usan el CRM,
 * las campañas y WhatsApp, y ninguno de ellos tiene que saber que existen.
 * Los eventos les llegan por los triggers de la base, no por llamadas.
 */
@Module({
  imports: [CrmModule, CampaniasModule, WhatsappModule],
  controllers: [AutomatizacionesController, AvisosController],
  providers: [AutomatizacionesService],
})
export class AutomatizacionesModule {}
