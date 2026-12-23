import type { StreamEvent } from './types';

// Backend event/review payloads have different schemas; retain their complete fields.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TraceData = Record<string, any>;
const getData = (event: StreamEvent): TraceData => event.data && typeof event.data === 'object' ? event.data : {};
const toObjectList = (value: unknown): TraceData[] => Array.isArray(value) ? value.filter(v => v && typeof v === 'object') : [];
const toText = (value: unknown): string => typeof value === 'string' ? value : value == null ? '' : String(value);
export function findArticles(value: string): string[] {
  return [...new Set([...value.matchAll(/\bArt(?:icle)?s?\.?\s*\d+(?:\.\d+)*(?:\s*,?\s*§\s*\d+)?(?:\s*,?\s*\d+°)?/gi)].map(m => m[0].replace(/\s+/g, ' ').trim()))];
}
export const buildArticleKey = (value: string) => value.toLowerCase().replace(/^art(?:icle)?s?\.?|[\s,]/g, '');
const normaliseText = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim();
const buildTurnKey = (data: TraceData) => JSON.stringify([data.tool ?? null, data.turn ?? null]);
const formatTurnName = (data: TraceData) => `${data.tool || 'Legal source'} · turn ${data.turn ?? '—'}`;
const listDocuments = (references: unknown) => [...new Set((Array.isArray(references) ? references : []).map(r => toText(r).split(' (part:')[0].trim()))];

export type Citation = { document: string | null; article: string | null; pages: string[]; retrieved: boolean | null };
export type CitationRow = { turn: string; goal: string; articles: string[]; carried: string[]; documents: string[]; cited: Citation[] };
const PAGES = /\b(?:pp?\.|pages?)\s*(\d+(?:\s*[–-]\s*\d+)?)/gi;
const keepLettersAndDigits = (value: string) => value.toLowerCase().replace(/\.pdf$/, '').replace(/[^a-z0-9]/g, '');
function wasRetrieved(document: string, references: unknown): boolean {
  const code = /^([a-z]+\d+)(?:_|$)/i.exec(document)?.[1].toLowerCase();
  // The legal source cites a file by its name or its title; the code before the first underscore names the file.
  return listDocuments(references).some(file => (!!code && file.toLowerCase().startsWith(`${code}_`)) || keepLettersAndDigits(file).includes(keepLettersAndDigits(document)));
}
// A part of a citation names a document by its file code ("WEGCODE147_…") or by the title of a retrieved file.
function findDocument(part: string, references: unknown): string | null {
  const code = /\b[A-Z]{2,}\d{2,}\w*/.exec(part)?.[0];
  if (code) return code.replace(/_?pdf$/i, '');
  const title = part.replace(/\.pdf$/i, '');
  return keepLettersAndDigits(title).length >= 10 && listDocuments(references).some(file => keepLettersAndDigits(file).includes(keepLettersAndDigits(title))) ? title : null;
}
// Each bracketed citation in an answer, e.g. "(WEGCODE147_…_en, Art. 11 §3, 5°, p. 16)"; a bare "(p. 17)" cites the document before it.
export function findCitations(answer: string, references: unknown): Citation[] {
  const found: Citation[] = [];
  let last: string | null = null;
  for (const [, inside] of answer.matchAll(/\(([^()]+)\)/g)) {
    const pages = [...new Set([...inside.matchAll(PAGES)].map(m => m[1].replace(/\s+/g, '')))];
    const namedArticles = findArticles(inside);
    if (!pages.length && !namedArticles.length) continue;
    const source = inside.split(',').map(part => findDocument(part.trim(), references)).find(Boolean);
    if (source) last = source;
    const citation = { document: last, article: namedArticles.join('; ') || null, pages, retrieved: last ? wasRetrieved(last, references) : null };
    if (!found.some(c => JSON.stringify(c) === JSON.stringify(citation))) found.push(citation);
  }
  return found;
}
export const formatCitation = (c: Citation) => [c.document ?? 'document not named', c.article ?? 'no article',
  c.pages.length ? `p. ${c.pages.join(', ')}` : 'no page', ...(c.retrieved === false ? ['not among the retrieved documents'] : [])].join(' · ');
