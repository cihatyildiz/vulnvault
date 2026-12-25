/**
 * An expected refusal whose message is written for the assessor and safe to show verbatim:
 * "this project is archived", "that activity still has findings". Anything that does
 * *not* extend this class is treated as a bug — logged server-side and reported to the
 * UI as a generic failure, so an internal message never reaches the screen by accident.
 *
 * `toActionError` used to recognise these by matching `error.name` against a string list,
 * which meant renaming a class silently downgraded its message to "Something went wrong".
 * Subclassing makes the contract checkable by the compiler instead.
 */
export class UserFacingError extends Error {
  /**
   * When the refusal belongs to one form field, name it so the UI can render the message
   * beside that field rather than at the top of the form.
   */
  readonly field?: string;

  constructor(message: string, options?: { field?: string; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'UserFacingError';
    this.field = options?.field;
  }
}
