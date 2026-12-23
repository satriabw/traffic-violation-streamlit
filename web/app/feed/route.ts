import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { getAllowedFeedUrl, buildFfmpegArguments, MAX_FEEDS, resolveFeedHost } from '@/lib/feed';
import type { Source } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const runningFeeds = new Set<symbol>();
const buildMessage = (status: number, detail: string) => Response.json({ detail }, { status });

export async function GET(request: Request): Promise<Response> {
  const site = new URL(request.url).searchParams.get('site') ?? '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(site)) return buildMessage(400, 'Choose a valid site.');
  let source: Source;
  try {
    const base = (process.env.API_BASE_URL || 'http://localhost:8001').replace(/\/$/, '');
    const response = await fetch(`${base}/api/v1/sites/${site}/sources`, { cache: 'no-store', signal: request.signal });
    if (response.status === 404) return buildMessage(404, 'No live source is attached.');
    if (!response.ok) return buildMessage(502, 'Could not read the site’s source.');
    source = await response.json();
  } catch {
    return buildMessage(request.signal.aborted ? 499 : 502, 'Could not reach the API.');
  }
  if (!source || source.kind !== 'stream') return buildMessage(404, 'No live source is attached.');
  const url = getAllowedFeedUrl(source.stream_url ?? '');
  if (!url) return buildMessage(422, 'The feed URL is not supported.');
  if (runningFeeds.size >= MAX_FEEDS) return buildMessage(429, 'Four feeds are already being watched. Close one and try again.');
  // Reserve before DNS lookup so simultaneous requests cannot exceed the limit.
  const token = Symbol();
  runningFeeds.add(token);
  try {
    const input = await resolveFeedHost(url);
    if (request.signal.aborted) { runningFeeds.delete(token); return buildMessage(499, 'The viewer disconnected.'); }
    const ffmpeg = spawn('ffmpeg', buildFfmpegArguments(input), { stdio: ['ignore', 'pipe', 'pipe'] });
    ffmpeg.stderr.resume();
    const reader = (Readable.toWeb(ffmpeg.stdout) as ReadableStream<Uint8Array>).getReader();
    let stopped = false;
    let isClosed = false;
    let controller: ReadableStreamDefaultController<Uint8Array>;
    const release = () => { runningFeeds.delete(token); request.signal.removeEventListener('abort', stop); };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      ffmpeg.kill('SIGKILL');
      void reader.cancel().catch(() => {});
      if (!isClosed) { isClosed = true; controller?.close(); }
    };
    ffmpeg.once('close', release);
    ffmpeg.once('error', () => {
      release();
      if (!isClosed) { isClosed = true; controller?.error(new Error('The live feed could not start. Check ffmpeg and the source.')); }
    });
    const body = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value;
        request.signal.addEventListener('abort', stop, { once: true });
        if (request.signal.aborted) stop();
      },
      async pull() {
        try {
          const result = await reader.read();
          if (isClosed) return;
          if (result.done) { isClosed = true; controller.close(); }
          else controller.enqueue(result.value);
        } catch {
          if (!isClosed) { isClosed = true; controller.error(new Error('The live feed ended.')); }
          stop();
        }
      },
      cancel() { isClosed = true; stop(); },
    });
    return new Response(body, { headers: {
      'Content-Type': 'multipart/x-mixed-replace;boundary=ffmpeg',
      'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no',
    } });
  } catch {
    runningFeeds.delete(token);
    return buildMessage(502, 'The live feed could not start. Check ffmpeg and the source.');
  }
}
