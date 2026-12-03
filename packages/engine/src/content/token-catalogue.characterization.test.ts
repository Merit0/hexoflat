import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { transitionContractOf } from '../map/transition-contract-of';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { getMeta, getPrototype, getTags } from './content-accessors';
import { CONTENT } from './content-map';

function resolvedToken(key: THexobjectKey) {
  const object = HexObjectFactory.create(key, { columnIndex: 0, rowIndex: 0 });
  return {
    prototype: getPrototype(key),
    meta: getMeta(key),
    tags: getTags(key),
    object,
    transition: transitionContractOf(object),
  };
}

describe('REQ-TOK-03 the resolved catalogue of every existing token type', () => {
  const keys = (Object.keys(CONTENT) as THexobjectKey[]).sort();

  it('REQ-TOK-03 lists the same token keys', () => {
    expect(keys).toMatchSnapshot();
  });

  it.each(keys)('REQ-TOK-03 %s resolves to the same prototype, meta, tags and object', (key) => {
    expect(resolvedToken(key)).toMatchSnapshot();
  });
});
