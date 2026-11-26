export interface SttStartOptions {
  /** BCP-47 recognition language, for example `ja-JP`. */
  readonly language: string;
  /** Selected microphone device id. The default microphone is used when omitted or unavailable. */
  readonly deviceId?: string;
  /** Linear gain (0 or greater) applied to captured audio. `1` leaves the level unchanged. */
  readonly inputLevel: number;
}

export interface SttStartResult {
  /** True when the selected microphone was unavailable and the default microphone is used instead. */
  readonly fellBackToDefault: boolean;
}

export interface SttEvents {
  /** The user started speaking. */
  onSpeechStart(): void;
  /** The recognizer finalized an utterance. Not called when nothing was recognized. */
  onTranscript(text: string): void;
  /**
   * Recognition failed after `start` resolved, for example because the microphone was lost.
   * The engine has already stopped listening, calls no further callback, and can be started again.
   */
  onError(error: Error): void;
}

export interface SttEngine {
  /**
   * Starts listening and reports results through `events`. Resolves with whether the default microphone replaced the selected one.
   * Rejects when listening cannot start, including denied microphone permission and when the engine is already listening.
   * Such failures are reported only through this rejection, not through `onError`.
   */
  start(options: SttStartOptions, events: SttEvents): Promise<SttStartResult>;

  /**
   * Stops listening. Can be called at any time and resolves immediately when the engine is not listening.
   * When `start` is still pending, listening does not begin and that `start` rejects with a `DOMException` named `AbortError`,
   * which is not a start failure.
   * No `events` callback is called after the returned promise resolves.
   */
  stop(): Promise<void>;
}
