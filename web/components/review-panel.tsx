'use client';

import { Loading } from '@/components/loading';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, getOrNull, post, readEvents } from '@/lib/api';
import { answeredBy, displayOf, modelParam, useModels } from '@/lib/models';
import { canReview as mayReview, chosenRunning, scopedProgress, shownReview, streamPath, type TaggedProgress } from '@/lib/review-view';
import { followReview } from '@/lib/review-stream';
import type { ModelReview, Recommendation, ReviewDoc, ReviewState } from '@/lib/types';
import { Markdown } from '@/components/markdown';
import { ErrorAlert } from '@/components/notice';
import { TraceView } from '@/components/trace-view';
import { ProgressSteps } from '@/components/progress-steps';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { FeedbackForm, runIdOf } from '@/components/feedback-form';

export function ReviewPanel({ siteId, violationId, updatedAt, stepsContainer }: {
  stepsContainer?: HTMLElement | null;
  siteId: string; violationId: string; status?: string; updatedAt: string;
}) {
  const client = useQueryClient();
  const path = `/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}/review`;
  // Models whose run this panel started or finished following.
  const [started, setStarted] = useState<string[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const [tagged, setTagged] = useState<TaggedProgress>(null);
  const [showSteps, setShowSteps] = useState(false);
  // A model whose review is shown read-only; null shows the chosen model's.
  const [viewing, setViewing] = useState<string | null>(null);
  const models = useModels();
  const others = useQuery({
    queryKey: ['reviews', siteId, violationId, updatedAt],
    queryFn: () => get<ModelReview[]>(`${path}s`),
    retry: false,
  });
  // The chosen model's own review decides the button; without the model param the API may answer with another model's.
  const shown = viewing ?? models.data?.chosen ?? null;
  const review = useQuery({
    queryKey: ['review', siteId, violationId, updatedAt, shown],
    enabled: !models.isPending,
    queryFn: () => getOrNull<ReviewState>(shown ? `${path}?${modelParam(shown)}` : path, e => e.status === 404 && e.detail.includes('not been reviewed')),
  });
  const chosen = models.data?.chosen ?? null;
  const running = chosenRunning(review.data, others.data, chosen, viewing);
  const want = !!chosen && (running || started.includes(chosen)) && !done.includes(chosen);
  const progress = scopedProgress(tagged, chosen);
  const following = want && !viewing;
  const start = useMutation({
    mutationFn: () => post(path),
    onSuccess: () => {
      if (!chosen) return;
      setDone(list => list.filter(id => id !== chosen));
      setStarted(list => [...list.filter(id => id !== chosen), chosen]);
    },
  });
  const steps = useQuery({
    queryKey: ['review-events', siteId, violationId, updatedAt, shown, review.data?.review_id],
    queryFn: () => readEvents(`${path}/events?after=-1&paced=false${shown ? `&${modelParam(shown)}` : ''}`),
    // Read once finished: the steps when shown, and the run the feedback form rates.
    enabled: !following && (review.data?.status === 'completed' || review.data?.status === 'failed'),
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!want || !chosen) return;
    const abort = new AbortController();
    void followReview(streamPath(path, chosen), abort.signal, next => setTagged({ model: chosen, progress: next })).then(() => {
      if (!abort.signal.aborted) {
        setDone(list => [...list, chosen]);
        void client.invalidateQueries({ queryKey: ['review', siteId, violationId] });
        void client.invalidateQueries({ queryKey: ['reviews', siteId, violationId] });
        void client.invalidateQueries({ queryKey: ['violation', siteId, violationId] });
      }
    });
    return () => abort.abort();
  }, [client, path, siteId, violationId, want, chosen]);

  const completed = !following && shownReview(review.data?.review, progress, viewing);
  const failed = !following && (review.data?.status === 'failed' || !!progress.error);
  const details = (following || completed || failed) ? <section aria-label="Review steps" className="min-w-0 space-y-4 border-t pt-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="space-y-1"><h2 className="text-sm font-medium">Review steps</h2></div><label className="flex items-center gap-2 text-sm"><Switch checked={showSteps} onCheckedChange={setShowSteps} />Show the steps it took</label></div>
    {showSteps && <div className="min-w-0 space-y-3">
      {following ? <TraceView events={progress.events} name={violationId} /> : <>
        {steps.isFetching && <Loading variant="panel" label="Reading the review’s steps…" />}
        {steps.isError && <ErrorAlert error={steps.error} />}
        {steps.data && <TraceView events={steps.data} name={violationId} />}
      </>}
    </div>}
  </section> : null;
  const shownModel = viewing ?? review.data?.model_id ?? models.data?.chosen;
  const otherReviews = (others.data ?? []).filter(item => item.model_id !== shownModel);
  const canReview = mayReview({ following, viewing, loaded: review.isSuccess, running, completed: !!completed });
  const stepsSlot = stepsContainer === undefined ? details : stepsContainer ? createPortal(details, stepsContainer) : null;
  return <><section className="space-y-4">

    <h2 className="text-base font-medium">Evidence review</h2>
    {following && <div role="status" className="space-y-3 rounded-lg border p-4"><Loading label="The review is running…" /><ProgressSteps progress={progress} /></div>}
    {progress.broken && <p role="alert" className="rounded-lg border p-4">{progress.broken}</p>}
    {review.isError && <ErrorAlert error={review.error} />}
    {review.isPending && !following && <Loading variant="panel" label="Loading review…" />}
    {completed && <FinishedReview review={completed} />}
    {completed && answeredBy(steps.data ?? progress.events, models.data, review.data?.model_id) && <p className="text-sm text-muted-foreground">Answered by {answeredBy(steps.data ?? progress.events, models.data, review.data?.model_id)}</p>}
    {!following && otherReviews.length > 0 && <p className="text-sm text-muted-foreground">Also reviewed by: {otherReviews.map((item, i) => <span key={item.model_id}>{i > 0 && ', '}<button type="button" className="underline underline-offset-2" onClick={() => setViewing(item.model_id === models.data?.chosen ? null : item.model_id)}>{displayOf(item.model_id, models.data)}</button> ({item.status})</span>)}</p>}
    {viewing && <Button variant="outline" size="sm" onClick={() => setViewing(null)}>Back to the chosen model’s review</Button>}
    {completed && runIdOf(steps.data ?? progress.events) && <FeedbackForm siteId={siteId} violationId={violationId} runId={runIdOf(steps.data ?? progress.events)} />}
    {failed && <div role="alert"><p>The last review failed and is not retried automatically. Press the button below to try again.</p><p>{review.data?.error || progress.error}</p></div>}
    {!following && !completed && !failed && review.isSuccess && <p>{running ? 'The review is still running.' : 'Not reviewed yet. This violation has not been sent for review.'}</p>}
    {canReview && <div className="space-y-2">
      <Button disabled={start.isPending} onClick={() => start.mutate()}>{start.isPending ? 'Starting…' : failed ? 'Review again' : 'Start the review'}</Button>
      <p className="text-sm text-muted-foreground">The review checks the evidence and suggests a next step.</p>
    </div>}
    {start.isError && <ErrorAlert error={start.error} />}

  </section>{stepsSlot}</>;
}

