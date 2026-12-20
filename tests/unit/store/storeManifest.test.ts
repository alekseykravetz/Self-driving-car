import { describe, expect, it } from 'vitest';
import {
  isDescribed,
  parseStoreManifest,
} from '../../../ts/store/storeManifest.js';

describe('parseStoreManifest', () => {
  it('reads a described world', () => {
    const manifest = parseStoreManifest({
      worlds: [
        {
          file: 'circle.world',
          bytes: 15701,
          roads: 23,
          hasStart: true,
          hasTarget: false,
        },
      ],
      cars: ['a.car'],
    });
    expect(manifest).toEqual({
      worlds: [
        {
          file: 'circle.world',
          bytes: 15701,
          roads: 23,
          hasStart: true,
          hasTarget: false,
        },
      ],
      cars: ['a.car'],
    });
    expect(isDescribed(manifest.worlds[0])).toBe(true);
  });

  it('still reads the first format: a bare file name, nothing known', () => {
    const manifest = parseStoreManifest({ worlds: ['old.world'], cars: [] });
    expect(manifest.worlds).toEqual([
      {
        file: 'old.world',
        bytes: null,
        roads: null,
        hasStart: null,
        hasTarget: null,
      },
    ]);
    expect(isDescribed(manifest.worlds[0])).toBe(false);
  });

  it('a world with a missing or mistyped flag is not described', () => {
    const [noTarget, wrongType, noSizes] = parseStoreManifest({
      worlds: [
        { file: 'a.world', hasStart: true },
        { file: 'b.world', hasStart: 'yes', hasTarget: 1 },
        { file: 'c.world', hasStart: false, hasTarget: true },
      ],
    }).worlds;
    expect(isDescribed(noTarget)).toBe(false);
    expect(wrongType).toMatchObject({ hasStart: null, hasTarget: null });
    expect(isDescribed(wrongType)).toBe(false);
    // The two flags are what a list row needs; sizes are optional.
    expect(noSizes).toMatchObject({ bytes: null, roads: null });
    expect(isDescribed(noSizes)).toBe(true);
  });

  it('refuses numbers that are not counts', () => {
    const [world] = parseStoreManifest({
      worlds: [
        {
          file: 'a.world',
          bytes: '12',
          roads: -1,
          hasStart: true,
          hasTarget: true,
        },
      ],
    }).worlds;
    expect(world.bytes).toBeNull();
    expect(world.roads).toBeNull();
    expect(
      parseStoreManifest({
        worlds: [{ file: 'a.world', bytes: NaN, roads: Infinity }],
      }).worlds[0],
    ).toMatchObject({ bytes: null, roads: null });
  });

  it('drops entries it cannot use and keeps the order of the rest', () => {
    const manifest = parseStoreManifest({
      worlds: [
        'first.world',
        '',
        null,
        7,
        { bytes: 3 },
        { file: '' },
        { file: 'last.world' },
      ],
      cars: ['a.car', 3, '', null, 'b.car'],
    });
    expect(manifest.worlds.map((w) => w.file)).toEqual([
      'first.world',
      'last.world',
    ]);
    expect(manifest.cars).toEqual(['a.car', 'b.car']);
  });

  it('reads anything else as an empty store', () => {
    for (const raw of [
      null,
      undefined,
      'x',
      4,
      [],
      { worlds: 'a', cars: {} },
    ]) {
      expect(parseStoreManifest(raw)).toEqual({ worlds: [], cars: [] });
    }
  });
});
