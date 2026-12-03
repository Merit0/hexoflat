import { Injectable, NotFoundException } from '@nestjs/common';
import { CONTENT, CONTENT_VERSION, getMeta, getPrototype } from '@hexoflat/engine';
import { isContentKey } from '@hexoflat/engine/content/content-keys';

@Injectable()
export class ContentService {
  listKeys() {
    return { version: CONTENT_VERSION, keys: Object.keys(CONTENT) };
  }

  getByKey(key: string) {
    if (!isContentKey(key)) {
      throw new NotFoundException(`Unknown Hexobject key: [ ${key} ]`);
    }
    return { prototype: getPrototype(key), meta: getMeta(key) };
  }
}
