import { CONTENT } from '@hexoflat/engine/content/content-map';
import { BATTLE_CREATURES, battleTokenKeyOfKind } from '@hexoflat/engine/battle/battle-catalogue';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';

type SpriteField = 'spritePath' | 'remainsSpritePath';

function spriteOfType(key: string, field: SpriteField): string {
  return (
    (CONTENT as Readonly<Record<string, Partial<Record<SpriteField, string>>>>)[key]?.[field] ?? ''
  );
}

export const HERO_SPRITE = spriteOfType(HEXOBJECT_KEYS.HERO, 'spritePath');

export function creatureSprite(kind: string): string {
  return spriteOfType(battleTokenKeyOfKind(kind), 'spritePath');
}

export function remainsSprite(kind: string): string {
  return spriteOfType(battleTokenKeyOfKind(kind), 'remainsSpritePath');
}

export function battleCreatureSprites(): string[] {
  return Object.keys(BATTLE_CREATURES)
    .flatMap((kind) => [creatureSprite(kind), remainsSprite(kind)])
    .filter(Boolean);
}
