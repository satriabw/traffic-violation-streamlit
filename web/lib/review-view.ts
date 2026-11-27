import { emptyProgress, type Progress } from './progress';
import { modelParam } from './models';
import type { ModelReview, ReviewDoc, ReviewState } from './types';

export type TaggedProgress = { model: string; progress: Progress } | null;

// Stream progress belongs to the model it was followed for; another model sees none.
export const scopedProgress = (tagged: TaggedProgress, chosen: string | null): Progress => tagged && tagged.model === chosen ? tagged.progress : emptyProgress();

export const streamPath = (reviewPath: string, chosen: string) => `${reviewPath}/events?after=-1&${modelParam(chosen)}`;

// Running is the chosen model's own state; another model's run never counts.
export function chosenRunning(review: ReviewState | null | undefined, reviews: ModelReview[] | undefined, chosen: string | null, viewing: string | null): boolean {
  if (!chosen) return false;
  return (!viewing && review?.status === 'running') || !!reviews?.some(item => item.model_id === chosen && item.status === 'running');
}

export const shownReview = (stored: ReviewDoc | null | undefined, progress: Progress, viewing: string | null) => stored ?? (viewing ? null : progress.review);

export const canReview = (s: { following: boolean; viewing: string | null; loaded: boolean; running: boolean; completed: boolean }) =>
  !s.following && !s.viewing && s.loaded && !s.running && !s.completed;
