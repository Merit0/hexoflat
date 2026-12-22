import type { HexTileModel } from '../map/models/hex-tile-model';
import { EHexActionType } from '../enums/hex-action-type';
import { getToolCapabilities, ResolvedActionType } from '../game-resolvers/interactions-resolver';
import { getMeta } from '../content';
import type { IActionContext } from '../abstraction/abstract-action';
import { HEXOBJECT_KEYS } from './hexobjects-registry';
import { THeroToolKey } from '../content/equipment.content';
import { objectActionDestination } from '../map/object-transition';
import { tokenOn } from '../world/token-commands';

export type StartResult = { ok: true; endsAt: number } | { ok: false; message: string };

export type ActionStarter = (
  tile: HexTileModel,
  tool: THeroToolKey,
  now: number,
  ctx: IActionContext,
) => StartResult;

export const ACTION_TYPE_MAP: Record<ResolvedActionType, EHexActionType> = {
  CUT: EHexActionType.CUT,
  MINE: EHexActionType.MINE,
  TAKE: EHexActionType.TAKE,
  USE: EHexActionType.USE,
  OPEN: EHexActionType.OPEN,
  ENTER: EHexActionType.ENTER,
  ATTACK: EHexActionType.ATTACK,
  SCOUT: EHexActionType.SCOUT,
};

const SQUAD_ONLY: ActionStarter = () => ({
  ok: false,
  message: 'Only a squad can be attacked or scouted!',
});

export const ACTION_STARTERS: Partial<Record<EHexActionType, ActionStarter>> = {
  [EHexActionType.OPEN]: () => ({
    ok: false,
    message: 'The chest is broken and cannot be opened.',
  }),

  [EHexActionType.ENTER]: (tile, tool, now, ctx) => {
    const heroToolStore = ctx.heroToolStore;
    const heroStore = ctx.hero;
    const gameEventsStore = ctx.events;
    const worldStore = ctx.worldMap;

    if (worldStore.combatActive)
      return { ok: false, message: 'Cannot leave the map during combat!' };

    const key = tokenOn(ctx.map, tile)?.hexobjectKey;
    if (!key) return { ok: false, message: 'No object to enter!' };

    const meta = getMeta(key);
    const cfg = meta?.actions?.[EHexActionType.ENTER];

    const requiredToolKey = cfg?.requiredTool ?? HEXOBJECT_KEYS.HAND;
    if (requiredToolKey && tool !== requiredToolKey) {
      return { ok: false, message: `Need a tool: ${requiredToolKey}` };
    }

    const target = objectActionDestination(tokenOn(ctx.map, tile), EHexActionType.ENTER);
    if (!target) return { ok: false, message: 'No training today!' };

    heroToolStore.clearResolvedActions();
    heroToolStore.stopTool();

    const cap = getToolCapabilities(tool);
    if (!cap.canEnter) return { ok: false, message: "This tool can't enter!" };

    const heroName = heroStore.hero?.name ?? 'Hero';
    const destination = meta?.subtitle ?? key;

    if (target.type === 'WORLD') {
      gameEventsStore.push(heroName, `navigated to ${destination}!`, 'NAVIGATION');
    }

    return { ok: true, endsAt: now + 100 };
  },

  [EHexActionType.ATTACK]: SQUAD_ONLY,
  [EHexActionType.SCOUT]: SQUAD_ONLY,
};