const isSameArticle = (a: string, b: string) => a === b || a.startsWith(`${b}§`) || b.startsWith(`${a}§`);
// Where a rule that may apply was cited: the citations of its article in the legal answer it links to.
export function findSources(item: TraceData, events: StreamEvent[]): Citation[] {
  if (!item.source) return [];
  const answer = events.map(getData).findLast(d => d.answer && !d.error && buildTurnKey(d) === buildTurnKey(item.source));
  if (!answer) return [];
  const wantedArticles = findArticles(toText(item.article)).map(buildArticleKey);
  return findCitations(toText(answer.answer), answer.references)
    .filter(c => findArticles(c.article ?? '').map(buildArticleKey).some(k => wantedArticles.some(w => isSameArticle(k, w))));
}
export type BasisRow = { title: string; text: string; lines: string[] };
export type ProcessEntry = StreamEvent & { last_sequence?: number; last_elapsed?: number; count: number };

export function buildProcessEntries(events: StreamEvent[]): ProcessEntry[] {
  const entries: ProcessEntry[] = [];
  for (const event of events) {
    const data = getData(event);
    const last = entries.at(-1);
    // Join adjacent text deltas for readability; the Raw events tab preserves every boundary.
    if (last && ['thinking', 'text', 'writing'].includes(event.type) && last.type === event.type &&
      last.data?.field === data.field && last.data?.index === data.index && typeof data.text === 'string') {
      last.data = { ...last.data, text: (last.data?.text ?? '') + data.text };
      last.last_sequence = event.sequence; last.last_elapsed = event.elapsed_seconds; last.count++;
    } else entries.push({ ...event, data: { ...data }, count: 1, last_sequence: event.sequence, last_elapsed: event.elapsed_seconds });
  }
  return entries;
}

