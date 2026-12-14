import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { ContentService } from './content.service';

describe('ContentService', () => {
  it('lists known Hexobject keys with the content version', () => {
    const service = new ContentService();
    const result = service.listKeys();
    expect(result.keys).toContain('tree');
    expect(result.version).toBeDefined();
  });

  it('REQ-TOK-03 lists every content key, including keys that code never names', () => {
    const keys = new ContentService().listKeys().keys;
    expect(keys).toHaveLength(46);
    expect(keys).toEqual(
      expect.arrayContaining([
        'skeleton-warrior',
        'skeleton-king',
        'skeleton-archer',
        'saw',
        'emitter',
        'inferno',
        'archer-watch',
        'healing-spring',
        'training-grounds',
      ]),
    );
    expect(() => new ContentService().getByKey('training-grounds')).not.toThrow();
  });

  it('returns prototype and meta for a known key', () => {
    const service = new ContentService();
    const result = service.getByKey('tree');
    expect(result.prototype).toBeDefined();
    expect(result.meta).toBeDefined();
  });

  it('throws NotFoundException for an unknown key', () => {
    const service = new ContentService();
    expect(() => service.getByKey('not-a-real-key')).toThrow(NotFoundException);
  });

  it('REQ-TOK-03 a client reads each listed key by key, so the list order carries no meaning', () => {
    const service = new ContentService();
    const keys = service.listKeys().keys;
    const byKey = new Map(keys.map((key) => [key, service.getByKey(key)]));
    for (const key of [...keys].reverse()) {
      expect(byKey.get(key)?.prototype.hexobjectKey).toBe(key);
      expect(byKey.get(key)?.meta.key).toBe(key);
    }
  });

  it('REQ-TOK-03 no web or e2e source reads the /content list by position', () => {
    const roots = ['../../../web/src', '../../../playwright/src', '../../../playwright/e2e'].map(
      (path) => fileURLToPath(new URL(path, import.meta.url)),
    );
    const sources = (dir: string): string[] =>
      readdirSync(dir).flatMap((entry) => {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sources(path);
        return /\.(ts|vue)$/.test(entry) ? [path] : [];
      });
    const endpoint = /['"`]\/content(\/|['"`?])/;
    const readers = roots
      .flatMap(sources)
      .filter((path) => endpoint.test(readFileSync(path, 'utf8')));
    expect(readers).toEqual([]);
  });
});
