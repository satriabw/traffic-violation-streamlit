import { streamEvents } from './api';
import { emptyProgress, addEvent, type Progress } from './progress';

export const LOST_REVIEW_STREAM = "Lost the review's stream. The review goes on without this page; reload to follow it again.";

// Keep every event, but coalesce visual updates. The final state is always flushed.
export async function followReview(path: string, signal: AbortSignal, render: (progress: Progress) => void): Promise<Progress> {
  let current = emptyProgress();
  let paintTimer: ReturnType<typeof setTimeout> | undefined;
  let lastPaintedAt = -Infinity;
  const paint = () => {
    if (paintTimer) clearTimeout(paintTimer);
    paintTimer = undefined;
    if (!signal.aborted) render(current);
    lastPaintedAt = Date.now();
  };
  try {
    await streamEvents(path, event => {
      current = addEvent(current, event);
      if (Date.now() - lastPaintedAt >= 250) paint();
      else if (!paintTimer) paintTimer = setTimeout(paint, 250 - (Date.now() - lastPaintedAt));
    }, signal);
    if (!current.events.some(event => event.type === 'done' || event.type === 'error')) current = { ...current, broken: LOST_REVIEW_STREAM };
  } catch {
    if (!signal.aborted) current = { ...current, broken: LOST_REVIEW_STREAM };
  } finally {
    if (paintTimer) clearTimeout(paintTimer);
    if (!signal.aborted) paint();
  }
  return current;
}
