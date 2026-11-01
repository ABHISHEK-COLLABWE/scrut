/**
 * The boundary between the operator log and the user transcript.
 *
 * The pipeline runs third-party code paths (zip extraction, scanners, model
 * calls) whose error text can carry server paths, signed storage URLs and
 * stack fragments. That text used to ride straight into `scan.error` and the
 * live transcript — surfaces the scan's owner and the analyst panel read.
 *
 * The rule this module enforces: a failure with something the OWNER can act on
 * is thrown as a `UserSafeError` carrying an authored, user-safe line; every
 * other failure degrades to one canned line here. The raw diagnosis always
 * goes to `console.*`, which only the operator sees.
 */
export class UserSafeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserSafeError";
  }
}

/** The honest default when nobody wrote a user-facing line for the failure. */
export const GENERIC_FAILURE_LINE =
  "The run failed unexpectedly — start the scan again.";

/**
 * The transcript-safe rendering of any thrown value: authored lines pass
 * through verbatim, everything else is the canned line. Never log or persist
 * the raw message besides the console.
 */
export function userSafeFailureLine(err: unknown): string {
  if (err instanceof UserSafeError) return err.message;
  return GENERIC_FAILURE_LINE;
}
