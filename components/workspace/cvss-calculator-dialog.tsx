'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Calculator, Check, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { SeverityBadge } from '@/components/severity-badge';
import { scoreCvss, type CvssVersion } from '@/lib/severity';
import {
  buildVector,
  defaultSelection,
  metricsFor,
  parseVector,
  plainAnswer,
} from '@/lib/validation/cvss-metrics';
import { cn } from '@/lib/utils';

/**
 * Guided CVSS calculator: asks one plain-language question at a time and derives the
 * vector from the answers, so an assessor never has to remember that "sandbox escape"
 * is `S:C`.
 *
 * The score is always computed by `scoreCvss` — the same function the server uses when
 * saving — rather than being reimplemented here. A calculator that disagreed with the
 * stored score would be worse than no calculator.
 */
export function CvssCalculatorDialog({
  vector,
  onApply,
  disabled,
}: {
  vector: string | null;
  onApply: (vector: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState<CvssVersion>('3.1');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [step, setStep] = useState(0);
  /** Metrics in the finding's stored vector that the calculator cannot carry over. */
  const [dropped, setDropped] = useState<string[]>([]);

  const metrics = metricsFor(version);
  const total = metrics.length;
  const reviewing = step >= total;
  const current = metrics[step];

  const answeredCount = metrics.filter((metric) => answers[metric.code]).length;
  const complete = answeredCount === total;

  // Provisional while incomplete: unanswered metrics fall back to their lowest-impact
  // value so the score moves as questions are answered.
  const draftVector = buildVector(version, { ...defaultSelection(version), ...answers });
  const scored = useMemo(() => scoreCvss(draftVector), [draftVector]);

  /** Load the finding's existing vector, or start clean. */
  function reset(nextVersion?: CvssVersion) {
    const parsed = parseVector(vector);
    // Whatever path we take, applying replaces the stored vector, so anything it carried
    // beyond the Base metrics is lost either way.
    setDropped(parsed?.dropped ?? []);
    if (nextVersion) {
      setVersion(nextVersion);
      setAnswers({});
      setStep(0);
      return;
    }
    if (parsed) {
      setVersion(parsed.version);
      setAnswers(parsed.selection);
      // An existing vector is already complete, so open on the review step.
      setStep(metricsFor(parsed.version).length);
    } else {
      setVersion('3.1');
      setAnswers({});
      setStep(0);
    }
  }

  function answer(code: string, value: string) {
    setAnswers((current) => ({ ...current, [code]: value }));
    // Advance automatically: the answer is the click, so a separate Next press is a
    // second action for the same decision.
    setStep((position) => Math.min(position + 1, total));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger
        render={<Button type="button" variant="outline" size="sm" disabled={disabled} />}
      >
        <Calculator className="mr-1.5 size-4" />
        Calculator
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>CVSS calculator</DialogTitle>
          <DialogDescription>
            Answer the questions and the vector is derived for you. The score comes from
            the same scorer used when the finding is saved.
          </DialogDescription>
        </DialogHeader>

        {/* Running score — visible at every step, not just at the end. */}
        <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-4 py-3">
          <span className="text-3xl font-semibold tabular-nums">
            {scored ? scored.score.toFixed(1) : '—'}
          </span>
          {scored && <SeverityBadge severity={scored.severity} />}
          <span className="ml-auto text-xs text-muted-foreground">
            {complete ? 'All questions answered' : `${answeredCount} of ${total} answered`}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Version</span>
          {(['3.1', '4.0'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => reset(option)}
              aria-pressed={version === option}
              className={cn(
                'rounded border px-2 py-1',
                version === option ? 'border-primary bg-accent font-medium' : 'text-muted-foreground',
              )}
            >
              CVSS {option}
            </button>
          ))}
          <span className="ml-auto text-muted-foreground">
            Changing version restarts the questions
          </span>
        </div>

        {reviewing ? (
          <div className="space-y-3">
            <h3 className="text-sm font-medium">Review</h3>
            <ul className="divide-y rounded-md border text-sm">
              {metrics.map((metric, index) => (
                <li key={metric.code} className="flex items-start gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted-foreground">
                      {metric.question}
                    </span>
                    <span className="block">
                      {plainAnswer(metric, answers[metric.code]) ?? (
                        <em className="text-amber-700">Not answered</em>
                      )}
                    </span>
                  </span>
                  <code className="shrink-0 text-[11px] text-muted-foreground">
                    {metric.code}:{answers[metric.code] ?? '?'}
                  </code>
                  <button
                    type="button"
                    className="shrink-0 text-xs underline text-muted-foreground hover:text-foreground"
                    onClick={() => setStep(index)}
                  >
                    Change
                  </button>
                </li>
              ))}
            </ul>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Resulting vector</p>
              <code className="block break-all rounded bg-muted px-3 py-2 font-mono text-xs">
                {draftVector}
              </code>
            </div>
            {dropped.length > 0 && (
              <p
                role="note"
                className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
              >
                The stored vector also carries{' '}
                <code className="font-mono">{dropped.join(' ')}</code>. The calculator
                models Base metrics only, so using this vector removes them — the score
                shown here is the Base score and may differ from the one currently saved.
              </p>
            )}
          </div>
        ) : current ? (
          <fieldset className="space-y-3">
            <legend className="sr-only">{current.question}</legend>
            <div className="flex items-baseline gap-2">
              <span className="text-xs text-muted-foreground">
                Question {step + 1} of {total}
              </span>
              <span className="text-xs text-muted-foreground">· {current.label}</span>
            </div>
            <p className="text-base font-medium">{current.question}</p>

            <div className="space-y-2">
              {current.options.map((option) => {
                const selected = answers[current.code] === option.code;
                return (
                  <label
                    key={option.code}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 text-sm',
                      selected ? 'border-primary bg-accent' : 'border-input hover:bg-accent/50',
                    )}
                  >
                    <input
                      type="radio"
                      name={`cvss-${current.code}`}
                      className="mt-0.5 size-4"
                      checked={selected}
                      onChange={() => answer(current.code, option.code)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block">{option.plain}</span>
                      {option.hint && (
                        <span className="block text-xs text-muted-foreground">{option.hint}</span>
                      )}
                    </span>
                    <code className="shrink-0 text-[11px] text-muted-foreground">
                      {option.label}
                    </code>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        <DialogFooter className="flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => reset(version)}
            disabled={answeredCount === 0}
          >
            <RotateCcw className="mr-1.5 size-4" />
            Start over
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setStep((position) => Math.max(position - 1, 0))}
            disabled={step === 0}
          >
            <ArrowLeft className="mr-1.5 size-4" />
            Back
          </Button>
          {!reviewing && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setStep((position) => Math.min(position + 1, total))}
              disabled={!answers[current?.code ?? '']}
            >
              Next
              <ArrowRight className="ml-1.5 size-4" />
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={!complete || !scored}
            title={complete ? undefined : 'Answer every question first'}
            onClick={() => {
              onApply(draftVector);
              setOpen(false);
            }}
          >
            <Check className="mr-1.5 size-4" />
            Use this vector
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
