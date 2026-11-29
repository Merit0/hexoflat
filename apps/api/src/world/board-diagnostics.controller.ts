import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import {
  boardGenerationSchema,
  projectBoardGeneration,
} from '@hexoflat/engine/boards/pipeline/generation-diagnostics';
import { JwtAuthGuard, type AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DB, type Db } from '../db/db.module';
import { findActiveExpedition, readServerDocument } from '../expedition/expedition-store';
import { HeroesService } from '../heroes/heroes.service';
import { worldDocumentKey } from './world-documents';
import { mapIdsIn, readWorldIndex } from './world-index';

const mapIdSchema = z.guid();
const storedBoardSchema = z.object({ mapId: mapIdSchema, boardGeneration: z.unknown().optional() });

@Controller('player/dev/board-diagnostics')
@UseGuards(JwtAuthGuard)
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
    const raw = await readServerDocument(this.db, expeditionId, worldDocumentKey(mapId));
    const stored = raw && storedBoardSchema.safeParse(JSON.parse(raw));
    if (!stored || !stored.success || stored.data.mapId !== mapId)
      throw new NotFoundException({ code: 'NO_WORLD' });
    const generation = boardGenerationSchema.safeParse(stored.data.boardGeneration);
    if (!generation.success) return { mapId, status: 'UNAVAILABLE' } as const;
    return {
      mapId,
      status: 'AVAILABLE',
      generation: projectBoardGeneration(generation.data),
    } as const;
  }
}
