import { describe, expect, it } from 'vitest';
import { drawnSize, regionsOf } from './regions';
import type { Source } from './types';

describe('region coordinate space', () => {
  const source = { metadata: { resolution: { width: 1920, height: 1080 } } } as Source;
  it('prefers configuration coordinates, then falls back to source resolution', () => {
    expect(drawnSize({ camera: { width: 640, height: 480 } }, source)).toEqual([640, 480]);
    expect(drawnSize({}, source)).toEqual([1920, 1080]);
    expect(drawnSize({ camera: { width: -1, height: 480 } }, source)).toEqual([1920, 1080]);
    expect(drawnSize(null, null)).toBeNull();
  });
});

describe('regions drawn per layer', () => {
  const zone = (id: string) => ({ id, points: [[0, 0], [1, 0], [1, 1]] });
  it('draws the zones a rule keeps for itself as well as the shared ones', () => {
    const document = {
      regions: { rois: [zone('crossing')] },
      rules: { yield_main_road: { rois: [zone('giveway')], lanes: [zone('main')] } },
    };
    expect(regionsOf(document, 'rois').map(region => region.id)).toEqual(['crossing', 'giveway']);
    expect(regionsOf(document, 'lanes').map(region => region.id)).toEqual(['main']);
    expect(regionsOf(document, 'traffic_lights')).toEqual([]);
    expect(regionsOf(null, 'rois')).toEqual([]);
  });
});
