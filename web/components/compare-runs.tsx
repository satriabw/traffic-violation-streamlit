'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { getDisplayName, shortenDisplayName, useModels } from '@/lib/models';
import type { Consistency, ModelReview } from '@/lib/types';
import { ErrorAlert } from '@/components/notice';
import { FinishedReview } from '@/components/review-panel';
import { Button } from '@/components/ui/button';

const SCORES = [1, 2, 3, 4, 5];

export const buildConsistencyPath = (siteId: string, violationId: string) =>
  `/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}/consistency`;

export function useConsistency(siteId: string, violationId: string) {
  return useQuery({
    queryKey: ['consistency', siteId, violationId],
    queryFn: () => get<Consistency[]>(buildConsistencyPath(siteId, violationId)),
  });
}

export function RatingLine({ rating }: { rating: Consistency }) {
  return <p className="text-sm text-muted-foreground">Rated {rating.rating} out of 5 for sameness, with {rating.review_ids.length} runs · {formatDateTime(rating.created_at)}{rating.note && ` · “${rating.note}”`}</p>;
}

export function CompareRuns({ siteId, violationId, runs, onClose }: {
  siteId: string; violationId: string; runs: ModelReview[]; onClose: () => void;
}) {
  const client = useQueryClient();
  const models = useModels();
  const earlier = useConsistency(siteId, violationId);
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const ordered = [...runs].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  const save = useMutation({
    mutationFn: () => post<Consistency>(buildConsistencyPath(siteId, violationId), { review_ids: ordered.map(run => run.review_id), rating, note: note.trim() || null }),
    onSuccess: () => {
      setRating(null); setNote('');
      void client.invalidateQueries({ queryKey: ['consistency', siteId, violationId] });
    },
  });
  return <section aria-label="Compared runs" className="space-y-5 rounded-lg border p-4">
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-sm font-medium">Comparing {ordered.length} runs, oldest first</h3>
      <Button type="button" size="sm" variant="outline" onClick={onClose}>Close</Button>
    </div>
    {ordered.map(run => <div key={run.review_id} className="space-y-3 border-t pt-4">
      <h4 className="text-sm font-medium">{formatDateTime(run.created_at)} · {shortenDisplayName(getDisplayName(run.model_id, models.data))}</h4>
      {run.review && <FinishedReview review={run.review} />}
      {(earlier.data ?? []).filter(item => item.review_ids.includes(run.review_id)).map(item => <RatingLine key={item.id} rating={item} />)}
    </div>)}
    <form className="space-y-3 border-t pt-4" onSubmit={event => { event.preventDefault(); if (rating) save.mutate(); }}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Do these runs say the same thing?</legend>
        <div className="grid max-w-sm grid-cols-5 gap-2">{SCORES.map(score => <Button key={score} type="button" size="sm" variant={rating === score ? 'default' : 'outline'}
          className="h-10 tabular-nums" aria-label={`${score} out of 5`} aria-pressed={rating === score} onClick={() => setRating(score)}>{score}</Button>)}</div>
        <p className="text-xs text-muted-foreground">(1 = not at all, 5 = exactly the same)</p>
      </fieldset>
      <textarea aria-label="Note" placeholder="Note (optional)" rows={2} value={note} onChange={event => setNote(event.target.value)}
        className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm" />
      {save.isError && <ErrorAlert error={save.error} />}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!rating || save.isPending}>{save.isPending ? 'Saving…' : 'Save rating'}</Button>
        {save.isSuccess && <span role="status" className="text-sm text-muted-foreground">Rating saved</span>}
      </div>
    </form>
  </section>;
}