function Advice({ title, items }: { title: string; items?: Recommendation[] }) {
  if (!items?.length) return null;
  return <div className="space-y-2"><h3 className="font-semibold">{title}</h3><ul className="list-disc space-y-2 pl-5">{items.map((item, i) => <li key={i}><Markdown text={item.text} /></li>)}</ul></div>;
}

export function FinishedReview({ review }: { review: ReviewDoc }) {
  const clerk = review.clerk_recommendation;
  const flag = review.flag_check;
  return <div className="space-y-5">
    {flag && flag.status !== 'on_foot' && flag.status !== 'stands' && <div className="rounded-lg border p-4"><strong>{{riding: 'The person was riding, not walking — the flag likely does not stand.', does_not_stand: 'The record does not bear the rule out — the detection likely does not stand.', unclear: 'Whether the detection stands cannot be told from the evidence.'}[flag.status]}</strong><Markdown text={flag.seen} /></div>}
    {clerk && <div className="space-y-3 rounded-lg border p-4"><h3 className="font-semibold">Recommended next step</h3><Markdown text={clerk.text} />{clerk.justification?.length > 0 && <details><summary className="cursor-pointer text-sm text-muted-foreground">Why this recommendation</summary><ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">{clerk.justification.map((point, i) => <li key={i}><Markdown text={point.point} /></li>)}</ol></details>}<p className="text-sm text-muted-foreground">Guidance only: the clerk decides.</p></div>}
    <details className="border-t pt-4"><summary className="cursor-pointer text-sm font-medium">Supporting findings and recommendations</summary><div className="mt-4 space-y-5 text-sm">
    {review.summary && <Markdown text={review.summary} />}
    <Advice title="For the driver" items={review.driver_recommendations} />
    <Advice title="For the site" items={review.site_recommendations} />
    {review.legal_candidates?.length > 0 && <div className="space-y-2"><h3 className="font-semibold">Rules that may apply</h3><ul className="list-disc space-y-2 pl-5">{review.legal_candidates.map((candidate, i) => <li key={i}><strong>{candidate.article || 'article not given by the legal source'}</strong> · <Markdown text={candidate.rule} /></li>)}</ul><p className="text-sm text-muted-foreground">Candidates as the legal source cited them, not a legal finding: the clerk decides.</p></div>}
    {review.still_unsure?.length > 0 && <div><h3 className="font-semibold">Still unsure</h3><ul className="list-disc space-y-2 pl-5">{review.still_unsure.map((text, i) => <li key={i}><Markdown text={text} /></li>)}</ul></div>}
    </div></details>
  </div>;
}
