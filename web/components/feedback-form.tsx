'use client';

import { useId, useState } from 'react';
import { Check, MessageSquare } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from '@/lib/api';
import { displayOf, useModels } from '@/lib/models';
import { ts } from '@/lib/format';
import { lastFeedback } from '@/lib/review-view';
import type { Feedback, Rubric, StreamEvent } from '@/lib/types';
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

const TEXTAREA = 'min-h-20 w-full resize-y rounded-lg border bg-background px-3 py-2.5 text-sm leading-6 outline-none transition-shadow placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30';

function Comment({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (text: string) => void }) {
  const id = useId();
  return <div className="space-y-2">
    <label htmlFor={id} className="text-sm font-medium">{label}</label>
    <textarea id={id} placeholder={placeholder} rows={2} value={value} onChange={event => onChange(event.target.value)} className={TEXTAREA} />
  </div>;
}

function YesNo({ question, value, onChange }: { question: string; value: boolean | undefined; onChange: (answer: boolean) => void }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
    <span className="min-w-0 flex-1 text-sm leading-5">{question}</span>
    <div className="grid w-32 shrink-0 grid-cols-2 gap-2">{([['Yes', true], ['No', false]] as const).map(([word, answer]) =>
      <Button key={word} type="button" size="sm" variant={value === answer ? 'default' : 'outline'} aria-pressed={value === answer} onClick={() => onChange(answer)}>{word}</Button>)}</div>
  </div>;
}

const feedbackPath = (siteId: string, violationId: string) =>
  `/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}/feedback`;

