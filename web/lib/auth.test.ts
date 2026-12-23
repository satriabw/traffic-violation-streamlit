import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession, getLoginDestination, isMatching, SESSION_SECONDS, isValidSession } from './auth';

describe('console sessions', () => {
  beforeEach(() => { vi.stubEnv('CONSOLE_USER', 'operator'); vi.stubEnv('CONSOLE_PASSWORD', 'pä:ss'); });
  afterEach(() => vi.unstubAllEnvs());
  it('validates signed sessions, rejects tampering, and expires after eight hours', () => {
    const now = Date.now();
    const value = createSession(now);
    expect(isValidSession(value, now)).toBe(true);
    expect(isValidSession(value + 'x', now)).toBe(false);
    expect(isValidSession('forged.cookie', now)).toBe(false);
    expect(isValidSession(value, now + SESSION_SECONDS * 1000)).toBe(false);
    expect(isValidSession(undefined)).toBe(false);
    expect(isValidSession('a.b.c')).toBe(false);
  });
  it('invalidates sessions after credential rotation or missing configuration', () => {
    const value = createSession();
    vi.stubEnv('CONSOLE_PASSWORD', 'changed');
    expect(isValidSession(value)).toBe(false);
    vi.stubEnv('CONSOLE_PASSWORD', 'pä:ss');
    vi.stubEnv('CONSOLE_USER', 'someone-else');
    expect(isValidSession(value)).toBe(false);
    delete process.env.CONSOLE_PASSWORD;
    expect(isValidSession(value)).toBe(false);
  });
  it('creates unique cookies without putting credentials in the payload', () => {
    const a = createSession(), b = createSession();
    expect(a).not.toBe(b);
    expect(Buffer.from(a.split('.')[0], 'base64url').toString()).not.toContain('pä:ss');
    expect(isMatching('pä:ss', 'pä:ss')).toBe(true);
    expect(isMatching('pä:ss', 'wrong')).toBe(false);
  });
  it('keeps local destinations and refuses open redirects and login loops', () => {
    expect(getLoginDestination('/chat?site=abc&violation=def')).toBe('/chat?site=abc&violation=def');
    for (const value of [undefined, '//evil.test', '/\\evil.test', 'https://evil.test', '/login', '/api/v1/sites', '/auth/logout', '/a/../login', '/feed', '/health']) expect(getLoginDestination(value)).toBe('/');
  });
});
