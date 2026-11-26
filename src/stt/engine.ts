export interface SttStartOptions {
  /** BCP-47 recognition language, for example `ja-JP`. */
  readonly language: string;
  /** Selected microphone device id. The default microphone is used when omitted or unavailable. */
  readonly deviceId?: string;
  /** Input level (gain) applied to captured audio. */
  readonly inputLevel: number;
}

export interface SttEvents {
  /** The user started speaking. */
  onSpeechStart(): void;
  /** The recognizer finalized an utterance. Not called when nothing was recognized. */
  onTranscript(text: string): void;
  /** Recognition failed, including denied microphone permission or a lost microphone. */
  onError(error: Error): void;
}

export interface SttEngine {
  /** Starts listening and reports results through `events`. Rejects when listening cannot start. */
  start(options: SttStartOptions, events: SttEvents): Promise<void>;

  /** Stops listening. */
  stop(): Promise<void>;
}
