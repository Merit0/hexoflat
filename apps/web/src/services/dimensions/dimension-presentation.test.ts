import { describe, expect, it } from 'vitest';
import { createApp, nextTick } from 'vue';
import { EDimension } from '@hexoflat/engine/dimensions/dimensions';
import { ETokenType } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { resolveItemTooltip } from '@hexoflat/engine/utils/inventory/item-tooltip';
import { baseTestToken, uniqueTestToken } from '@/test-support/token-fixtures';
import { withToken } from '@/composables/use-item-tooltip';
import { itemDimensionOf } from '@hexoflat/engine/inventory/item-dimension';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { getObjectLightName } from '@/render/light';
import { i18n } from '@/i18n';
import DimensionLabel from '@/components/gui/dimension-label.vue';

describe('dimension presentation uses the concrete token', () => {
  it.each([
    [ETokenType.GLOOM, EDimension.UNDERWORLD],
    [ETokenType.SPARK, EDimension.HEAVEN],
  ])('retains %s ownership through field and tooltip presentation', (tokenType, dimension) => {
    const token = baseTestToken('sword', tokenType);
    const object = HexObjectFactory.create('field-token', 'sword', { token });
    expect(object.token).toEqual(token);
    expect(itemDimensionOf({ key: object.hexobjectKey, token: object.token })).toBe(dimension);
    expect(getObjectLightName(object)).toBe(tokenType);
    expect(withToken(resolveItemTooltip('sword'), token).dimension).toBe(dimension);
  });

  it('displays the ALIEN unique as Nowhere while coins keep Earth ownership without a light', () => {
    const alien = uniqueTestToken('last-verdict');
    const view = withToken(resolveItemTooltip('sword'), alien);
    expect(view).toMatchObject({ dimension: EDimension.NOWHERE, lightName: 'alien' });
    const coin = HexObjectFactory.create('field-token', 'coins', { quantity: 7 });
    expect(itemDimensionOf({ key: coin.hexobjectKey, token: coin.token })).toBe(EDimension.EARTH);
    expect(getObjectLightName(coin)).toBeNull();
  });

  it.each([
    ['en', ['Heaven', 'Earth', 'Underworld', 'Nowhere']],
    ['uk', ['Небо', 'Земля', 'Підземний світ', 'Ніде']],
  ] as const)('renders every dimension in %s', async (locale, labels) => {
    const previous = i18n.global.locale.value;
    i18n.global.locale.value = locale;
    try {
      for (const [index, dimension] of Object.values(EDimension).entries()) {
        const host = document.createElement('div');
        const app = createApp(DimensionLabel, { dimension }).use(i18n);
        try {
          app.mount(host);
          await nextTick();
          expect(host.textContent).toContain(labels[index]);
        } finally {
          app.unmount();
        }
      }
    } finally {
      i18n.global.locale.value = previous;
    }
  });
});
