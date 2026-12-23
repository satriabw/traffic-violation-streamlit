import { emptyProgress, type Progress } from './progress';
import type { Feedback, ModelListing, ModelReview, ReviewDoc } from './types';

export type FollowedProgress = { run: string; progress: Progress } | null;

// Stream progress belongs to the run it was followed for; another run sees none.
export const getProgressForRun = (followed: FollowedProgress, runId: string | null): Progress => followed && followed.run === runId ? followed.progress : emptyProgress();

export const buildRunPath = (reviewPath: string, reviewId: string) => `${reviewPath.replace(/\/review$/, '')}/reviews/${encodeURIComponent(reviewId)}`;

export const buildStreamPath = (reviewPath: string, reviewId: string) => `${buildRunPath(reviewPath, reviewId)}/events?after=-1`;

export const getShownReview = (stored: ReviewDoc | null | undefined, progress: Progress) => stored ?? progress.review;

// Every click starts a new run, so only an unusable model stops it.
export const canReview = (listing: ModelListing | null | undefined) => !!listing?.models.find(model => model.id === listing.chosen)?.usable;

export const getDetectionCheck = (run: ModelReview): string => run.status === 'completed' ? run.review?.flag_check?.status ?? 'unclear' : run.status;

export const getLastFeedback = (feedback: Feedback[], runId: string | null): Feedback | null =>
  runId === null ? null : feedback.filter(item => item.run_id === runId).reduce<Feedback | null>((a, b) => !a || b.created_at >= a.created_at ? b : a, null);

export const canCompare = (selected: ModelReview[]): boolean =>
  new Set(selected.map(run => run.review_id)).size >= 2 && selected.every(run => run.status === 'completed');

// Reviews run one at a time, so a new one can sit running with no events until earlier ones finish.
export const isWaitingInLine = (status: string | undefined, eventCount: number): boolean => status === 'running' && eventCount === 0;
