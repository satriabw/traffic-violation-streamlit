import { expect, it } from 'vitest';
import { unescapeText, getSafeUrl, formatFrameTime, formatEventTime, formatRunSpan, formatBytes, formatDateTime } from './format';
import { getReviewLabel } from './status';

it('repairs nested unicode escapes and preserves lone surrogates', () => {
  expect(unescapeText({
    a: ['x\\u2014y']
  })).toEqual({
    a: ['x—y']
  });
  expect(unescapeText('\\ud83d\\ude00')).toBe('😀');
  expect(unescapeText('\\ud800')).toBe('\\ud800');
});

it.each([
  'javascript:alert(1)',
  '//evil.com/x',
  'data:text/html,x',
  '/\\evil',
  '\\evil',
  '\njavascript:alert(1)',
  'https://a/\tx',
  'relative',
  'https:evil.com',
])('rejects unsafe URL %s', url => {
  expect(getSafeUrl(url)).toBeUndefined();
});
it.each(['/api/v1/storage/a.mp4', 'https://r2.example/a?b=c', 'http://localhost/a'])('allows URL %s', url => expect(getSafeUrl(url)).toBe(url));
it('formats frame and unavailable values', () => {
  expect(formatFrameTime(90, 30)).toBe('frame 90 · 0:03');
  expect(formatFrameTime(90, null)).toBe('frame 90');
  expect(formatBytes(null)).toBe('—');
  expect(formatBytes(1024)).toBe('1.0 KB');
  expect(formatDateTime('bad')).toBe('bad');
  expect(formatEventTime(null, null, null)).toBe('—');
  expect(formatRunSpan(null, {
    frame_start: null
  })).toBe('whole video');
});
it('uses none for an empty review status', () => {
  expect(getReviewLabel('')).toBe('none');
});