// The expert's label for the clip itself: yes or no with an optional reason, asked once.
export function VerdictForm({ siteId, violationId }: { siteId: string; violationId: string }) {
  const client = useQueryClient();
  const path = feedbackPath(siteId, violationId);
  const [answer, setAnswer] = useState<boolean | undefined>();
  const [why, setWhy] = useState('');
  const saved = useQuery({ queryKey: ['feedback', siteId, violationId], queryFn: () => get<Feedback[]>(path) });
  const send = useMutation({
    mutationFn: () => post<Feedback>(path, { real_violation: answer, suggestion: why.trim() || null }),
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
      {last ? <p className="inline-flex flex-wrap items-center gap-1.5 text-sm"><Check aria-hidden="true" className="size-4" />Labelled {last.real_violation ? 'a real violation' : 'not a violation'} · {ts(last.created_at)}{last.suggestion && ` · “${last.suggestion}”`}</p>
        : saved.isSuccess && <>
          <div className="grid max-w-xs grid-cols-2 gap-2">{([['Yes', true], ['No', false]] as const).map(([word, value]) =>
            <Button key={word} type="button" size="sm" variant={answer === value ? 'default' : 'outline'} aria-pressed={answer === value} className="h-10 w-full" onClick={() => setAnswer(value)}>{word}</Button>)}</div>
          <Comment label="Why (optional)" placeholder="e.g. the cyclist got off and walked across" value={why} onChange={setWhy} />
          <Button type="button" disabled={answer === undefined || send.isPending} onClick={() => send.mutate()}>{send.isPending ? 'Saving…' : 'Save label'}</Button>
        </>}
      {send.isError && <ErrorAlert error={send.error} />}
    </div>
  </section>;
}

type RubricKey = keyof Rubric;
const DEDUCTIONS: [RubricKey, string][] = [
  ['unsure_visible', '“Still unsure” lists things that are visible in the video'],
  ['confusing_wording', 'Confusing wording or a language error'],
];
const QUESTIONS = 8;

// The yes answers so far, less one for each deduction ticked.
export function rubricScore(rubric: Partial<Rubric>): number {
  const deducted = DEDUCTIONS.filter(([key]) => rubric[key]).length;
  return Object.entries(rubric).filter(([key, value]) => value === true && !DEDUCTIONS.some(([d]) => d === key)).length - deducted;
}

// The expert's yes-or-no rubric for one review run; a review that called the detection false is asked about that.
export function ReviewRubricForm({ siteId, violationId, runId, falseDetection }: {
  siteId: string; violationId: string; runId: string; falseDetection: boolean;
}) {
  const client = useQueryClient();
  const path = feedbackPath(siteId, violationId);
  const caught = 'Did the AI correctly identify a false detection?';
  const nextStep: [RubricKey, string][] = [
    ['violation_correct', falseDetection ? caught : 'Is the identified violation correct?'],
    ['explanation_correct', 'Is the explanation under “Why this recommendation” correct?'],
  ];
  const findings: [RubricKey, string][] = [
    ['description_correct', falseDetection ? caught : 'Is the overall description of the violation correct?'],
    ['offender_correct', 'Are the actions of the offending road user correctly described?'],
    ['defender_correct', 'Are the actions of the defending road user correctly described?'],
    ['driver_advice_good', 'Is the recommendation for the driver good?'],
    ['site_advice_good', 'Is the recommendation for the site good?'],
    ['law_correct', 'Is the correct law cited?'],
  ];
  const [answers, setAnswers] = useState<Partial<Rubric>>({});
  const [comment, setComment] = useState('');
  const set = (key: RubricKey, value: boolean) => setAnswers(current => ({ ...current, [key]: value }));
  const ready = [...nextStep, ...findings].every(([key]) => answers[key] !== undefined);
  const saved = useQuery({ queryKey: ['feedback', siteId, violationId], queryFn: () => get<Feedback[]>(path) });
  const send = useMutation({
    mutationFn: () => post<Feedback>(path, {
      run_id: runId, suggestion: comment.trim() || null,
      rubric: { ...answers, ...Object.fromEntries(DEDUCTIONS.map(([key]) => [key, Boolean(answers[key])])) },
    }),
    onSuccess: () => {
      setAnswers({}); setComment('');
      void client.invalidateQueries({ queryKey: ['feedback', siteId, violationId] });
    },
  });
  const models = useModels();
  const last = lastFeedback(saved.data ?? [], runId);
  const group = (title: string, items: [RubricKey, string][], first: number) => <fieldset className="space-y-1">
    <legend className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</legend>
    <div className="divide-y">{items.map(([key, question], i) => <YesNo key={key} question={`${first + i}. ${question}`} value={answers[key]} onChange={value => set(key, value)} />)}</div>
  </fieldset>;
  return <form className="@container overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm" onSubmit={event => { event.preventDefault(); if (ready) send.mutate(); }}>
    <div className="flex items-start gap-3 border-b bg-muted/25 px-4 py-4 @sm:px-5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background text-muted-foreground"><MessageSquare aria-hidden="true" className="size-4" /></span>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Rate the AI&apos;s review</h3>
        <p className="text-xs leading-5 text-muted-foreground">Yes or no for each part of the review above.</p>
      </div>
    </div>
    <div className="space-y-5 p-4 @sm:p-5">
      {group('Recommended next step', nextStep, 1)}
      {group('Supporting findings and recommendations', findings, 3)}
      <fieldset className="space-y-2">
        <legend className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deductions</legend>
        {DEDUCTIONS.map(([key, text]) => <label key={key} className="flex items-start gap-2 text-sm leading-5">
          <input type="checkbox" className="mt-0.5 size-4" checked={Boolean(answers[key])} onChange={event => set(key, event.target.checked)} />
          <span>−1 {text}</span>
        </label>)}
      </fieldset>
      <Comment label="Comments (optional)" placeholder="Anything else about this review" value={comment} onChange={setComment} />
      {send.isError && <ErrorAlert error={send.error} />}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/25 px-4 py-3 @sm:px-5">
      <div className="space-y-0.5 text-xs leading-5 text-muted-foreground" role="status">
        <p className="text-sm font-medium text-foreground">Score: {rubricScore(answers)} / {QUESTIONS}</p>
        {send.isSuccess ? <span className="inline-flex items-center gap-1.5"><Check aria-hidden="true" className="size-3.5" />Rating saved</span>
          : last?.rubric ? <span>Last saved: score {rubricScore(last.rubric)} / {QUESTIONS}{last.model && ` · ${displayOf(last.model, models.data)}`} · {ts(last.created_at)}{last.suggestion && ` · “${last.suggestion}”`}</span>
          : <span>Answer all eight questions to save.</span>}
      </div>
      <Button type="submit" disabled={!ready || send.isPending}>{send.isPending ? 'Saving…' : 'Save rating'}</Button>
    </div>
  </form>;
}

// An expert's 1-5 rating of one chat answer about the violation.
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
