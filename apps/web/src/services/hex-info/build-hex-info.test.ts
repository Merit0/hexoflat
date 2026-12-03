import { describe, expect, it } from 'vitest';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import { getPrototype } from '@hexoflat/engine';
import {
  EHexobjectGroup,
  type THexobject,
} from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { buildHexInfo, heartsFor } from './build-hex-info';

const t = (key: string) => key;
const te = () => false;

function placed(key: THexobjectKey): THexobject {
  return { ...getPrototype(key), id: `test-${key}` };
}

describe('heartsFor', () => {
  it('draws one heart per hp for small creatures', () => {
    expect(heartsFor(3, 5).fills).toEqual([1, 1, 1, 0, 0]);
  });

  it('caps the icons at ten and scales the fill', () => {
    const hearts = heartsFor(30, 100);
    expect(hearts.fills).toHaveLength(10);
    expect(hearts.fills.filter((fill) => fill === 1)).toHaveLength(3);
  });

  it('never shows a living creature with an empty heart row', () => {
    expect(heartsFor(1, 100).fills[0]).toBe(0.5);
    expect(heartsFor(0, 100).fills.every((fill) => fill === 0)).toBe(true);
  });

  it('rounds partial hearts to halves', () => {
    expect(heartsFor(2, 15).fills.slice(0, 2)).toEqual([1, 0.5]);
  });
});

describe('buildHexInfo icon', () => {
  it('uses the skull for creatures', () => {
    const view = buildHexInfo(placed('skeleton-pack'), 'Creature', t, te);
    expect(view.icon).toBe('skull');
    expect(view.tokenType).toBeNull();
  });

  it('uses the item own icon for a sword', () => {
    expect(buildHexInfo(placed('sword'), 'Equipment', t, te).icon).toBe('sword');
  });

  it('uses the tower for constructions', () => {
    expect(buildHexInfo(placed('fireplace'), 'Structure', t, te).icon).toBe('tower');
  });

  it('uses a resource icon for trees and mountains', () => {
    expect(buildHexInfo(placed('tree'), 'Resource', t, te).icon).toBe('wood');
    expect(buildHexInfo(placed('mountain'), 'Resource', t, te).icon).toBe('rock');
  });
});

describe('LG5d characterization: gear headline and tokenType without a token', () => {
  it('shows the sword damage as one heart', () => {
    expect(buildHexInfo(placed('sword'), 'Equipment', t, te).headline).toEqual({
      value: '1',
      label: 'hexInfo.stats.damage',
    });
  });

  it('shows the tool multiplier for the axe and the pickaxe, nothing for the shield', () => {
    expect(buildHexInfo(placed('axe'), 'Tool', t, te).headline?.value).toBe('×1');
    expect(buildHexInfo(placed('pickaxe'), 'Tool', t, te).headline?.value).toBe('×1');
    expect(buildHexInfo(placed('shield'), 'Equipment', t, te).headline).toBeNull();
  });

  it.each(['sword', 'shield', 'axe', 'pickaxe'] as const)('%s reads as an idol item', (key) => {
    const view = buildHexInfo(placed(key), 'Gear', t, te);
    expect(view.tokenType?.tone).toBe('idol');
    expect(view.tokenType?.label).toBe('content.tokens.tokenType.idol');
  });
});

describe('buildHexInfo broken seal', () => {
  it('never marks the stash chest as broken, even in a save that kept integrity 0', () => {
    const chest = placed('stash-chest');
    if (chest.groupType !== EHexobjectGroup.CONSTRUCTION)
      throw new Error('stash chest is a construction');
    chest.construction = { ...chest.construction, integrity: 0 };
    expect(buildHexInfo(chest, 'Structure', t, te).broken).toBe(false);
  });

  it('shows Training Grounds without a Locked mark, never broken', () => {
    const view = buildHexInfo(placed(contentKey('training-grounds')), 'Structure', t, te);
    expect(view.locked).toBe(false);
    expect(view.tags.map((tag) => tag.id)).not.toContain('locked');
    expect(view.broken).toBe(false);
    expect(view.icon).toBe('tower');
  });

  it('shows the trader stall as neither locked nor broken', () => {
    const view = buildHexInfo(placed('trader-stall'), 'Structure', t, te);
    expect(view.locked).toBe(false);
    expect(view.broken).toBe(false);
  });

  it('still marks another interactive construction with no integrity as broken', () => {
    const chest = placed('chest');
    if (chest.groupType !== EHexobjectGroup.CONSTRUCTION)
      throw new Error('chest is a construction');
    chest.construction = { ...chest.construction, integrity: 0 };
    expect(buildHexInfo(chest, 'Structure', t, te).broken).toBe(true);
  });
});

describe('chest hover card (loot)', () => {
  const view = (key: THexobjectKey) => buildHexInfo(placed(key), 'Construction', t, te);
  const wordsOf = (card: ReturnType<typeof view>) =>
    [card.title, card.subtitle, card.description, card.note, ...card.tags.map((tag) => tag.label)]
      .concat(card.stats.map((stat) => `${stat.label} ${stat.value}`))
      .join(' ');

  it('a full chest explains the scatter rule in one sentence and is not stamped empty', () => {
    const card = view('chest');
    expect(card.note).toBe('hexInfo.hints.chestLoot');
    expect(card.empty).toBe(false);
  });

  it('an opened chest carries the empty stamp and no rule sentence', () => {
    const card = view('chest-open');
    expect(card.empty).toBe(true);
    expect(card.note).toBeNull();
  });

  it('neither card shows table contents or counts: no digits in what the card says', () => {
    expect(wordsOf(view('chest'))).not.toMatch(/\d/);
    expect(wordsOf(view('chest-open'))).not.toMatch(/\d/);
  });

  it('a stack on the ground shows its quantity', () => {
    const stack = { ...placed('coins'), quantity: 7 } as THexobject;
    const card = buildHexInfo(stack, 'Loot', t, te);
    expect(card.stats.find((stat) => stat.id === 'amount')?.value).toBe('7');
  });
});
