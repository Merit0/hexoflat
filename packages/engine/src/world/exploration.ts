import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { assertNever } from '../utils/assert-never';
import { BoardExplorer, type RevealReason } from './board-explorer';
import { cellsInSight, type HeroSight } from './hero-sight';
import type { TokenEvent } from './token-events';
import type { TokenRegistry } from './token-registry';

export class HeroSightUnknownError extends Error {
  override readonly name = 'HeroSightUnknownError';
  readonly code = 'HERO_SIGHT_UNKNOWN';

  constructor(readonly heroId: string) {
    super(`HERO_SIGHT_UNKNOWN: hero ${heroId} moved before the game knew its sight`);
  }
}

interface Landing {
  readonly at: IHexCoordinates;
  readonly reason: RevealReason;
}

function landingOf(event: TokenEvent): Landing | null {
  switch (event.type) {
    case 'TOKEN_PLACED':
      return { at: event.payload.at, reason: 'arrival' };
    case 'TOKEN_MOVED':
      return { at: event.payload.to, reason: 'step' };
    case 'TOKEN_REMOVED':
    case 'TOKEN_STATE_CHANGED':
      return null;
    default:
      return assertNever(event);
  }
}

export class Exploration {
  private readonly explorers = new WeakMap<HexMapModel, BoardExplorer>();
  private readonly sights = new Map<string, HeroSight>();

  constructor(private readonly tokens: TokenRegistry) {}

  of(board: HexMapModel): BoardExplorer {
    const held = this.explorers.get(board);
    if (held) return held;
    const opened = new BoardExplorer();
    this.explorers.set(board, opened);
    return opened;
  }

  takeOver(board: HexMapModel, from: Exploration): void {
    this.explorers.set(board, from.of(board));
  }

  setSight(heroId: string, sight: HeroSight): void {
    this.sights.set(heroId, sight);
  }

  follow(event: TokenEvent): void {
    const landing = landingOf(event);
    const { tokenId } = event.payload;
    if (!landing || this.tokens.get(tokenId)?.groupType !== EHexobjectGroup.HERO) return;
    const sight = this.sights.get(tokenId);
    if (!sight) throw new HeroSightUnknownError(tokenId);
    const { board } = this.tokens.placeOf(tokenId)!;
    this.of(board).reveal(cellsInSight(board, landing.at, sight), landing.reason);
  }
}
