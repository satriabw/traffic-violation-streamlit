import { useQuery } from '@tanstack/react-query';
import { get, request } from '@/lib/api';
import type { ModelListing, StreamEvent } from '@/lib/types';

export const modelsKey = ['models'];

export function useModels() {
  return useQuery({ queryKey: modelsKey, queryFn: () => get<ModelListing>('/models'), staleTime: 30_000 });
}

export const chooseModel = (id: string) => request<ModelListing>('PUT', '/models/chosen', { model_id: id });

export const toModelParameter = (id: string) => `model=${encodeURIComponent(id)}`;

// The display name of a model id; a model no longer in the list shows as its bare id.
export function getDisplayName(id: string | null | undefined, listing?: ModelListing | null): string {
  if (!id) return '';
  return listing?.models.find(model => model.id === id)?.display ?? id;
}

export const shortenDisplayName = (display: string) => display.split(' · ').at(-1) ?? display;

// The model an answer came from: the stored review's id first, else the manifest's.
export function getAnsweringModel(events: StreamEvent[], listing?: ModelListing | null, modelId?: string | null): string {
  const data = events.find(event => event.type === 'manifest')?.data;
  const id = modelId || data?.model_id || data?.model;
  if (id && listing?.models.some(model => model.id === id)) return getDisplayName(id, listing);
  return (modelId ? '' : data?.display) || getDisplayName(id, listing);
}
