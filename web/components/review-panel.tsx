'use client';

import { Loading } from '@/components/loading';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post, readEvents } from '@/lib/api';
import { getAnsweringModel, useModels } from '@/lib/models';
import { canReview as mayReview, buildRunPath, getProgressForRun, getShownReview, buildStreamPath, type FollowedProgress, isWaitingInLine } from '@/lib/review-view';
import { followReview } from '@/lib/review-stream';
import type { ModelReview, Recommendation, ReviewDoc, StreamEvent } from '@/lib/types';
import { formatCitation, findSources, type Citation } from '@/lib/trace';
import { Markdown } from '@/components/markdown';
import { ErrorAlert } from '@/components/notice';
import { TraceView } from '@/components/trace-view';
import { ProgressSteps } from '@/components/progress-steps';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ReviewRubricForm, getRunId } from '@/components/feedback-form';
import { RunList } from '@/components/run-list';

export function ReviewPanel({ siteId, violationId, updatedAt, stepsContainer }: {
  stepsContainer?: HTMLElement | null;
  siteId: string; violationId: string; status?: string; updatedAt: string;
}) {
  const client = useQueryClient();
  const path = `/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}/review`;
  const [finishedReviewIds, setFinishedReviewIds] = useState<string[]>([]);
  const [followedProgress, setFollowedProgress] = useState<FollowedProgress>(null);
  const [showSteps, setShowSteps] = useState(false);
  // The run the expert opened; null shows the newest.
  const [openId, setOpenId] = useState<string | null>(null);
  const models = useModels();
  const runs = useQuery({
    queryKey: ['reviews', siteId, violationId, updatedAt],
    queryFn: () => get<ModelReview[]>(`${path}s`),
    retry: false,
  });
  const shownId = openId ?? runs.data?.[0]?.review_id ?? null;
  const review = useQuery({
    queryKey: ['review', siteId, violationId, updatedAt, shownId],
    enabled: !!shownId,
    queryFn: () => get<ModelReview>(buildRunPath(path, shownId as string)),
  });
  const run = review.data;
  const following = !!shownId && run?.status === 'running' && !finishedReviewIds.includes(shownId);
  const progress = getProgressForRun(followedProgress, shownId);
  const start = useMutation({
    mutationFn: () => post<ModelReview>(path),
    onSuccess: next => {
      setFinishedReviewIds(list => list.filter(id => id !== next.review_id));
      client.setQueryData(['review', siteId, violationId, updatedAt, next.review_id], next);
      setOpenId(next.review_id);
      void client.invalidateQueries({ queryKey: ['reviews', siteId, violationId] });
    },
  });
  const steps = useQuery({
    queryKey: ['review-events', siteId, violationId, updatedAt, shownId],
    queryFn: () => readEvents(`${buildStreamPath(path, shownId as string)}&paced=false`),
    enabled: !following && (run?.status === 'completed' || run?.status === 'failed'),
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!following || !shownId) return;
    const abort = new AbortController();
    void followReview(buildStreamPath(path, shownId), abort.signal, next => setFollowedProgress({ run: shownId, progress: next })).then(() => {
      if (!abort.signal.aborted) {
        setFinishedReviewIds(list => [...list, shownId]);
        void client.invalidateQueries({ queryKey: ['review', siteId, violationId] });
        void client.invalidateQueries({ queryKey: ['reviews', siteId, violationId] });
        void client.invalidateQueries({ queryKey: ['violation', siteId, violationId] });
      }
    });
    return () => abort.abort();
  }, [client, path, siteId, violationId, following, shownId]);

  const completed = !following && getShownReview(run?.review, progress);
  const failed = !following && (run?.status === 'failed' || !!progress.error);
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
  const events = steps.data ?? progress.events;
  const feedbackRunId = run?.run_id ?? getRunId(events);
  const canReview = mayReview(models.data);
  const stepsPortal = stepsContainer === undefined ? details : stepsContainer ? createPortal(details, stepsContainer) : null;
  return <><section className="space-y-4">

    <h2 className="text-base font-medium">Evidence review</h2>
    {following && <div role="status" className="space-y-3 rounded-lg border p-4"><Loading label={isWaitingInLine(run?.status, progress.events.length) ? "Waiting for earlier reviews to finish." : "The review is running…"} /><ProgressSteps progress={progress} /></div>}
    {progress.broken && <p role="alert" className="rounded-lg border p-4">{progress.broken}</p>}
    {review.isError && <ErrorAlert error={review.error} />}
    {runs.isError && <ErrorAlert error={runs.error} />}
    {(runs.isPending || review.isPending && !!shownId) && !following && <Loading variant="panel" label="Loading review…" />}
    {completed && <FinishedReview review={completed} events={events} />}
    {completed && getAnsweringModel(events, models.data, run?.model_id) && <p className="text-sm text-muted-foreground">Answered by {getAnsweringModel(events, models.data, run?.model_id)}</p>}
    {completed && feedbackRunId && <ReviewRubricForm key={feedbackRunId} siteId={siteId} violationId={violationId} runId={feedbackRunId}
      falseDetection={completed.flag_check?.status === 'does_not_stand' || completed.flag_check?.status === 'riding'} />}
    {failed && <div role="alert"><p>This review failed and is not retried automatically. Press the button below to try again.</p><p>{run?.error || progress.error}</p></div>}
    {runs.isSuccess && !runs.data.length && <p>Not reviewed yet. This violation has not been sent for review.</p>}
    <RunList siteId={siteId} violationId={violationId} runs={runs.data ?? []} openId={shownId} onOpen={setOpenId} />
    {canReview && <div className="space-y-2">
      <Button disabled={start.isPending} onClick={() => start.mutate()}>{start.isPending ? 'Starting…' : runs.data?.length ? 'Review again' : 'Start the review'}</Button>
      <p className="text-sm text-muted-foreground">The review checks the evidence and suggests a next step.</p>
    </div>}
    {start.isError && <ErrorAlert error={start.error} />}

  </section>{stepsPortal}</>;
}

