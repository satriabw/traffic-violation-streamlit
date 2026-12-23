import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import { ChatPanel, getChatModelLabel } from './chat-panel';

function renderList(error?: ApiError) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  if (error) {
    const query = client.getQueryCache().build(client, { queryKey: ['chats', 'site', 'violation'] });
    query.setState({ status: 'error', error, fetchStatus: 'idle' });
  } else client.setQueryData(['chats', 'site', 'violation'], []);
  client.setQueryData(['models'], { chosen: 'claude-haiku-5-5', chosen_at: null, models: [{ id: 'claude-haiku-5-5', display: 'Claude · Haiku', provider: 'claude', usable: true, reason: null }] });
  return renderToStaticMarkup(<QueryClientProvider client={client}><ChatPanel siteId="site" violationId="violation" /></QueryClientProvider>);
}

describe('chat availability', () => {
  it('explains only list 404 as chat disabled', () => {
    expect(renderList(new ApiError(404, 'disabled'))).toContain('The chat is off on this backend');
    const error = renderList(new ApiError(502, 'API unavailable'));
    expect(error).toContain('API unavailable');
    expect(error).not.toContain('The chat is off');
  });
  it('offers a new chat and question input when no chats exist', () => {
    const html = renderList();
    expect(html).toContain('New chat');
    expect(html).toContain('Ask about this violation');
    expect(html).toContain('Send');
    expect(html).toContain('Model: Claude · Haiku');
  });
  it('says the model is not recorded for an old chat instead of showing the chosen one', () => {
    const models = { chosen: 'claude-haiku-5-5', chosen_at: null, models: [{ id: 'claude-haiku-5-5', display: 'Claude · Haiku', provider: 'claude', usable: true, reason: null }] };
    expect(getChatModelLabel({ model_id: null }, models)).toBe('Model not recorded');
    expect(getChatModelLabel({ model_id: 'claude-haiku-5-5' }, models)).toBe('Claude · Haiku');
    expect(getChatModelLabel(undefined, models)).toBe('Claude · Haiku');
  });
});
