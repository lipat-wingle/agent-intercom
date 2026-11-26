export interface TtsSpeaker {
  /** The value to pass as `speakerId` to `synthesize`. */
  readonly id: string;
  readonly name: string;
}

export interface TtsEngine {
  /** Returns the speakers the engine offers. Rejects when the engine cannot be reached. */
  listSpeakers(): Promise<readonly TtsSpeaker[]>;

  /**
   * Synthesizes text into playable audio (WAV bytes). Rejects when the engine cannot be reached or returns an error.
   * When `signal` is aborted, rejects with a `DOMException` named `AbortError` instead, which is not an engine failure.
   */
  synthesize(text: string, speakerId: string, signal?: AbortSignal): Promise<Uint8Array>;

  /** Resolves when the engine responds. Rejects with the failure reason otherwise. */
  testConnection(): Promise<void>;
}