export function buildTrace(events: StreamEvent[]) {
  const questions = new Map<string, TraceData>();
  const answers = new Map<string, TraceData>();
  let review: TraceData | null = null;
  let facts: TraceData[] | null = null;
  for (const event of events) {
    const data = getData(event);
    if (event.type === 'question') questions.set(buildTurnKey(data), data);
    if (event.type === 'answer' && !data.error) answers.set(buildTurnKey(data), data);
    if (event.type === 'review') review = data.review ?? null;
    if (event.type === 'facts') facts = toObjectList(data.facts);
  }
  const legal = toObjectList(review?.legal_candidates);
  const keptArticles = new Set(findArticles(legal.map(c => `${c.article ?? ''} ${c.source_as_cited ?? ''} ${c.rule ?? ''}`).join(' ')).map(buildArticleKey));
  const citations: CitationRow[] = [...answers].map(([key, answer]) => {
    const namedArticles = findArticles(toText(answer.answer));
    return { turn: formatTurnName(answer), goal: toText(answer.goal || questions.get(key)?.goal), articles: namedArticles, carried: namedArticles.filter(a => keptArticles.has(buildArticleKey(a))), documents: listDocuments(answer.references), cited: findCitations(toText(answer.answer), answer.references) };
  });
  const factsById = new Map((facts ?? []).map(f => [f.id, f]));
  const basis: BasisRow[] = [];
  const addBasisRow = (title: string, description: unknown, item: TraceData) => {
    const lines: string[] = [];
    for (const id of item.tracking_facts ?? []) {
      const fact = factsById.get(id);
      lines.push(fact ? `${id} · ${fact.group}: ${fact.statement}` : `${id} · no such tracking fact`);
    }
    if (item.picture) lines.push('Uses the evidence picture.');
    const source = item.source;
    const answer = source ? answers.get(buildTurnKey(source)) : undefined;
    const answerText = toText(answer?.answer);
    if (source) {
      lines.push(`Legal source: ${formatTurnName(source)}${answer ? '' : ' · answer missing'}`);
      if ('quote' in item) lines.push(item.quote ? `Quote: “${item.quote}” · ${normaliseText(answerText).includes(normaliseText(toText(item.quote))) ? 'found in the answer' : 'not found in the answer'}` : 'No legal quote provided.');
      lines.push(`Articles in this answer: ${findArticles(answerText).join(', ') || 'none'}`);
    }
    if ('article' in item) {
      const namedArticles = new Set(findArticles(answerText).map(buildArticleKey));
      const cited = findArticles(toText(item.article));
      lines.push(item.article ? `Article: ${item.article} · ${cited.length && cited.every(a => namedArticles.has(buildArticleKey(a))) ? 'named in the linked answer' : 'not named in the linked answer'}` : 'No article provided.');
    }
    if ('source_as_cited' in item) {
      const cited = toText(item.source_as_cited);
      lines.push(`Source as cited: “${cited}” · ${cited && answer && normaliseText(answerText).includes(normaliseText(cited)) ? 'found in the answer' : 'not found in the answer'}`);
      if (answer) lines.push(`Retrieved documents: ${listDocuments(answer.references).join(', ') || 'none'}`);
    }
    if (!lines.length) lines.push('No supporting evidence linked.');
    basis.push({ title, text: toText(description), lines });
  };
  if (review?.flag_check) addBasisRow(`Flag check · ${review.flag_check.status}`, review.flag_check.seen, review.flag_check);
  toObjectList(review?.clerk_recommendation?.justification).forEach((point, i) => addBasisRow(`Clerk basis ${i + 1}`, point.point, point));
  for (const [title, key] of [['Driver', 'driver_recommendations'], ['Site', 'site_recommendations']]) {
    for (const item of toObjectList(review?.[key])) {
      const points = toObjectList(item.justification);
      if (points.length) points.forEach(point => addBasisRow(title, `${item.text} — ${point.point}`, point));
      else addBasisRow(title, item.text, item);
    }
  }
  legal.forEach(item => addBasisRow('Candidate rule', item.rule, item));
  // The university chats the legal answers came from: one per review, one per violation chat.
  const legalChats = [...new Set([...answers.values()].map(a => toText(a.chat_id)).filter(Boolean))];
  return { citations, basis, facts, review, legalChats, process: buildProcessEntries(events) };
}

const escapeCell = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
export function buildTraceReport(name: string, events: StreamEvent[]) {
  const trace = buildTrace(events);
  const parts = [`# Debug trace · ${name}`, `Events: ${events.length}`, ...(trace.legalChats.length ? [`Legal source chat: ${trace.legalChats.join(', ')}`] : []), '## Citations per legal turn',
    '| Turn | Goal | Cited: document · article · page | Carried into review | Documents retrieved |', '|---|---|---|---|---|',
    ...trace.citations.map(row => `| ${[row.turn, row.goal, row.cited.map(formatCitation).join('; ') || 'none', row.carried.join(', ') || '—', row.documents.join(', ') || 'none'].map(escapeCell).join(' | ')} |`),
    '## What each point rests on', ...trace.basis.map(row => `### ${row.title}\n\n${row.text}\n\n${row.lines.map(line => `- ${line}`).join('\n')}`),
    '## Tracking facts', ...(trace.facts ?? []).map(f => `- ${f.id} · ${f.group}: ${f.statement}`), '## Complete process'];
  for (const event of trace.process) {
    // Fence longer than any backtick run in a payload, preserving arbitrary text safely.
    const json = JSON.stringify(event.data, null, 2);
    const fence = '`'.repeat(Math.max(3, ...[...json.matchAll(/`+/g)].map(m => m[0].length + 1)));
    parts.push(`### ${event.sequence ?? '—'}${event.last_sequence !== event.sequence ? `–${event.last_sequence}` : ''} · ${event.type} · ${event.elapsed_seconds ?? 0}s\n\n${fence}json\n${json}\n${fence}`);
  }
  return parts.join('\n\n') + '\n';
}
