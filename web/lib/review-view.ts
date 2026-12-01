import { emptyProgress, type Progress } from './progress';
import type { Feedback, ModelListing, ModelReview, ReviewDoc } from './types';

export type TaggedProgress = { run: string; progress: Progress } | null;

// Stream progress belongs to the run it was followed for; another run sees none.
export const scopedProgress = (tagged: TaggedProgress, runId: string | null): Progress => tagged && tagged.run === runId ? tagged.progress : emptyProgress();

export const runPath = (reviewPath: string, reviewId: string) => `${reviewPath.replace(/\/review$/, '')}/reviews/${encodeURIComponent(reviewId)}`;

export const streamPath = (reviewPath: string, reviewId: string) => `${runPath(reviewPath, reviewId)}/events?after=-1`;

export const shownReview = (stored: ReviewDoc | null | undefined, progress: Progress) => stored ?? progress.review;

// Every click starts a new run, so only an unusable model stops it.
export const canReview = (listing: ModelListing | null | undefined) => !!listing?.models.find(model => model.id === listing.chosen)?.usable;

export const verdictOf = (run: ModelReview): string => run.status === 'completed' ? run.review?.flag_check?.status ?? 'unclear' : run.status;

export const lastFeedback = (feedback: Feedback[], runId: string | null): Feedback | null =>
  runId === null ? null : feedback.filter(item => item.run_id === runId).reduce<Feedback | null>((a, b) => !a || b.created_at >= a.created_at ? b : a, null);

export const canCompare = (selected: ModelReview[]): boolean =>
  new Set(selected.map(run => run.review_id)).size >= 2 && selected.every(run => run.status === 'completed');

// Reviews run one at a time, so a new one can sit running with no events until earlier ones finish.
export const waitingInLine = (status: string | undefined, eventCount: number): boolean => status === 'running' && eventCount === 0;
