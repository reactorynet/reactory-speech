/**
 * A request the speech module cannot satisfy because of the caller's input, not
 * an upstream failure. `status` is read by the REST error handler (routes/index.ts);
 * 400 is malformed input, 422 is well-formed input that matches no usable voice.
 */
export class SpeechRequestError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'SpeechRequestError';
    this.status = status;
  }
}
