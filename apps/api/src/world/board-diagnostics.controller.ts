import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import {
  boardGenerationSchema,
  projectBoardGeneration,
} from '@hexoflat/engine/board-setup/pipeline/generation-diagnostics';
import { JwtAuthGuard, type AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DB, type Db } from '../db/db.module';
import { findActiveExpedition } from '../expedition/expedition-store';
import { HeroesService } from '../heroes/heroes.service';
import { SaveDocumentFilter } from '../common/save-document.filter';
import { readStoredWorldHeader } from './world-documents';
import { mapIdsIn, readWorldIndex } from './world-index';

const mapIdSchema = z.guid();
@Controller('player/dev/board-diagnostics')
@UseGuards(JwtAuthGuard)
@UseFilters(SaveDocumentFilter)
export class BoardDiagnosticsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(HeroesService) private readonly heroes: HeroesService,
  ) {}

  @Get(':mapId')
  @Header('Cache-Control', 'no-store')
  async inspect(@Req() request: AuthenticatedRequest, @Param('mapId') mapId: string) {
    if (process.env.NODE_ENV === 'production' || process.env.HEXOFLAT_DEV_BOARD_DIAGNOSTICS !== '1')
      throw new NotFoundException({ code: 'BOARD_DIAGNOSTICS_DISABLED' });
    if (!mapIdSchema.safeParse(mapId).success) throw new NotFoundException({ code: 'NO_WORLD' });
    const hero = await this.heroes.findByUserId(request.user.sub);
    const expeditionId = hero && (await findActiveExpedition(this.db, hero.id));
    if (!expeditionId) throw new NotFoundException({ code: 'NO_WORLD' });
    const index = await readWorldIndex(this.db, expeditionId);
    if (!mapIdsIn(index).includes(mapId)) throw new NotFoundException({ code: 'NO_WORLD' });
    const stored = await readStoredWorldHeader(this.db, expeditionId, mapId);
    if (!stored) throw new NotFoundException({ code: 'NO_WORLD' });
    const generation = boardGenerationSchema.safeParse(stored.document.boardGeneration);
    if (!generation.success) return { mapId, status: 'UNAVAILABLE' } as const;
    return {
      mapId,
      status: 'AVAILABLE',
      generation: projectBoardGeneration(generation.data),
    } as const;
  }
}
