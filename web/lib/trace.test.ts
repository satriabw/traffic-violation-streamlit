import { describe, expect, it } from 'vitest';
import { findArticles, buildArticleKey, buildTrace, formatCitation, findCitations, buildProcessEntries, findSources, buildTraceReport } from './trace';
import type { StreamEvent } from './types';
const events: StreamEvent[] = [
  { sequence: 0, type: 'facts', data: { facts: [{ id: 'veh1', group: 'vehicle', statement: 'Speed was 5 m/s.' }] } },
  { sequence: 1, type: 'question', data: { tool: 'law', turn: 1, goal: 'driver', question: 'Which rule?' } },
  { sequence: 2, elapsed_seconds: 4, type: 'answer', data: { tool: 'law', turn: 1, answer: 'Article 11 §3, 5° requires yielding. Art. 40.4.1 also applies.', references: ['WEGCODE.pdf (part: 1)', 'WEGCODE.pdf (part: 2)'] } },
  { sequence: 3, type: 'review', data: { review: {
    clerk_recommendation: { justification: [{ point: 'Check the crossing.', tracking_facts: ['veh1', 'missing'], picture: true, source: { tool: 'law', turn: 1 }, quote: 'requires yielding' }] },
    legal_candidates: [{ rule: 'Yield', article: 'Art. 11, §3, 5°', source_as_cited: 'requires yielding', source: { tool: 'law', turn: 1 } }],
  } } },
];
describe('detailed review trace', () => {
  it('normalizes equivalent article citations without treating different articles as equivalent', () => {
    expect(findArticles('Art. 40.4.1 and Article 11, §3, 5°; Art. 40.4.1')).toEqual(['Art. 40.4.1', 'Article 11, §3, 5°']);
    expect(buildArticleKey('Art. 11, §3, 5°')).toBe(buildArticleKey('Article 11 §3, 5°'));
    expect(buildArticleKey('Article 11')).not.toBe(buildArticleKey('Art. 12'));
  });
  it('links legal turns to their question goal, retained articles and unique documents', () => {
    const trace = buildTrace(events);
    expect(trace.citations[0]).toMatchObject({ turn: 'law · turn 1', goal: 'driver', articles: ['Article 11 §3, 5°', 'Art. 40.4.1'], carried: ['Article 11 §3, 5°'], documents: ['WEGCODE.pdf'] });
    expect(trace.basis[0].lines).toContain('veh1 · vehicle: Speed was 5 m/s.');
    expect(trace.basis[0].lines).toContain('missing · no such tracking fact');
    expect(trace.basis[0].lines.join('\n')).toContain('found in the answer');
    expect(trace.basis[1].lines.join('\n')).toContain('named in the linked answer');
  });
  it('reads each bracketed citation as document, article and pages, and says whether that document was retrieved', () => {
    const answer = 'Yield. (WEGCODE147_Priority_Trafficrules_2024005817_en, Art. 11 §3, 5°, p. 16) Lights (p. 17). ' +
      'Design (Vademecum Safe Roads – Intersections, “Turning motorist”, pp. 44–45, p. 190). Fine (WEGCODE149_Enforcement, pt. 12 referring to Art. 19.3.3°, p. 7) (see below). ' +
      'Turn (Art. 19, § 3, 4°, WEGCODE147_Priority_Trafficrules_2024005817_en.pdf, p. 20) (combination of above, Art. 11 §1, p. 30)';
    const references = ['WEGCODE147_Priority_Trafficrules_2024005817_en.pdf (part: Vias Institute, 85.4%)', 'VMC018_Vademecum_SafeRoads_Intersections_EN.pdf (part: 126, 85.0%)'];
    expect(findCitations(answer, references)).toEqual([
      { document: 'WEGCODE147_Priority_Trafficrules_2024005817_en', article: 'Art. 11 §3, 5°', pages: ['16'], retrieved: true },
      { document: 'WEGCODE147_Priority_Trafficrules_2024005817_en', article: null, pages: ['17'], retrieved: true },
      { document: 'Vademecum Safe Roads – Intersections', article: null, pages: ['44–45', '190'], retrieved: true },
      { document: 'WEGCODE149_Enforcement', article: 'Art. 19.3.3', pages: ['7'], retrieved: false },
      { document: 'WEGCODE147_Priority_Trafficrules_2024005817_en', article: 'Art. 19, § 3, 4°', pages: ['20'], retrieved: true },
      { document: 'WEGCODE147_Priority_Trafficrules_2024005817_en', article: 'Art. 11 §1', pages: ['30'], retrieved: true },
    ]);
    expect(findCitations('(Art. 12.5, p. 23, p. 23)', references)).toEqual([{ document: null, article: 'Art. 12.5', pages: ['23'], retrieved: null }]);
    expect(formatCitation(findCitations('(Art. 12.5, p. 23)', references)[0])).toBe('document not named · Art. 12.5 · p. 23');
    expect(formatCitation({ document: 'X12_a', article: null, pages: [], retrieved: false })).toBe('X12_a · no article · no page · not among the retrieved documents');
  });
  it('finds where a rule that may apply was cited: the linked answer\'s citations of the same article', () => {
    const clone = structuredClone(events);
    clone[2].data.answer = 'Yield (WEGCODE147_x_en, Art. 11 §3, 5°, p. 16). Lights (WEGCODE147_x_en, Art. 40.4.1, p. 30).';
    clone[2].data.references = ['WEGCODE147_x_en.pdf (part: 1)'];
    const candidate = clone[3].data.review.legal_candidates[0];
    expect(findSources(candidate, clone)).toEqual([{ document: 'WEGCODE147_x_en', article: 'Art. 11 §3, 5°', pages: ['16'], retrieved: true }]);
    expect(findSources({ ...candidate, article: 'Art. 11' }, clone)).toHaveLength(1);
    expect(findSources({ ...candidate, article: 'Art. 1' }, clone)).toEqual([]);
    expect(findSources({ ...candidate, source: { tool: 'another', turn: 1 } }, clone)).toEqual([]);
    expect(buildTrace(events).citations[0].cited).toEqual([]);
  });
  it('lists the university chats the legal answers came from', () => {
    const answer = (turn: number, chat_id: string) => ({ sequence: turn, type: 'answer', data: { tool: 'law', turn, answer: 'Yield.', chat_id } });
    const trace: StreamEvent[] = [answer(1, 'c-1'), answer(2, 'c-1'), answer(3, 'c-2')];
    expect(buildTrace(trace).legalChats).toEqual(['c-1', 'c-2']);
    expect(buildTraceReport('x', trace)).toContain('Legal source chat: c-1, c-2');
  });
  it('does not falsely validate quotes or citations from another tool', () => {
    const clone = structuredClone(events);
    clone[3].data.review.legal_candidates[0].source.tool = 'another';
    const point = buildTrace(clone).basis[1];
    expect(point.lines.join('\n')).toContain('answer missing');
    expect(point.lines.join('\n')).toContain('not found in the answer');
    expect(point.lines.join('\n')).toContain('not named in the linked answer');
  });
  it('groups consecutive text deltas without truncating text or merging separate fields', () => {
    const text = 'Full text '.repeat(300);
    const input: StreamEvent[] = [{ sequence: 1, type: 'thinking', data: { text } }, { sequence: 2, type: 'thinking', data: { text: 'end' } }, { sequence: 3, type: 'writing', data: { field: 'summary', text: 'summary' } }, { sequence: 4, type: 'writing', data: { field: 'rule', text: 'rule' } }];
    const result = buildProcessEntries(input);
    expect(result).toHaveLength(3); expect(result[0].data.text).toBe(text + 'end');
    expect(result[0].count).toBe(2); expect(result[0].last_sequence).toBe(2);
    expect(input[0].data.text).toBe(text);
    const report = buildTraceReport('test', input);
    expect(report).toContain(text + 'end'); expect(report).toContain('summary'); expect(report).toContain('rule');
  });
  it('preserves unknown event fields, usage and failures in the downloadable report', () => {
    const report = buildTraceReport('sample', [...events, { sequence: 4, type: 'turn', data: { model: 'm', usage: { input: 123, output: 45 }, request_id: 'request-abc' } }, { sequence: 5, type: 'error', data: { message: 'failed ``` safely' } }]);
    expect(report).toContain('request-abc'); expect(report).toContain('123'); expect(report).toContain('failed ``` safely'); expect(report).toContain('````json');
    expect(report).toContain('What each point rests on'); expect(report).toContain('Tracking facts');
  });
});
