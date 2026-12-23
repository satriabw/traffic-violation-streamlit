import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { ReviewRubricForm, VerdictForm, computeRubricScore, getRunId } from './feedback-form';

const LISTING = { chosen: 'claude-sonnet-5-5', chosen_at: null, models: [{ id: 'claude-sonnet-5-5', display: 'Claude · Sonnet', provider: 'claude', usable: true, reason: null }] };
const RUBRIC = {
  violation_correct: true, explanation_correct: true, description_correct: false, offender_correct: true,
  defender_correct: true, driver_advice_good: false, site_advice_good: true, law_correct: true,
  unsure_visible: true, confusing_wording: false,
};

function render(form: React.ReactElement, saved: unknown[] = [], given: unknown = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['models'], LISTING);
  client.setQueryData(['feedback', 'site', 'violation'], saved);
  client.setQueryData(['verdict', 'site', 'violation'], given);
  return renderToStaticMarkup(<QueryClientProvider client={client}>{form}</QueryClientProvider>);
}

const review = (runId: string, falseDetection = false) =>
  <ReviewRubricForm siteId="site" violationId="violation" runId={runId} falseDetection={falseDetection} />;
const verdict = <VerdictForm siteId="site" violationId="violation" />;

describe('expert feedback', () => {
  it('asks the expert\'s yes-or-no questions about a review and yes or no with a reason about the clip', () => {
    const html = render(review('run-a'));
    expect(html).toContain('Is the identified violation correct?');
    expect(html).toContain('Is the explanation under “Why this recommendation” correct?');
    expect(html).toContain('Is the correct law cited?');
    expect(html).toContain('“Still unsure” lists things that are visible in the video');
    expect(html).toContain('Score: 0 / 8');
    expect(html).not.toContain('Did the AI correctly identify a false detection?');
    expect(render(review('run-a', true))).toContain('Did the AI correctly identify a false detection?');
    const clip = render(verdict);
    expect(clip).toContain('Is this a real violation?');
    expect(clip).toContain('>Yes<');
    expect(clip).toContain('Why (optional)');
    expect(clip).not.toContain('Score');
  });

  it('shows a rated review\'s rating instead of the questions, and still asks about another review', () => {
    const saved = [
      { id: '2', run_id: 'run-a', rubric: RUBRIC, suggestion: 'wrong article', model: 'claude-sonnet-5-5', created_at: '2026-11-12T10:01:00Z' },
    ];
    const rated = render(review('run-a'), saved);
    expect(rated).not.toContain('Is the correct law cited?');
    expect(rated).toContain('Rated: score 5 / 8 · Claude · Sonnet · 12 Nov 2026, 10:01:00 UTC · “wrong article”');
    expect(render(review('run-b'), saved)).toContain('Is the correct law cited?');
    const labelled = render(verdict, saved, { id: '1', comment: 'walked the bike', real_violation: false, created_at: '2026-11-12T10:00:00Z' });
    expect(labelled).toContain('Labelled not a violation · 12 Nov 2026, 10:00:00 UTC · “walked the bike”');
    expect(labelled).not.toContain('>Yes<');
  });

  it('scores the yes answers so far less one for each deduction', () => {
    expect(computeRubricScore(RUBRIC)).toBe(5);
    expect(computeRubricScore({ ...RUBRIC, unsure_visible: false, confusing_wording: true })).toBe(5);
    expect(computeRubricScore({ violation_correct: true, explanation_correct: false })).toBe(1);
  });

  it('finds the run an answer came from on its manifest', () => {
    expect(getRunId([{ type: 'status' }, { type: 'manifest', data: { run_id: 'abc' } }])).toBe('abc');
    expect(getRunId([{ type: 'status' }])).toBeNull();
  });
});
