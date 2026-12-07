'use client';

import { useId, useState } from 'react';
import { Check, MessageSquare } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from '@/lib/api';
import { displayOf, useModels } from '@/lib/models';
import { ts } from '@/lib/format';
import { lastFeedback } from '@/lib/review-view';
import type { Feedback, StreamEvent } from '@/lib/types';
import { ErrorAlert } from '@/components/notice';
import { Button } from '@/components/ui/button';

const SCORES = [1, 2, 3, 4, 5];

// The run an answer came from, as its first event names it.
export function runIdOf(events: StreamEvent[]): string | null {
  return events.find(event => event.type === 'manifest')?.data?.run_id ?? null;
}

function Scale({ question, caption, value, onChange }: {
  question: string; caption: string; value: number | null; onChange: (score: number) => void;
}) {
  return <fieldset className="min-w-0 space-y-2.5">
    <legend className="text-sm font-medium leading-5">{question}</legend>
    <div className="grid grid-cols-5 gap-2">{SCORES.map(score => <Button key={score} type="button" size="sm" variant={value === score ? 'default' : 'outline'}
      className="h-10 w-full tabular-nums" aria-label={`${score} out of 5`} aria-pressed={value === score} onClick={() => onChange(score)}>{score}</Button>)}</div>
    <p className="text-xs leading-5 text-muted-foreground">{caption}</p>
  </fieldset>;
}

// The expert's label for the clip itself: one yes or no, asked once.
export function VerdictForm({ siteId, violationId }: { siteId: string; violationId: string }) {
  const client = useQueryClient();
  const path = `/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}/feedback`;
  const saved = useQuery({ queryKey: ['feedback', siteId, violationId], queryFn: () => get<Feedback[]>(path) });
  const send = useMutation({
    mutationFn: (real: boolean) => post<Feedback>(path, { real_violation: real }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['feedback', siteId, violationId] });
      void client.invalidateQueries({ queryKey: ['violation', siteId, violationId] });
    },
  });
  const last = saved.data?.filter(item => item.run_id === null && item.real_violation != null).at(-1);
  return <section className="overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm">
    <div className="space-y-1 border-b bg-muted/25 px-4 py-4 sm:px-5">
      <h3 className="text-sm font-semibold">Is this a real violation?</h3>
      <p className="text-xs leading-5 text-muted-foreground">Your label for the clip itself, not for the AI&apos;s answer.</p>
    </div>
    <div className="space-y-3 p-4 sm:p-5" role="status">
      {last ? <p className="inline-flex items-center gap-1.5 text-sm"><Check aria-hidden="true" className="size-4" />Labelled {last.real_violation ? 'a real violation' : 'not a violation'} · {ts(last.created_at)}</p>
        : saved.isSuccess && <div className="grid max-w-xs grid-cols-2 gap-2">{([['Yes', true], ['No', false]] as const).map(([word, answer]) =>
          <Button key={word} type="button" size="sm" variant="outline" className="h-10 w-full" disabled={send.isPending} onClick={() => send.mutate(answer)}>{word}</Button>)}</div>}
      {send.isError && <ErrorAlert error={send.error} />}
    </div>
  </section>;
}

// An expert's rating of one agent run's answer about the violation.
export function FeedbackForm({ siteId, violationId, runId }: { siteId: string; violationId: string; runId: string }) {
  const client = useQueryClient();
  const suggestionId = useId();
  const path = `/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}/feedback`;
  const [satisfied, setSatisfied] = useState<number | null>(null);
  const [sure, setSure] = useState<number | null>(null);
  const [suggestion, setSuggestion] = useState('');
  const ready = Boolean(satisfied && sure);
  const saved = useQuery({ queryKey: ['feedback', siteId, violationId], queryFn: () => get<Feedback[]>(path) });
  const send = useMutation({
    mutationFn: () => post<Feedback>(path, { run_id: runId, satisfied, sure, suggestion: suggestion.trim() || null }),
    onSuccess: () => {
      setSatisfied(null); setSure(null); setSuggestion('');
      void client.invalidateQueries({ queryKey: ['feedback', siteId, violationId] });
    },
  });
  const models = useModels();
  const last = lastFeedback(saved.data ?? [], runId);
  return <form className="@container overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm" onSubmit={event => { event.preventDefault(); if (ready) send.mutate(); }}>
    <div className="flex items-start gap-3 border-b bg-muted/25 px-4 py-4 @sm:px-5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background text-muted-foreground"><MessageSquare aria-hidden="true" className="size-4" /></span>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Rate the AI&apos;s answer</h3>
        <p className="text-xs leading-5 text-muted-foreground">How good this answer is, whatever the clip shows.</p>
      </div>
    </div>
    <div className="space-y-5 p-4 @sm:p-5">
      <div className="grid gap-5 @lg:grid-cols-2 @lg:gap-6">
        <Scale question="How satisfied are you with the answer?" caption="(1 = not satisfied, 5 = very satisfied)" value={satisfied} onChange={setSatisfied} />
        <Scale question="How sure are you of this evaluation?" caption="(1 = not at all, 5 = completely (expert))" value={sure} onChange={setSure} />
      </div>
      <div className="space-y-2">
        <label htmlFor={suggestionId} className="flex items-baseline gap-2 text-sm font-medium">Suggestion <span className="text-xs font-normal text-muted-foreground">Optional</span></label>
        <textarea id={suggestionId} aria-label="Suggestion" placeholder="Suggestion..." rows={3} value={suggestion} onChange={event => setSuggestion(event.target.value)}
          className="min-h-24 w-full resize-y rounded-lg border bg-background px-3 py-2.5 text-sm leading-6 outline-none transition-shadow placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" />
      </div>
      {send.isError && <ErrorAlert error={send.error} />}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/25 px-4 py-3 @sm:px-5">
      <div className="text-xs leading-5 text-muted-foreground" role="status">
        {send.isSuccess ? <span className="inline-flex items-center gap-1.5"><Check aria-hidden="true" className="size-3.5" />Feedback saved</span>
          : last ? <span>Last saved: satisfied {last.satisfied}, sure {last.sure}{last.model && ` · ${displayOf(last.model, models.data)}`} · {ts(last.created_at)}{last.suggestion && ` · “${last.suggestion}”`}</span>
          : <span>Select both ratings to save.</span>}
      </div>
      <Button type="submit" disabled={!ready || send.isPending}>{send.isPending ? 'Saving…' : 'Save feedback'}</Button>
    </div>
  </form>;
}
