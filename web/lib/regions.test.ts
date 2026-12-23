import { describe, expect, it } from 'vitest';
import { getDrawnSize, listRegions } from './regions';
import type { Source } from './types';

describe('region coordinate space', () => {
  const source = { metadata: { resolution: { width: 1920, height: 1080 } } } as Source;
  it('prefers configuration coordinates, then falls back to source resolution', () => {
    expect(getDrawnSize({ camera: { width: 640, height: 480 } }, source)).toEqual([640, 480]);
    expect(getDrawnSize({}, source)).toEqual([1920, 1080]);
    expect(getDrawnSize({ camera: { width: -1, height: 480 } }, source)).toEqual([1920, 1080]);
    expect(getDrawnSize(null, null)).toBeNull();
  });
});

describe('regions drawn per layer', () => {
  const zone = (id: string) => ({ id, points: [[0, 0], [1, 0], [1, 1]] });
  it('draws the zones a rule keeps for itself as well as the shared ones', () => {
    const document = {
      regions: { rois: [zone('crossing')] },
      rules: { yield_main_road: { rois: [zone('giveway')], lanes: [zone('main')] } },
    };
    expect(listRegions(document, 'rois').map(region => region.id)).toEqual(['crossing', 'giveway']);
    expect(listRegions(document, 'lanes').map(region => region.id)).toEqual(['main']);
    expect(listRegions(document, 'traffic_lights')).toEqual([]);
    expect(listRegions(null, 'rois')).toEqual([]);
  });
});
