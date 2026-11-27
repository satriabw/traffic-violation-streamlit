import { useQuery } from '@tanstack/react-query';
import { get, request } from '@/lib/api';
import type { ModelListing, StreamEvent } from '@/lib/types';

export const modelsKey = ['models'];

export function useModels() {
  return useQuery({ queryKey: modelsKey, queryFn: () => get<ModelListing>('/models'), staleTime: 30_000 });
}

export const chooseModel = (id: string) => request<ModelListing>('PUT', '/models/chosen', { model_id: id });

export const modelParam = (id: string) => `model=${encodeURIComponent(id)}`;

// The display name of a model id; a model no longer in the list shows as its bare id.
export function displayOf(id: string | null | undefined, listing?: ModelListing | null): string {
  if (!id) return '';
  return listing?.models.find(model => model.id === id)?.display ?? id;
}

export const shortName = (display: string) => display.split(' · ').at(-1) ?? display;

// The model an answer came from, as its manifest names it.
export function answeredBy(events: StreamEvent[], listing?: ModelListing | null): string {
  const data = events.find(event => event.type === 'manifest')?.data;
  return data?.display || displayOf(data?.model_id ?? data?.model, listing);
}
