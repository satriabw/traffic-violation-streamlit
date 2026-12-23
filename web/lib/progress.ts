import type { ReviewDoc, StreamEvent } from './types';

type Question = { id: number; question: string; status: string; goal?: string };
type Fact = { id: string; group: string; [key: string]: unknown };
type Exchange = { tool?: string; turn?: number; question?: string; answer: Record<string, unknown> | null };
type Done = { model?: string; model_calls?: number; rag_turns?: number; cost_usd?: number; tokens?: { input?: number; output?: number } };
export type Progress = {
  events: StreamEvent[];
  step: string;
  timeline: string[];
  facts: Record<string, Fact>;
  questions: Record<number, Question>;
  exchanges: Exchange[];
  thinking: string;
  text: string;
  budget: { used?: number; limit?: number } | null;
  turns: { model?: string }[];
  writing: Record<string, string>;
  review: ReviewDoc | null;
  error: string | null;
  done: Done | null;
  model: string | null;
  replay: boolean;
  broken: string | null;
  elapsed: number;
};

export function emptyProgress(): Progress {
  return { events: [], step: '', timeline: [], facts: {}, questions: {}, exchanges: [], thinking: '', text: '', budget: null, turns: [], writing: {}, review: null, error: null, done: null, model: null, replay: false, broken: null, elapsed: 0 };
}

export function addEvent(previous: Progress, event: StreamEvent): Progress {
  if (event.type === 'replay') return { ...previous, replay: true };
  const progress = { ...previous, events: [...previous.events, event], timeline: [...previous.timeline], elapsed: event.elapsed_seconds ?? previous.elapsed };
  const data = event.data ?? {};
  const addLine = (text: string) => { if (text) progress.timeline.push(text); };
  switch (event.type) {
    case 'manifest': progress.model = data.model ?? null; break;
    case 'status': addLine(data.detail ?? ''); break;
    case 'facts': {
      const facts: Fact[] = data.facts ?? [];
      progress.facts = Object.fromEntries(facts.map(f => [f.id, f]));
      const groups = new Map<string, number>();
      facts.forEach(f => groups.set(f.group, (groups.get(f.group) ?? 0) + 1));
      addLine(`The tracking gives ${[...groups].map(([group, n]) => `${n} ${group}`).join(', ')} facts`);
      break;
    }
    case 'step': progress.step = data.text ?? ''; addLine(`${progress.step}…`); break;
    case 'thinking': {
      const text = data.text ?? '';
      progress.thinking += text;
      if (progress.timeline.at(-1)?.startsWith('Thinking...')) progress.timeline[progress.timeline.length - 1] += text;
      else addLine(`Thinking... ${text}`);
      break;
    }
    case 'text': progress.text += data.text ?? ''; break;
    case 'questions': {
      const questions: Question[] = data.questions ?? [];
      if (!Object.keys(progress.questions).length) addLine(`Unsure about ${questions.length} things: ${questions.map(q => q.question).join('; ')}`);
      else {
        const settled = questions.filter(q => q.status !== 'open');
        addLine(`${questions.filter(q => q.status === 'open').length} still open${settled.length ? `; settled: ${settled.at(-1)!.question}` : ''}`);
      }
      progress.questions = Object.fromEntries(questions.map(q => [q.id, q]));
      break;
    }
    case 'question':
      progress.exchanges = [...progress.exchanges, { ...data, answer: null }];
      addLine(`Asking the legal source (turn ${data.turn}): ${data.question ?? ''}`);
      break;
    case 'answer': {
      const index = progress.exchanges.findLastIndex(e => e.tool === data.tool && e.turn === data.turn);
      progress.exchanges = progress.exchanges.map((e, i) => i === index ? { ...e, answer: data } : e);
      addLine(data.error ? `Turn ${data.turn} failed: ${data.error}` : `The legal source answered in ${Number(data.seconds ?? 0).toFixed(0)} s`);
      break;
    }
    case 'budget': progress.budget = data; break;
    case 'refused': addLine(`Not sent to ${data.tool}: ${data.reason ?? ''} — “${data.question ?? ''}”`); break;
    case 'turn': progress.turns = [...progress.turns, data]; break;
    case 'writing':
      if (data.field !== 'source_as_cited') {
        const key = `${data.field ?? ''}:${data.index ?? 0}`;
        progress.writing = { ...progress.writing, [key]: (progress.writing[key] ?? '') + (data.text ?? '') };
      }
      break;
    case 'review': progress.review = data.review ?? null; break;
    case 'done': progress.done = data; progress.model = data.model || progress.model; break;
    case 'error': progress.error = data.message ?? 'The review failed.'; break;
  }
  return progress;
}

export function buildProgress(events: Iterable<StreamEvent>): Progress {
  let progress = emptyProgress();
  for (const event of events) progress = addEvent(progress, event);
  return progress;
}

export function formatTotals(progress: Progress): string {
  const done = progress.done ?? {};
  const model = done.model || progress.model || '';
  const fallbacks = [...new Set(progress.turns.map(t => t.model).filter((m): m is string => !!m && m !== model))].sort();
  return [
    model + (fallbacks.length ? ` (fell back to ${fallbacks.join(', ')})` : ''),
    `${done.model_calls ?? 0} model calls`, `${done.rag_turns ?? 0} legal turns`,
    done.cost_usd != null ? `$${done.cost_usd}` : '',
    done.tokens ? `${((done.tokens.input ?? 0) + (done.tokens.output ?? 0)).toLocaleString('en-US')} tokens` : '',
    `${progress.elapsed.toFixed(0)}s`,
  ].filter(Boolean).join(' · ');
}
