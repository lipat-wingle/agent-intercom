// The conversation's readiness and voice states, kept apart from AHP, audio I/O, and the VS Code UI.
// Subscribers carry out each change: they stop listening and speaking when voice turns off and
// show the error that the change's reason calls for.

export type ConversationState =
  { readonly kind: 'notReady' } | { readonly kind: 'ready'; readonly voice: 'off' | 'on' };

export type ConversationChangeReason =
  // A channel was created or resumed.
  | { readonly kind: 'channelAttached' }
  // The user ran Disconnect. No error is shown.
  | { readonly kind: 'disconnected' }
  // The AHP connection closed without the user disconnecting.
  | { readonly kind: 'connectionLost' }
  | { readonly kind: 'voiceTurnedOn' }
  // The user turned voice off.
  | { readonly kind: 'voiceTurnedOff' }
  | { readonly kind: 'ttsFailed'; readonly error: Error }
  | { readonly kind: 'sttFailed'; readonly error: Error }
  | { readonly kind: 'audioViewClosed' };

export interface ConversationChange {
  readonly previous: ConversationState;
  readonly current: ConversationState;
  readonly reason: ConversationChangeReason;
}

export interface Disposable {
  dispose(): void;
}

const NOT_READY: ConversationState = { kind: 'notReady' };

export class ConversationController {
  private currentState: ConversationState = NOT_READY;
  // One entry per subscription, so a function subscribed twice is two subscriptions.
  private readonly listeners = new Set<{ readonly notify: (change: ConversationChange) => void }>();
  // Each change keeps the listeners subscribed when it happened, so a listener that subscribes
  // during notification does not receive a change already applied before it subscribed.
  private readonly pendingChanges: {
    readonly change: ConversationChange;
    readonly listeners: readonly { readonly notify: (change: ConversationChange) => void }[];
  }[] = [];
  private notifying = false;

  get state(): ConversationState {
    return this.currentState;
  }

  get isReady(): boolean {
    return this.currentState.kind === 'ready';
  }

  get isVoiceOn(): boolean {
    return this.currentState.kind === 'ready' && this.currentState.voice === 'on';
  }

  // Called after the state has changed, once per change. While a change is delivered, `state`,
  // `isReady`, and `isVoiceOn` may already reflect a later change made by a listener, so act on the
  // delivered change instead.
  onDidChange(listener: (change: ConversationChange) => void): Disposable {
    const entry = { notify: listener };
    this.listeners.add(entry);
    return { dispose: () => this.listeners.delete(entry) };
  }

  // Enters the ready state with voice off. Returns false and changes nothing when already ready,
  // because a channel must be left through `disconnect` or `connectionLost` before another attaches.
  channelAttached(): boolean {
    if (this.currentState.kind !== 'notReady') {
      return false;
    }
    this.transition({ kind: 'ready', voice: 'off' }, { kind: 'channelAttached' });
    return true;
  }

  // Leaves the ready state, also turning voice off, because the user ran Disconnect.
  disconnect(): boolean {
    return this.leaveReady({ kind: 'disconnected' });
  }

  // Leaves the ready state, also turning voice off, because the AHP connection closed without the
  // user disconnecting.
  connectionLost(): boolean {
    return this.leaveReady({ kind: 'connectionLost' });
  }

  // Returns false and changes nothing when not ready or when voice is already on.
  turnVoiceOn(): boolean {
    if (this.currentState.kind !== 'ready' || this.currentState.voice === 'on') {
      return false;
    }
    this.transition({ kind: 'ready', voice: 'on' }, { kind: 'voiceTurnedOn' });
    return true;
  }

  turnVoiceOff(): boolean {
    return this.voiceOff({ kind: 'voiceTurnedOff' });
  }

  // The TTS engine could not be reached or returned an error while voice was on.
  ttsFailed(error: Error): boolean {
    return this.voiceOff({ kind: 'ttsFailed', error });
  }

  // Recognition or the microphone failed while voice was on.
  sttFailed(error: Error): boolean {
    return this.voiceOff({ kind: 'sttFailed', error });
  }

  // The user closed the audio webview view while voice was on.
  audioViewClosed(): boolean {
    return this.voiceOff({ kind: 'audioViewClosed' });
  }

  // Turns voice off and stays ready. Returns false and changes nothing when voice is not on, so a
  // failure reported after voice already turned off emits no second change.
  private voiceOff(reason: ConversationChangeReason): boolean {
    if (!this.isVoiceOn) {
      return false;
    }
    this.transition({ kind: 'ready', voice: 'off' }, reason);
    return true;
  }

  // Goes straight to not ready, so leaving with voice on emits one change, not two.
  private leaveReady(reason: ConversationChangeReason): boolean {
    if (this.currentState.kind !== 'ready') {
      return false;
    }
    this.transition(NOT_READY, reason);
    return true;
  }

  // Updates the state before notifying, so a listener that calls back in sees the new state. A
  // change made by a listener is delivered after every listener has seen the current one, so all
  // listeners see the changes in the order they happened.
  private transition(current: ConversationState, reason: ConversationChangeReason): void {
    this.pendingChanges.push({
      change: { previous: this.currentState, current, reason },
      listeners: [...this.listeners],
    });
    this.currentState = current;
    if (this.notifying) {
      return;
    }
    this.notifying = true;
    try {
      let pending: (typeof this.pendingChanges)[number] | undefined;
      while ((pending = this.pendingChanges.shift())) {
        const { change, listeners } = pending;
        for (const listener of listeners) {
          // A listener disposed after this change happened is not called.
          if (!this.listeners.has(listener)) {
            continue;
          }
          try {
            listener.notify(change);
          } catch (error) {
            console.error('A conversation controller listener failed:', error);
          }
        }
      }
    } finally {
      this.notifying = false;
    }
  }
}
