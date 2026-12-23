import { describe, expect, it } from 'vitest';
import { emptyProgress } from './progress';
import { canCompare, canReview, getLastFeedback, buildRunPath, getProgressForRun, getShownReview, buildStreamPath, getDetectionCheck, isWaitingInLine } from './review-view';
import type { Feedback, ModelListing, ModelReview, ReviewDoc } from './types';

const listing = (usable: boolean): ModelListing => ({ chosen: 'm', chosen_at: null, models: [{ id: 'm', display: 'A · M', provider: 'a', usable, reason: null }] });
const run = (over: Partial<ModelReview>): ModelReview => ({ violation_id: 'v', review_id: 'r', model_id: 'm', status: 'completed', created_at: null, run_id: null, ...over });
const row = (over: Partial<Feedback>): Feedback => ({ id: 'f', run_id: 'a', suggestion: null, created_at: '2026-11-30T10:00:00Z', ...over });

describe('review button', () => {
  it('is available whenever the chosen model is usable, whatever runs exist', () => {
    expect(canReview(listing(true))).toBe(true);
    expect(canReview(listing(false))).toBe(false);
    expect(canReview(undefined)).toBe(false);
  });
});

describe('run paths', () => {
  it('opens and streams one run by its id', () => {
    expect(buildRunPath('/sites/s/violations/v/review', 'r 1')).toBe('/sites/s/violations/v/reviews/r%201');
    expect(buildStreamPath('/sites/s/violations/v/review', 'r1')).toBe('/sites/s/violations/v/reviews/r1/events?after=-1');
  });
});

describe('verdict of a run', () => {
  it('names the flag check of a completed run, else failed or running', () => {
    const review = { flag_check: { status: 'riding', seen: '' } } as ReviewDoc;
    expect(getDetectionCheck(run({ review }))).toBe('riding');
    expect(getDetectionCheck(run({ status: 'failed' }))).toBe('failed');
    expect(getDetectionCheck(run({ status: 'running' }))).toBe('running');
    expect(getDetectionCheck(run({ review: null }))).toBe('unclear');
  });
});

describe('last feedback of a run', () => {
  const saved = [
    row({ id: '1', run_id: 'a', created_at: '2026-11-30T10:00:00Z' }),
    row({ id: '2', run_id: 'a', created_at: '2026-11-30T11:00:00Z' }),
    row({ id: '3', run_id: 'b', created_at: '2026-11-30T12:00:00Z' }),
  ];
  it('gives each run of the same model its own, newest first', () => {
    expect(getLastFeedback(saved, 'a')?.id).toBe('2');
    expect(getLastFeedback([...saved].reverse(), 'a')?.id).toBe('2');
    expect(getLastFeedback(saved, 'b')?.id).toBe('3');
    expect(getLastFeedback(saved, 'c')).toBeNull();
  });
  it('is none without a run id', () => {
    expect(getLastFeedback(saved, null)).toBeNull();
  });
});

describe('progress belongs to the run it was followed for', () => {
  it('does not show one run\'s answer as another\'s', () => {
    const doc = { summary: 'first' } as ReviewDoc;
    const tagged = { run: 'r1', progress: { ...emptyProgress(), review: doc } };
    expect(getShownReview(null, getProgressForRun(tagged, 'r1'))).toBe(doc);
    expect(getShownReview(null, getProgressForRun(tagged, 'r2'))).toBeNull();
    expect(getShownReview({ summary: 'stored' } as ReviewDoc, getProgressForRun(tagged, 'r1'))?.summary).toBe('stored');
  });
});

describe('compare', () => {
  it('needs two distinct completed runs', () => {
    const done = (id: string, model: string) => run({ review_id: id, model_id: model });
    expect(canCompare([done('a', 'sonnet')])).toBe(false);
    expect(canCompare([done('a', 'sonnet'), run({ review_id: 'b', status: 'running' })])).toBe(false);
    expect(canCompare([done('a', 'sonnet'), run({ review_id: 'b', status: 'failed' })])).toBe(false);
    expect(canCompare([done('a', 'sonnet'), done('a', 'sonnet')])).toBe(false);
    expect(canCompare([done('a', 'sonnet'), done('b', 'haiku')])).toBe(true);
  });
});

describe('waitingInLine', () => {
  it('is true only for a running review that has no events yet', () => {
    expect(isWaitingInLine('running', 0)).toBe(true);
    expect(isWaitingInLine('running', 1)).toBe(false);
    expect(isWaitingInLine('completed', 0)).toBe(false);
    expect(isWaitingInLine('failed', 0)).toBe(false);
  });
});
