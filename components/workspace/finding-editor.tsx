'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EnumSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MarkdownEditor } from './markdown-editor';
import { CustomFieldsForm } from './custom-fields';
import { FindingTypeSelect } from './finding-type-select';
import { EvidencePanel } from './evidence-panel';
import { CvssCalculatorDialog } from './cvss-calculator-dialog';
import { RetestPanel } from './retest-panel';
import { SaveAsTemplateDialog } from './save-as-template-dialog';
import { SeverityBadge } from '@/components/severity-badge';
import { deleteFindingAction, updateFindingAction } from '@/lib/actions/findings';
import { FINDING_STATUSES, SEVERITIES } from '@/db/schema/enums';
import { scoreCvss } from '@/lib/severity';
import {
  emptyCustomFields,
  parseCustomFieldsSafe,
  shapeForActivity,
  type FindingCustomFields,
} from '@/lib/validation/custom-fields';
import type { AssessmentType } from '@/db/schema/enums';
import type { EvidenceAttachment, Finding } from '@/db/schema';

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

const AUTOSAVE_DELAY_MS = 1500;

interface Props {
  finding: Finding;
  evidence: EvidenceAttachment[];
  /** The project's selected activities, so the finding's type can be changed within them. */
  scopeTypes: AssessmentType[];
  /** Archived projects are closed to edits; the server enforces it too. */
  readOnly?: boolean;
}

/** The editable projection of a finding row. Nullable columns become empty strings. */
function draftFrom(finding: Finding) {
  return {
    title: finding.title,
    severity: finding.severity,
    status: finding.status,
    owner: finding.owner ?? '',
    cweId: finding.cweId ?? '',
    cvssVector: finding.cvssVector ?? '',
    severityOverrideReason: finding.severityOverrideReason ?? '',
    description: finding.description,
    impact: finding.impact,
    remediation: finding.remediation,
    customFields: parseCustomFieldsSafe(finding.type, finding.customFields).data,
  };
}

type Draft = ReturnType<typeof draftFrom>;

/**
 * The parent renders this with `key={finding.id}`, so selecting a different finding
 * remounts the editor and the draft is initialised once per finding — there is no
 * prop-to-state sync to keep right.
 */
