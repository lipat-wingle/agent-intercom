# Design

## Context

The repository is a scaffold: `src/extension.ts` is a stub, `contributes` in `package.json` is empty, and `openspec/specs/` is empty. The extension targets VS Code `^1.100.0` and Node `>=22`, compiled with strict TypeScript to `out/`, and tested with `@vscode/test-cli`. See proposal.md for motivation and the specs for requirements.

The extension host is a Node process with no direct audio capture, playback, or speech recognition APIs. Any audio I/O needs a webview (Chromium) or a native helper.

## Goals / Non-Goals

**Goals:**

- Provide narrow `TtsEngine` and `SttEngine` interfaces so VOICEVOX and the OS recognizer are the only MVP implementations but not the only possible ones.
- Keep the conversation logic (state machine, barge-in, selection context) independent of AHP transport, audio I/O, and the VS Code UI so it is unit-testable without them.

**Non-Goals:**

- Additional TTS or STT engines.
- Authentication or TLS client-certificate management for AHP beyond what `wss://` provides by default.
- Mobile or web-only VS Code support.

## Decisions

1. **Layering.** `ahp/` (WebSocket client, protocol messages), `tts/`, `stt/`, `conversation/` (controller and state machine), `editor/` (selection watcher), `ui/` (commands, settings, log panel), `config/`. `conversation/` depends only on interfaces. Alternative: one service class; rejected because barge-in and selection logic would be untestable.

2. **Audio I/O lives in a hidden-by-default webview.** Playback uses Web Audio, and capture uses `getUserMedia`, with a message channel to the extension host. A webview only runs after it is first shown, so the first use of any audio feature (turning voice on, previewing a speaker, or selecting a microphone or output device) shows it once and it then stays live while hidden through `retainContextWhenHidden`. If the user closes the webview view while voice is on, it is disposed; the controller then turns voice off, stays ready, and shows an error, and the next audio use shows the webview again. Alternative: native helper binaries (`sox`, `ffplay`); rejected because they add per-OS installs. Device selection (`setSinkId`, `deviceId`) maps to the output speaker and microphone settings.

3. **STT "OS standard".** The MVP SHALL use the platform's built-in recognizer through the webview's Web Speech API where available. This is the weakest assumption (see Risks). The `SttEngine` interface isolates it so a fallback can be swapped in.

4. **Barge-in via voice activity.** The webview reports speech start from the capture stream. On that event the controller cancels playback, drops queued unsynthesized sentences, and cancels the agent's turn on AHP when the protocol supports it. All received reply text stays in the log. Playback is sentence-chunked so cancellation is quick and synthesis can start before the whole reply arrives.

5. **Selection detection.** Use `vscode.window.onDidChangeTextEditorSelection` and act only when `event.kind === TextEditorSelectionChangeKind.Mouse` and the selection is non-empty. Debounce to avoid asking mid-drag. Confirmation uses `showInformationMessage` with Yes/No.

6. **WebSocket client.** Use the `ws` package (Node's global `WebSocket` is not guaranteed in the extension host). Protocol framing, `initialize`, `subscribe`, and `listSessions` calls follow the AHP spec; payload types are modeled from it during implementation.

7. **Settings.** Use `contributes.configuration` under `agentIntercom.*` with JSON-schema validation for ranges and enums. Localization uses `vscode.l10n`, which follows VS Code's display language, with English fallback; the extension has no display-language setting of its own. A separate `agentIntercom.conversationLanguage` setting stores a BCP-47 tag from an enum (for example `ja-JP`); the tag is passed to the recognizer as is, and its English display name (for example Japanese) fills the `{{language}}` placeholder. Start prompt template is a multi-line setting with `{{language}}` placeholder. Speaker, microphone, and output device lists are only known at runtime, so each is chosen through a QuickPick command that writes the setting; the Settings UI shows them as plain values.

8. **Conversation log.** A webview panel, hidden by default, toggled by a command; the controller keeps the history in memory and the panel replays it when opened.

## Risks / Trade-offs

- [Web Speech API may not work in VS Code webviews, requires network or permissions, or ignores the selected microphone and input level] → Spike first (task 1.3); if unusable, keep the `SttEngine` interface and implement the OS recognizer through a small platform helper instead, which would change tasks but not specs.
- [Microphone permission in webviews may be blocked, especially in remote development] → Report clearly (see stt-recognition spec); document supported environments.
- [Remote development: the extension host may run remotely while audio devices are local] → Audio I/O already runs in the webview on the local side; AHP and VOICEVOX URLs are resolved from where the extension host runs, so the user configures URLs reachable from there. Verify in a Remote-SSH/Dev Container setup.
- [VOICEVOX latency can delay replies] → Sentence-level streaming synthesis and a prefetch of the next sentence.
- [Echo: the microphone may hear the TTS output and falsely trigger barge-in] → Require a minimum speech duration and recommend headphones; use echo cancellation constraints on capture.
- [AHP is new and may change] → Isolate it in `ahp/` behind an interface.

## Open Questions

- Exact AHP message shapes for sending user messages, streaming replies, and cancelling a turn; resolved by reading the AHP specification at implementation start.
- Which languages ship at launch besides English and Japanese.
