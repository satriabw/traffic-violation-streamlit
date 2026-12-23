'use client';

import { useId, useState } from 'react';
import { Check, MessageSquare } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from '@/lib/api';
import { getDisplayName, useModels } from '@/lib/models';
import { formatDateTime } from '@/lib/format';
import { getLastFeedback } from '@/lib/review-view';
import type { Feedback, Rubric, StreamEvent, Verdict } from '@/lib/types';
import { ErrorAlert } from '@/components/notice';
import { Button } from '@/components/ui/button';

// The run an answer came from, as its first event names it.
export function getRunId(events: StreamEvent[]): string | null {
  return events.find(event => event.type === 'manifest')?.data?.run_id ?? null;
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

const buildViolationPath = (siteId: string, violationId: string) =>
  `/sites/${encodeURIComponent(siteId)}/violations/${encodeURIComponent(violationId)}`;

// The expert's label for the clip itself: yes or no with an optional reason, asked once.
export function VerdictForm({ siteId, violationId }: { siteId: string; violationId: string }) {
  const client = useQueryClient();
  const path = `${buildViolationPath(siteId, violationId)}/verdict`;
  const [answer, setAnswer] = useState<boolean | undefined>();
  const [reason, setReason] = useState('');
  const saved = useQuery({ queryKey: ['verdict', siteId, violationId], queryFn: () => get<Verdict | null>(path) });
  const send = useMutation({
    mutationFn: () => post<Verdict>(path, { real_violation: answer, comment: reason.trim() || null }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['verdict', siteId, violationId] });
      void client.invalidateQueries({ queryKey: ['violation', siteId, violationId] });
    },
  });
  const lastSaved = saved.data;
  return <section className="overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm">
    <div className="space-y-1 border-b bg-muted/25 px-4 py-4 sm:px-5">
      <h3 className="text-sm font-semibold">Is this a real violation?</h3>
      <p className="text-xs leading-5 text-muted-foreground">Your label for the clip itself, not for the AI&apos;s answer.</p>
    </div>
    <div className="space-y-3 p-4 sm:p-5" role="status">
      {lastSaved ? <p className="inline-flex flex-wrap items-center gap-1.5 text-sm"><Check aria-hidden="true" className="size-4" />Labelled {lastSaved.real_violation ? 'a real violation' : 'not a violation'} · {formatDateTime(lastSaved.created_at)}{lastSaved.comment && ` · “${lastSaved.comment}”`}</p>
        : saved.isSuccess && <>
          <div className="grid max-w-xs grid-cols-2 gap-2">{([['Yes', true], ['No', false]] as const).map(([word, value]) =>
            <Button key={word} type="button" size="sm" variant={answer === value ? 'default' : 'outline'} aria-pressed={answer === value} className="h-10 w-full" onClick={() => setAnswer(value)}>{word}</Button>)}</div>
          <Comment label="Why (optional)" placeholder="e.g. the cyclist got off and walked across" value={reason} onChange={setReason} />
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
const QUESTION_COUNT = 8;

// The yes answers so far, less one for each deduction ticked.
export function computeRubricScore(rubric: Partial<Rubric>): number {
  const deductions = DEDUCTIONS.filter(([key]) => rubric[key]).length;
  return Object.entries(rubric).filter(([key, value]) => value === true && !DEDUCTIONS.some(([d]) => d === key)).length - deductions;
}

// The expert's yes-or-no rubric for one review run; a review that called the detection false is asked about that.
export function ReviewRubricForm({ siteId, violationId, runId, falseDetection }: {
  siteId: string; violationId: string; runId: string; falseDetection: boolean;
}) {
  const client = useQueryClient();
  const path = `${buildViolationPath(siteId, violationId)}/feedback`;
  const falseDetectionQuestion = 'Did the AI correctly identify a false detection?';
  const nextStep: [RubricKey, string][] = [
    ['violation_correct', falseDetection ? falseDetectionQuestion : 'Is the identified violation correct?'],
    ['explanation_correct', 'Is the explanation under “Why this recommendation” correct?'],
  ];
  const findings: [RubricKey, string][] = [
    ['description_correct', falseDetection ? falseDetectionQuestion : 'Is the overall description of the violation correct?'],
    ['offender_correct', 'Are the actions of the offending road user correctly described?'],
    ['defender_correct', 'Are the actions of the defending road user correctly described?'],
    ['driver_advice_good', 'Is the recommendation for the driver good?'],
    ['site_advice_good', 'Is the recommendation for the site good?'],
    ['law_correct', 'Is the correct law cited?'],
  ];
  const [answers, setAnswers] = useState<Partial<Rubric>>({});
  const [comment, setComment] = useState('');
  const setRubricAnswer = (key: RubricKey, value: boolean) => setAnswers(current => ({ ...current, [key]: value }));
  const isComplete = [...nextStep, ...findings].every(([key]) => answers[key] !== undefined);
  const saved = useQuery({ queryKey: ['feedback', siteId, violationId], queryFn: () => get<Feedback[]>(path) });
  const send = useMutation({
    mutationFn: () => post<Feedback>(path, {
      run_id: runId, suggestion: comment.trim() || null,
      rubric: { ...answers, ...Object.fromEntries(DEDUCTIONS.map(([key]) => [key, Boolean(answers[key])])) },
    }),
    onSettled: () => client.invalidateQueries({ queryKey: ['feedback', siteId, violationId] }),
  });
  const models = useModels();
  const lastSaved = getLastFeedback(saved.data ?? [], runId);
  if (saved.isPending) return null;
  if (lastSaved?.rubric) return <section className="space-y-1 rounded-xl border bg-card p-4 text-card-foreground shadow-sm" role="status">
    <h3 className="text-sm font-semibold">Rate the AI&apos;s review</h3>
    <p className="flex flex-wrap items-center gap-1.5 text-sm"><Check aria-hidden="true" className="size-4" />Rated: score {computeRubricScore(lastSaved.rubric)} / {QUESTION_COUNT}{lastSaved.model && ` · ${getDisplayName(lastSaved.model, models.data)}`} · {formatDateTime(lastSaved.created_at)}{lastSaved.suggestion && ` · “${lastSaved.suggestion}”`}</p>
    <p className="text-xs leading-5 text-muted-foreground">A review is rated once. To rate again, press “Review again” for a new one.</p>
  </section>;
  const renderGroup = (title: string, items: [RubricKey, string][], first: number) => <fieldset className="space-y-1">
    <legend className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</legend>
    <div className="divide-y">{items.map(([key, question], i) => <YesNo key={key} question={`${first + i}. ${question}`} value={answers[key]} onChange={value => setRubricAnswer(key, value)} />)}</div>
  </fieldset>;
  return <form className="@container overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm" onSubmit={event => { event.preventDefault(); if (isComplete) send.mutate(); }}>
    <div className="flex items-start gap-3 border-b bg-muted/25 px-4 py-4 @sm:px-5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background text-muted-foreground"><MessageSquare aria-hidden="true" className="size-4" /></span>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Rate the AI&apos;s review</h3>
        <p className="text-xs leading-5 text-muted-foreground">Yes or no for each part of the review above.</p>
      </div>
    </div>
    <div className="space-y-5 p-4 @sm:p-5">
      {renderGroup('Recommended next step', nextStep, 1)}
      {renderGroup('Supporting findings and recommendations', findings, 3)}
      <fieldset className="space-y-2">
        <legend className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deductions</legend>
        {DEDUCTIONS.map(([key, text]) => <label key={key} className="flex items-start gap-2 text-sm leading-5">
          <input type="checkbox" className="mt-0.5 size-4" checked={Boolean(answers[key])} onChange={event => setRubricAnswer(key, event.target.checked)} />
          <span>−1 {text}</span>
        </label>)}
      </fieldset>
      <Comment label="Comments (optional)" placeholder="Anything else about this review" value={comment} onChange={setComment} />
      {send.isError && <ErrorAlert error={send.error} />}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/25 px-4 py-3 @sm:px-5">
      <div className="space-y-0.5 text-xs leading-5 text-muted-foreground" role="status">
        <p className="text-sm font-medium text-foreground">Score: {computeRubricScore(answers)} / {QUESTION_COUNT}</p>
        <span>Answer all eight questions to save. A review is rated once.</span>
      </div>
      <Button type="submit" disabled={!isComplete || send.isPending || send.isSuccess}>{send.isPending ? 'Saving…' : 'Save rating'}</Button>
    </div>
  </form>;
}