export function FindingEditor({ finding, evidence, scopeTypes, readOnly = false }: Props) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(finding));
  /**
   * The activity type is held here rather than read from the prop on every render.
   * Re-typing is its own immediate write, and remounting the editor to pick up the new
   * prop would throw the assessor back to the Description tab mid-edit.
   */
  const [type, setType] = useState<AssessmentType>(finding.type);
  const [state, setState] = useState<SaveState>('saved');
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  /**
   * Incremented on every edit. The save handler captures the revision it is persisting
   * so it can tell whether the user typed again while the request was in flight.
   */
  const revision = useRef(0);

  const save = useCallback(async () => {
    const attempted = revision.current;
    setState('saving');
    const result = await updateFindingAction({
      id: finding.id,
      title: draft.title,
      severity: draft.severity,
      status: draft.status,
      owner: draft.owner || null,
      cweId: draft.cweId || null,
      cvssVector: draft.cvssVector || null,
      severityOverrideReason: draft.severityOverrideReason || null,
      description: draft.description,
      impact: draft.impact,
      remediation: draft.remediation,
      customFields: draft.customFields,
    });

    if (!result.ok) {
      setState('error');
      setError(result.error);
      return;
    }
    setError(null);
    setSavedAt(new Date(result.data.updatedAt).toLocaleTimeString());
    /**
     * Only report "saved" if nothing changed while the request was open. Returning to
     * `dirty` instead re-arms the debounce for the newer draft — otherwise the settling
     * request would flip the state to `saved`, whose effect cleanup cancels the pending
     * save of those newer keystrokes, losing them silently under a "Saved" indicator.
     */
    setState(revision.current === attempted ? 'saved' : 'dirty');
  }, [draft, finding.id]);

  /**
   * Debounced autosave. Losing a half-written finding is the fastest way a tool like
   * this gets abandoned, so there is no explicit save button on the body fields.
   */
  useEffect(() => {
    if (readOnly || state !== 'dirty') return;
    const timer = setTimeout(() => void save(), AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [readOnly, state, save]);

  // Guard against navigating away with unsaved work.
  useEffect(() => {
    if (state === 'saved') return;
    const handler = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [state]);

  function patch<K extends keyof Draft>(key: K, value: Draft[K]) {
    if (readOnly) return;
    revision.current += 1;
    setDraft((current) => ({ ...current, [key]: value }));
    setState('dirty');
  }

  /** Live score of whatever is currently in the vector box. */
  const liveCvss = useMemo(() => scoreCvss(draft.cvssVector), [draft.cvssVector]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b px-4 py-2.5">
        <span className="font-mono text-sm font-semibold">{finding.ref}</span>
        <SeverityBadge severity={draft.severity} />
        {readOnly ? (
          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-900">
            read-only · archived
          </span>
        ) : (
          <SaveIndicator state={state} savedAt={savedAt} />
        )}
        <div className="ml-auto flex items-center gap-2">
          <SaveAsTemplateDialog finding={finding} draft={draft} />
          <Button
            variant="ghost"
            size="sm"
            disabled={readOnly}
            aria-label={`Delete finding ${finding.ref}`}
            title={`Delete finding ${finding.ref}`}
            onClick={async () => {
              if (
                !confirm(
                  `Delete ${finding.ref}? It is removed from the workspace and from every report. ` +
                    `This is a soft delete — the row is retained in the database.`,
                )
              ) {
                return;
              }
              // The action revalidates this route; the list re-renders without the row.
              await deleteFindingAction(finding.id, finding.assessmentId);
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </header>

      {error && (
        <p role="alert" className="mx-4 mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <fieldset
        disabled={readOnly}
        className="flex-1 space-y-4 overflow-y-auto p-4 disabled:opacity-95"
      >
        <div className="space-y-1.5">
          <Label htmlFor="finding-title">Title</Label>
          <Input
            id="finding-title"
            value={draft.title}
            onChange={(event) => patch('title', event.target.value)}
            className="text-base font-medium"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Severity</Label>
            <EnumSelect
              aria-label="Severity"
              value={draft.severity}
              options={SEVERITIES}
              format={(severity) => severity}
              onChange={(severity) => patch('severity', severity)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Status</Label>
            <EnumSelect
              aria-label="Status"
              value={draft.status}
              options={FINDING_STATUSES}
              onChange={(status) => patch('status', status)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs" htmlFor="finding-cwe">
              CWE
            </Label>
            <Input
              id="finding-cwe"
              value={draft.cweId}
              onChange={(event) => patch('cweId', event.target.value)}
              placeholder="CWE-89"
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs" htmlFor="finding-owner">
              Remediation owner
            </Label>
            <Input
              id="finding-owner"
              value={draft.owner}
              onChange={(event) => patch('owner', event.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label className="text-xs" htmlFor="finding-cvss">
              CVSS vector (v3.1 or v4.0)
            </Label>
            <CvssCalculatorDialog
              vector={draft.cvssVector || null}
              disabled={readOnly}
              onApply={(next) => patch('cvssVector', next)}
            />
          </div>
          <Input
            id="finding-cvss"
            value={draft.cvssVector}
            onChange={(event) => patch('cvssVector', event.target.value)}
            placeholder="Use the calculator, or paste a vector"
            className="font-mono text-xs"
          />
          {/* Scored from the draft, not the saved row, so a typo shows up as you type
              rather than silently clearing the score when the finding saves. */}
          {liveCvss ? (
            <p className="text-[11px] text-muted-foreground">
              Scores {liveCvss.score.toFixed(1)} (v{liveCvss.version}) —{' '}
              {liveCvss.severity}
              {liveCvss.severity !== draft.severity &&
                ' · differs from the selected severity, so a reason is required'}
            </p>
          ) : draft.cvssVector.trim() ? (
            <p className="text-[11px] text-amber-700">
              Not a recognised CVSS v3.1 or v4.0 vector — it will be saved without a score.
            </p>
          ) : null}
        </div>

        {(finding.severityOverridden || draft.severityOverrideReason) && (
          <div className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 p-3">
            <Label className="flex items-center gap-1.5 text-xs text-amber-900">
              <AlertTriangle className="size-3.5" />
              Severity override reason
            </Label>
            <Textarea
              rows={2}
              value={draft.severityOverrideReason}
              onChange={(event) => patch('severityOverrideReason', event.target.value)}
              placeholder="Why the recorded severity differs from the derived one."
            />
          </div>
        )}

        <Tabs defaultValue="description">
          <TabsList>
            <TabsTrigger value="description">Description</TabsTrigger>
            <TabsTrigger value="impact">Impact</TabsTrigger>
            <TabsTrigger value="remediation">Remediation</TabsTrigger>
            <TabsTrigger value="attributes">Attributes</TabsTrigger>
            <TabsTrigger value="evidence">Evidence ({evidence.length})</TabsTrigger>
            <TabsTrigger value="retest">
              Retest{finding.retestOutcome !== 'NOT_RETESTED' ? ' ✓' : ''}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="description">
            <MarkdownEditor
              value={draft.description}
              onChange={(next) => patch('description', next)}
              placeholder="What the issue is and how it was confirmed."
            />
          </TabsContent>
          <TabsContent value="impact">
            <MarkdownEditor
              value={draft.impact}
              onChange={(next) => patch('impact', next)}
              placeholder="What an attacker gains, in business terms."
            />
          </TabsContent>
          <TabsContent value="remediation">
            <MarkdownEditor
              value={draft.remediation}
              onChange={(next) => patch('remediation', next)}
              placeholder="Concrete, ordered steps the client can act on."
            />
          </TabsContent>
          <TabsContent value="attributes" className="space-y-3 pt-2">
            <FindingTypeSelect
              findingId={finding.id}
              type={type}
              scopeTypes={scopeTypes}
              disabled={readOnly}
              onRetyped={(next) => {
                /* Mirror what the server just did: keep the attributes when the shape is
                   unchanged, otherwise adopt the new shape's zero value. */
                setType(next);
                setDraft((current) => ({
                  ...current,
                  customFields:
                    shapeForActivity(next) === shapeForActivity(type)
                      ? current.customFields
                      : emptyCustomFields(next),
                }));
              }}
            />
            <CustomFieldsForm
              type={type}
              value={draft.customFields}
              onChange={(next: FindingCustomFields) => patch('customFields', next)}
            />
          </TabsContent>
          <TabsContent value="evidence" className="pt-2">
            <EvidencePanel findingId={finding.id} evidence={evidence} />
          </TabsContent>
          <TabsContent value="retest" className="pt-2">
            <RetestPanel finding={finding} />
          </TabsContent>
        </Tabs>
      </fieldset>
    </div>
  );
}

function SaveIndicator({ state, savedAt }: { state: SaveState; savedAt: string | null }) {
  switch (state) {
    case 'saving':
      return (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Saving…
        </span>
      );
    case 'dirty':
      return <span className="text-xs text-amber-700">Unsaved changes</span>;
    case 'error':
      return <span className="text-xs text-destructive">Not saved</span>;
    default:
      return (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Check className="size-3.5 text-emerald-600" />
          Saved{savedAt ? ` at ${savedAt}` : ''}
        </span>
      );
  }
}
