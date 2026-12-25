import { z } from 'zod';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserFacingError } from '@/lib/errors';
import { toActionError } from '@/lib/result';
import { SeverityOverrideError } from '@/lib/severity';
import { AssessmentArchived } from '@/lib/services/assessments';
import { FindingTypeOutOfScope } from '@/lib/services/findings';
import { ActivityInUse, InvalidActivitySelection } from '@/lib/services/project-config';
import { UploadRejected } from '@/lib/uploads';
import { MissingRequiredVariables } from '@/lib/validation/template-variables';

/** Narrows the envelope so the assertions below can read `error` and `fieldErrors`. */
function failure(result: ReturnType<typeof toActionError>) {
  if (result.ok) throw new Error('expected a failure envelope');
  return result;
}

describe('toActionError', () => {
  afterEach(() => vi.restoreAllMocks());

  it('surfaces a UserFacingError verbatim, without logging it', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = failure(toActionError(new UserFacingError('This project is archived.'), 'test'));
    expect(result.error).toBe('This project is archived.');
    expect(result.fieldErrors).toBeUndefined();
    expect(log).not.toHaveBeenCalled();
  });

  it('attaches a field-scoped refusal to its field', () => {
    const result = failure(toActionError(new SeverityOverrideError('CRITICAL', 'LOW'), 'test'));
    expect(result.fieldErrors).toEqual({ severityOverrideReason: [result.error] });
  });

  it('treats every service refusal as user-facing', () => {
    // These used to be recognised by name from a string list, so a rename silently
    // downgraded the message to the generic one. The class hierarchy is the contract now.
    const refusals = [
      new AssessmentArchived('id'),
      new FindingTypeOutOfScope('PENTEST', ['THREAT_MODEL']),
      new ActivityInUse(['PENTEST']),
      new InvalidActivitySelection('Select at least one activity'),
      new MissingRequiredVariables(['target']),
      new UploadRejected('File is too large', 'TOO_LARGE'),
    ];
    for (const refusal of refusals) {
      expect(refusal).toBeInstanceOf(UserFacingError);
      expect(failure(toActionError(refusal, 'test')).error).toBe(refusal.message);
    }
  });

  it('logs an unexpected error and hides its message', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const internal = new Error('relation "findings" does not exist');
    const result = failure(toActionError(internal, 'updateFinding'));
    expect(result.error).toContain('Something went wrong');
    expect(result.error).not.toContain('relation');
    expect(log).toHaveBeenCalledWith('[updateFinding]', internal);
  });

  it('maps validation issues to their field paths', () => {
    const parsed = z
      .object({ title: z.string().min(1), nested: z.object({ n: z.number() }) })
      .safeParse({ title: '', nested: { n: 'x' } });
    if (parsed.success) throw new Error('expected validation to fail');

    const result = failure(toActionError(parsed.error, 'test'));
    expect(result.error).toBe('Validation failed');
    expect(Object.keys(result.fieldErrors ?? {})).toEqual(['title', 'nested.n']);
  });
});
