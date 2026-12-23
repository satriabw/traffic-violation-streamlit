import { formatTotals, type Progress } from '@/lib/progress';
import { Markdown } from '@/components/markdown';

export function ProgressSteps({ progress }: { progress: Progress }) {
  return <div className="space-y-3 text-sm">
    <p className="text-muted-foreground">{progress.elapsed.toFixed(0)}s in{progress.budget?.limit ? ` · legal source ${progress.budget.used ?? 0} of ${progress.budget.limit} questions` : ''}</p>
    <ul className="list-disc space-y-1 pl-5">{progress.timeline.slice(-14).map((line, index) => <li key={index}>{line.slice(-600)}</li>)}</ul>
    {Object.keys(progress.questions).length > 0 && <div><h4 className="font-medium">What it is unsure about</h4>{Object.values(progress.questions).map(question => <p key={question.id}>{question.status} · {question.question} · {question.goal}</p>)}</div>}
    {progress.text && <Markdown text={progress.text} />}
    {!progress.review && Object.keys(progress.writing).length > 0 && <div><h4 className="font-medium">Writing the review</h4>{Object.entries(progress.writing).map(([key, text]) => <Markdown key={key} text={text} />)}</div>}
    {progress.error && <p role="alert">{progress.error}</p>}
    {progress.done && <p className="text-muted-foreground">{formatTotals(progress)}</p>}
  </div>;
}
