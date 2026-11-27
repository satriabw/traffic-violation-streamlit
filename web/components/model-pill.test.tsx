import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { answeredBy, chooseModel, displayOf, modelParam } from '@/lib/models';
import { ReviewPanel } from './review-panel';
import { canReview, chosenRunning, scopedProgress, shownReview, streamPath } from '@/lib/review-view';
import { emptyProgress } from '@/lib/progress';
import type { ReviewDoc } from '@/lib/types';
import { ModelMenu } from './model-pill';

const QWEN = 'cyankiwi/Qwen3-VL-4B-Instruct-AWQ-4bit';
const LISTING = {
  chosen: 'claude-sonnet-5-5', chosen_at: null,
  models: [
    { id: 'claude-haiku-5-5', display: 'Claude · Haiku', provider: 'claude', usable: true, reason: null },
    { id: 'claude-sonnet-5-5', display: 'Claude · Sonnet', provider: 'claude', usable: true, reason: null },
    { id: 'gpt-6-luna', display: 'OpenAI · Luna', provider: 'openai', usable: false, reason: 'No key: set OPENAI_API_KEY' },
    { id: QWEN, display: 'Local · Qwen 4B', provider: 'openai', usable: true, reason: null },
  ],
};

type Node = { props?: { children?: unknown; onClick?: () => void; disabled?: boolean }; type?: unknown };
const textOf = (node: unknown): string => Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'string' ? node : node && typeof node === 'object' ? textOf((node as Node).props?.children) : '';
function rows(node: unknown, found: Node[] = []): Node[] {
  if (Array.isArray(node)) node.forEach(child => rows(child, found));
  else if (node && typeof node === 'object') {
    const element = node as Node;
    if (element.props?.onClick || element.props?.disabled !== undefined) found.push(element);
    rows(element.props?.children, found);
  }
  return found;
}
const menu = (onPick = vi.fn()) => ModelMenu({ listing: LISTING, onPick });

afterEach(() => vi.unstubAllGlobals());

describe('model pill', () => {
  it('shows an unusable model dimmed and not clickable, with its reason', () => {
    const luna = rows(menu()).find(row => textOf(row).includes('Luna'))!;
    expect(luna.props?.disabled).toBe(true);
    expect(renderToStaticMarkup(menu())).toContain('No key: set OPENAI_API_KEY');
  });

  it('marks the chosen model in use, groups by provider and states the scope', () => {
    const html = renderToStaticMarkup(menu());
    expect(html).toContain('✓ Sonnet · In use');
    expect(html).toContain('Haiku · Ready');
    expect(html).toContain('Applies to new reviews and chats.');
    expect(displayOf('gone-model', LISTING)).toBe('gone-model');
  });

  it('picks the model clicked and PUTs it as the chosen one', async () => {
    const onPick = vi.fn();
    rows(menu(onPick)).find(row => textOf(row).includes('Haiku'))!.props!.onClick!();
    expect(onPick).toHaveBeenCalledWith('claude-haiku-5-5');
    const fetch = vi.fn(async () => new Response(JSON.stringify(LISTING)));
    vi.stubGlobal('fetch', fetch);
    await chooseModel('claude-haiku-5-5');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/models/chosen');
    expect(init.method).toBe('PUT');
    expect(init.body).toBe('{"model_id":"claude-haiku-5-5"}');
  });

  it('sends the Qwen id unchanged in the body and encoded in a query', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(LISTING)));
    vi.stubGlobal('fetch', fetch);
    await chooseModel(QWEN);
    expect(JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ model_id: QWEN });
    expect(modelParam(QWEN)).toBe(`model=${encodeURIComponent(QWEN)}`);
    expect(modelParam(QWEN)).not.toContain('/');
  });
});

describe('review after switching model', () => {
  const render = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['models'], { ...LISTING, chosen: 'claude-haiku-5-5' });
    client.setQueryData(['review', 'site', 'violation', 'u1', 'claude-haiku-5-5'], null);
    client.setQueryData(['reviews', 'site', 'violation', 'u1'], [{ violation_id: 'violation', review_id: 'r1', model_id: 'claude-sonnet-5-5', status: 'completed', review: null, error: null }]);
    return renderToStaticMarkup(<QueryClientProvider client={client}><ReviewPanel siteId="site" violationId="violation" status="explained" updatedAt="u1" /></QueryClientProvider>);
  };

  it('offers the review button when the chosen model has none, though another model explained it', () => {
    const html = render();
    expect(html).toContain('Start the review');
    expect(html).toContain('Also reviewed by: ');
    expect(html).toContain('Claude · Sonnet');
  });

  it('names the model from the stored review before the manifest', () => {
    const manifest = [{ type: 'manifest', data: { model_id: 'claude-haiku-5-5' } }];
    expect(answeredBy(manifest, LISTING, 'claude-sonnet-5-5')).toBe('Claude · Sonnet');
    expect(answeredBy(manifest, LISTING)).toBe('Claude · Haiku');
    expect(answeredBy([{ type: 'manifest', data: { display: 'Old name', model_id: 'gone' } }], LISTING)).toBe('Old name');
  });
});

describe('review state belongs to the chosen model', () => {
  const sonnetRunning = [{ violation_id: 'v', review_id: 'r', model_id: 'claude-sonnet-5-5', status: 'running' as const, review: null, error: null }];

  it('does not count another model\'s running review, and follows the chosen model\'s stream', () => {
    const haiku = 'claude-haiku-5-5';
    const running = chosenRunning(null, sonnetRunning, haiku, null);
    expect(running).toBe(false);
    expect(canReview({ following: false, viewing: null, loaded: true, running, completed: false })).toBe(true);
    expect(streamPath('/sites/s/violations/v/review', haiku)).toContain(`model=${haiku}`);
    expect(chosenRunning(null, sonnetRunning, 'claude-sonnet-5-5', null)).toBe(true);
  });

  it('does not show a Sonnet run\'s answer as the chosen Haiku\'s review', () => {
    const doc = { summary: 'sonnet answer' } as ReviewDoc;
    const tagged = { model: 'claude-sonnet-5-5', progress: { ...emptyProgress(), review: doc } };
    expect(shownReview(null, scopedProgress(tagged, 'claude-sonnet-5-5'), null)).toBe(doc);
    const shown = shownReview(null, scopedProgress(tagged, 'claude-haiku-5-5'), null);
    expect(shown).toBeNull();
    expect(canReview({ following: false, viewing: null, loaded: true, running: false, completed: !!shown })).toBe(true);
  });
});
