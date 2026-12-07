import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { FeedbackForm, VerdictForm, runIdOf } from './feedback-form';

const LISTING = { chosen: 'claude-sonnet-5-5', chosen_at: null, models: [{ id: 'claude-sonnet-5-5', display: 'Claude · Sonnet', provider: 'claude', usable: true, reason: null }] };

function render(runId: string | null, saved: unknown[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['models'], LISTING);
  client.setQueryData(['feedback', 'site', 'violation'], saved);
  const form = runId === null ? <VerdictForm siteId="site" violationId="violation" /> : <FeedbackForm siteId="site" violationId="violation" runId={runId} />;
  return renderToStaticMarkup(<QueryClientProvider client={client}>{form}</QueryClientProvider>);
}

describe('expert feedback', () => {
  it('asks the two questions in the legal source\'s words about an answer, and only yes or no about the clip', () => {
    const html = render('run-a');
    expect(html).toContain('How satisfied are you with the answer?');
    expect(html).toContain('(1 = not satisfied, 5 = very satisfied)');
    expect(html).toContain('How sure are you of this evaluation?');
    expect(html).toContain('(1 = not at all, 5 = completely (expert))');
    expect(html).toContain('Suggestion...');
    expect(html).not.toContain('Is this a real violation?');
    const verdict = render(null);
    expect(verdict).toContain('Is this a real violation?');
    expect(verdict).toContain('>Yes<');
    expect(verdict).not.toContain('How satisfied');
  });

  it('shows the latest feedback given on the same answer only', () => {
    const saved = [
      { id: '1', run_id: null, satisfied: 2, sure: 4, suggestion: null, real_violation: false, created_at: '2026-11-12T10:00:00Z' },
      { id: '2', run_id: 'run-a', satisfied: 5, sure: 3, suggestion: 'check the sign', model: 'claude-sonnet-5-5', created_at: '2026-11-12T10:01:00Z' },
    ];
    expect(render('run-a', saved)).toContain('Last saved: satisfied 5, sure 3 · Claude · Sonnet · 12 Nov 2026, 10:01:00 UTC');
    expect(render('run-b', saved)).not.toContain('Last saved');
    const labelled = render(null, saved);
    expect(labelled).toContain('Labelled not a violation · 12 Nov 2026, 10:00:00 UTC');
    expect(labelled).not.toContain('>Yes<');
  });

  it('finds the run an answer came from on its manifest', () => {
    expect(runIdOf([{ type: 'status' }, { type: 'manifest', data: { run_id: 'abc' } }])).toBe('abc');
    expect(runIdOf([{ type: 'status' }])).toBeNull();
  });
});
