// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FindingEditor } from '@/components/workspace/finding-editor';
import { updateFindingAction } from '@/lib/actions/findings';
import { emptyCustomFields } from '@/lib/validation/custom-fields';
import type { Finding } from '@/db/schema';

vi.mock('@/lib/actions/findings', () => ({
  updateFindingAction: vi.fn(),
  deleteFindingAction: vi.fn(),
}));
// Each child pulls in a heavy dependency (the Markdown editor, the dialog system) that
// has nothing to do with the save cycle under test.
vi.mock('@/components/workspace/markdown-editor', () => ({ MarkdownEditor: () => null }));
vi.mock('@/components/workspace/evidence-panel', () => ({ EvidencePanel: () => null }));
vi.mock('@/components/workspace/cvss-calculator-dialog', () => ({
  CvssCalculatorDialog: () => null,
}));
vi.mock('@/components/workspace/retest-panel', () => ({ RetestPanel: () => null }));
vi.mock('@/components/workspace/save-as-template-dialog', () => ({
  SaveAsTemplateDialog: () => null,
}));

const AUTOSAVE_DELAY_MS = 1500;

const SAVED = {
  ok: true as const,
  data: {
    severity: 'MEDIUM',
    severityRank: 3,
    cvssScore: null,
    severityOverridden: false,
    updatedAt: '2026-09-01T10:00:00.000Z',
  },
};

type SaveResult = Awaited<ReturnType<typeof updateFindingAction>>;

/** A promise the test resolves by hand, standing in for a request still on the wire. */
function inFlight() {
  let resolve: (value: SaveResult) => void = () => undefined;
  const promise = new Promise<SaveResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function makeFinding(): Finding {
  const now = new Date('2026-09-01T09:00:00Z');
  return {
    id: '00000000-0000-4000-8000-000000000001',
    assessmentId: '00000000-0000-4000-8000-000000000002',
    ref: 'PT-001',
    type: 'PENTEST',
    title: 'Reflected XSS',
    severity: 'MEDIUM',
    severityRank: 3,
    status: 'DRAFT',
    owner: null,
    description: '',
    impact: '',
    remediation: '',
    cweId: null,
    cvssVector: null,
    cvssScore: null,
    cvssVersion: null,
    severityOverridden: false,
    severityOverrideReason: null,
    references: [],
    customFields: emptyCustomFields('PENTEST'),
    discoveredAt: null,
    remediatedAt: null,
    retestOutcome: 'NOT_RETESTED',
    retestAt: null,
    retestNotes: null,
    sourceTemplateId: null,
    sortOrder: 0,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    searchVector: '',
  };
}

const update = vi.mocked(updateFindingAction);

function typeTitle(value: string) {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value } });
}

async function elapse(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

describe('finding editor autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    update.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('debounces edits into one save and reports it', async () => {
    update.mockResolvedValueOnce(SAVED);
    render(<FindingEditor finding={makeFinding()} evidence={[]} scopeTypes={['PENTEST']} />);

    typeTitle('Reflected XSS in');
    typeTitle('Reflected XSS in search');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(update).not.toHaveBeenCalled();

    await elapse(AUTOSAVE_DELAY_MS);

    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]?.[0]).toMatchObject({ title: 'Reflected XSS in search' });
    expect(screen.getByText(/^Saved at/)).toBeTruthy();
  });

  it('does not report "saved" when the draft changed while the save was in flight', async () => {
    // The data-loss bug this guards: the settling request used to flip the state to
    // "saved", whose effect cleanup cancelled the pending save of the newer keystrokes.
    const first = inFlight();
    update.mockReturnValueOnce(first.promise).mockResolvedValueOnce(SAVED);
    render(<FindingEditor finding={makeFinding()} evidence={[]} scopeTypes={['PENTEST']} />);

    typeTitle('Reflected XSS in search');
    await elapse(AUTOSAVE_DELAY_MS);
    expect(update).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saving…')).toBeTruthy();

    // The assessor keeps typing while the request is open.
    typeTitle('Reflected XSS in search results');

    await act(async () => {
      first.resolve(SAVED);
    });

    // The first save landed, but it did not carry the newest text.
    expect(screen.queryByText(/^Saved/)).toBeNull();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    await elapse(AUTOSAVE_DELAY_MS);

    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[1]?.[0]).toMatchObject({ title: 'Reflected XSS in search results' });
    expect(screen.getByText(/^Saved at/)).toBeTruthy();
  });

  it('shows a refused save beside the finding rather than pretending it saved', async () => {
    update.mockResolvedValueOnce({
      ok: false,
      error: 'This project is archived. Reopen it before making changes.',
    });
    render(<FindingEditor finding={makeFinding()} evidence={[]} scopeTypes={['PENTEST']} />);

    typeTitle('Edited after archiving');
    await elapse(AUTOSAVE_DELAY_MS);

    expect(screen.getByText('Not saved')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('archived');
  });

  it('never saves when read-only', async () => {
    render(<FindingEditor finding={makeFinding()} evidence={[]} scopeTypes={['PENTEST']} readOnly />);

    typeTitle('Should be ignored');
    await elapse(AUTOSAVE_DELAY_MS * 2);

    expect(update).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Title')).toHaveProperty('value', 'Reflected XSS');
  });
});
