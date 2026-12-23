import type { Source } from './types';

export const LAYERS = ['lanes', 'rois', 'traffic_lights'] as const;
export type Layer = typeof LAYERS[number];
type Region = { id?: string; points?: number[][] };
export type SceneDocument = {
  camera?: { width?: number; height?: number };
  regions?: Partial<Record<Layer, Region[]>>;
  rules?: Record<string, Partial<Record<Layer, Region[]>>>;
};

// A rule's own zones live under rules.<rule>, apart from the shared regions.
export function listRegions(document: SceneDocument | null | undefined, layer: Layer): Region[] {
  return [document?.regions, ...Object.values(document?.rules ?? {})].flatMap(block => block?.[layer] ?? []);
}

export function getDrawnSize(document: SceneDocument | null | undefined, source: Source | null | undefined): [number, number] | null {
  const camera = document?.camera;
  const resolution = source?.metadata?.resolution;
  for (const size of [camera, resolution]) {
    if (size?.width && size.height && Number.isFinite(size.width) && Number.isFinite(size.height) && size.width > 0 && size.height > 0) return [size.width, size.height];
  }
  return null;
}
