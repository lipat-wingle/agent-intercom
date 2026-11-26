export interface TtsSpeaker {
  readonly id: string;
  readonly name: string;
}

export interface TtsEngine {
  /** Returns the speakers the engine offers. Rejects when the engine cannot be reached. */
  listSpeakers(): Promise<readonly TtsSpeaker[]>;

  /** Synthesizes text into playable audio (WAV bytes). Rejects when the engine cannot be reached or returns an error. */
  synthesize(text: string, speakerId: string, signal?: AbortSignal): Promise<Uint8Array>;

  /** Resolves when the engine responds. Rejects with the failure reason otherwise. */
  testConnection(): Promise<void>;
}
