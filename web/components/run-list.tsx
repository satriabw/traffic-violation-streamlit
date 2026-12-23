'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { getDisplayName, shortenDisplayName, useModels } from '@/lib/models';
import { canCompare, getLastFeedback, getDetectionCheck } from '@/lib/review-view';
import type { Feedback, ModelReview } from '@/lib/types';
import { CompareRuns, RatingLine, useConsistency } from '@/components/compare-runs';
import { Button } from '@/components/ui/button';

export function RunList({ siteId, violationId, runs, openId, onOpen }: {
  siteId: string; violationId: string; runs: ModelReview[]; openId: string | null; onOpen: (reviewId: string) => void;
}) {
  const models = useModels();
  const feedback = useQuery({
    queryKey: ['feedback', siteId, violationId],
    queryFn: () => get<Feedback[]>(`/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}/feedback`),
  });
  const ratings = useConsistency(siteId, violationId);
  const [ticked, setTicked] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  if (!runs.length) return null;
  const selected = runs.filter(run => ticked.includes(run.review_id));
  const toggle = (id: string) => setTicked(list => list.includes(id) ? list.filter(item => item !== id) : [...list, id]);
  return <section aria-label="Review runs" className="space-y-2">
    <h3 className="text-sm font-medium">Review runs</h3>
    <ul className="divide-y rounded-lg border text-sm">{runs.map(run => <li key={run.review_id} className="flex items-start">
      {run.status === 'completed' ? <input type="checkbox" aria-label={`Select the run of ${formatDateTime(run.created_at)} to compare`} className="ml-3 mt-3 size-4" checked={ticked.includes(run.review_id)} onChange={() => toggle(run.review_id)} /> : <span className="ml-3 w-4" />}
      <div className="min-w-0 flex-1">
      <button type="button" aria-current={run.review_id === openId} className={`flex w-full flex-wrap items-center gap-x-2 px-3 py-2 text-left hover:bg-muted/50 ${run.review_id === openId ? 'bg-muted/50 font-medium' : ''}`} onClick={() => onOpen(run.review_id)}>
        <span>{formatDateTime(run.created_at)}</span>
        <span>{shortenDisplayName(getDisplayName(run.model_id, models.data))}</span>
        <span className="text-muted-foreground">{getDetectionCheck(run).replace('_', ' ')}</span>
        {getLastFeedback(feedback.data ?? [], run.run_id) && <span className="text-muted-foreground">rated</span>}
      </button>
      {(ratings.data ?? []).filter(item => item.review_ids.includes(run.review_id)).map(item => <div key={item.id} className="px-3 pb-2"><RatingLine rating={item} /></div>)}
      </div>
    </li>)}</ul>
    <Button type="button" size="sm" variant="outline" disabled={!canCompare(selected)} onClick={() => setComparing(true)}>Compare</Button>
    {comparing && canCompare(selected) && <CompareRuns siteId={siteId} violationId={violationId} runs={selected} onClose={() => setComparing(false)} />}
  </section>;
}
