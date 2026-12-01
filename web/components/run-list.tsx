'use client';

import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';
import { ts } from '@/lib/format';
import { displayOf, shortName, useModels } from '@/lib/models';
import { lastFeedback, verdictOf } from '@/lib/review-view';
import type { Feedback, ModelReview } from '@/lib/types';

export function RunList({ siteId, violationId, runs, openId, onOpen }: {
  siteId: string; violationId: string; runs: ModelReview[]; openId: string | null; onOpen: (reviewId: string) => void;
}) {
  const models = useModels();
  const feedback = useQuery({
    queryKey: ['feedback', siteId, violationId],
    queryFn: () => get<Feedback[]>(`/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}/feedback`),
  });
  if (!runs.length) return null;
  return <section aria-label="Review runs" className="space-y-2">
    <h3 className="text-sm font-medium">Review runs</h3>
    <ul className="divide-y rounded-lg border text-sm">{runs.map(run => <li key={run.review_id}>
      <button type="button" aria-current={run.review_id === openId} className={`flex w-full flex-wrap items-center gap-x-2 px-3 py-2 text-left hover:bg-muted/50 ${run.review_id === openId ? 'bg-muted/50 font-medium' : ''}`} onClick={() => onOpen(run.review_id)}>
        <span>{ts(run.created_at)}</span>
        <span>{shortName(displayOf(run.model_id, models.data))}</span>
        <span className="text-muted-foreground">{verdictOf(run).replace('_', ' ')}</span>
        {lastFeedback(feedback.data ?? [], run.run_id) && <span className="text-muted-foreground">rated</span>}
      </button>
    </li>)}</ul>
  </section>;
}
