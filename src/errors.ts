/**
 * Thrown when a tool requests a vault-backed secret that could not be
 * resolved — missing config, a denied policy check, an expired secret, or
 * an upstream vault error. The original SDK error (if any) is attached as
 * `cause` so callers can inspect the underlying `OneclawError` subtype
 * (e.g. `ApprovalRequiredError`, `PaymentRequiredError`).
 */
export class SecretResolutionError extends Error {
  /** The vault reference (secret key/path) that failed to resolve. */
  readonly ref: string;

  constructor(ref: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SecretResolutionError";
    this.ref = ref;
    // Maintain `instanceof` across transpilation targets.
    Object.setPrototypeOf(this, SecretResolutionError.prototype);
  }
}

/** Thrown when required 1Claw configuration is missing. */
export class OneClawConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OneClawConfigError";
    Object.setPrototypeOf(this, OneClawConfigError.prototype);
  }
}