function Advice({ title, items }: { title: string; items?: Recommendation[] }) {
  if (!items?.length) return null;
  return <div className="space-y-2"><h3 className="font-semibold">{title}</h3><ul className="list-disc space-y-2 pl-5">{items.map((item, i) => <li key={i}><Markdown text={item.text} /></li>)}</ul></div>;
}

function Cited({ sources }: { sources: Citation[] }) {
  return <p className="text-xs text-muted-foreground">{sources.length ? `Cited in: ${sources.map(formatCitation).join('; ')}` : 'Where the legal source cited this article was not found in its answer.'}</p>;
}

export function FinishedReview({ review, events = [] }: { review: ReviewDoc; events?: StreamEvent[] }) {
  const clerk = review.clerk_recommendation;
  const flag = review.flag_check;
  return <div className="space-y-5">
    {flag && flag.status !== 'on_foot' && flag.status !== 'stands' && <div className="rounded-lg border p-4"><strong>{{riding: 'The person was riding, not walking — the flag likely does not stand.', does_not_stand: 'The record does not bear the rule out — the detection likely does not stand.', unclear: 'Whether the detection stands cannot be told from the evidence.'}[flag.status]}</strong><Markdown text={flag.seen} /></div>}
    {clerk && <div className="space-y-3 rounded-lg border p-4"><h3 className="font-semibold">Recommended next step</h3><Markdown text={clerk.text} />{clerk.justification?.length > 0 && <details><summary className="cursor-pointer text-sm text-muted-foreground">Why this recommendation</summary><ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">{clerk.justification.map((point, i) => <li key={i}><Markdown text={point.point} /></li>)}</ol></details>}<p className="text-sm text-muted-foreground">Guidance only: the clerk decides.</p></div>}
    <details className="border-t pt-4"><summary className="cursor-pointer text-sm font-medium">Supporting findings and recommendations</summary><div className="mt-4 space-y-5 text-sm">
    {review.summary && <Markdown text={review.summary} />}
    <Advice title="For the driver" items={review.driver_recommendations} />
    <Advice title="For the site" items={review.site_recommendations} />
    {review.legal_candidates?.length > 0 && <div className="space-y-2"><h3 className="font-semibold">Rules that may apply</h3><ul className="list-disc space-y-2 pl-5">{review.legal_candidates.map((candidate, i) => <li key={i}><strong>{candidate.article || 'article not given by the legal source'}</strong> · <Markdown text={candidate.rule} />{events.length > 0 && <Cited sources={findSources(candidate, events)} />}</li>)}</ul><p className="text-sm text-muted-foreground">Candidates as the legal source cited them, not a legal finding: the clerk decides.</p></div>}
    {review.still_unsure?.length > 0 && <div><h3 className="font-semibold">Still unsure</h3><ul className="list-disc space-y-2 pl-5">{review.still_unsure.map((text, i) => <li key={i}><Markdown text={text} /></li>)}</ul></div>}
    </div></details>
  </div>;
}
