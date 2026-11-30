# Design

## Context

The repository is a scaffold: `src/extension.ts` is a stub, `contributes` in `package.json` is empty, and `openspec/specs/` is empty. The extension targets VS Code `^1.100.0` and Node `>=22`, compiled with strict TypeScript to `out/`, and tested with `@vscode/test-cli`. See proposal.md for motivation and the specs for requirements.

The extension host is a Node process with no direct audio capture, playback, or speech recognition APIs. A webview can play audio but cannot capture it (see Spike result), so capture needs a native helper.

## Goals / Non-Goals

**Goals:**

- Provide narrow `TtsEngine` and `SttEngine` interfaces so VOICEVOX and whisper.cpp are the only MVP implementations but not the only possible ones.
- Keep the conversation logic (state machine, barge-in, selection context) independent of AHP transport, audio I/O, and the VS Code UI so it is unit-testable without them.

**Non-Goals:**

- Additional TTS or STT engines.
- Authentication or TLS client-certificate management for AHP beyond the connection token and what `wss://` provides by default.
- Mobile or web-only VS Code support.
- Output device selection. Speech plays through the default output device.
- Echo cancellation and barge-in triggered by voice activity. Decision 4 avoids echo by turn-taking instead.
- Agent or model authentication and billing. The agents and models available depend on how the user's agent host is authenticated; the extension never handles Claude, Copilot, or ChatGPT credentials.
- Calling the Claude, Codex, or Copilot SDKs directly. Rejected for the MVP: Anthropic does not permit third-party products to use claude.ai login, each SDK needs its own authentication, approval UI, and per-platform binaries, and sessions would not be shared with VS Code. The `ahp/` interface (decision 1) leaves room for an API-key backend later.

## Decisions

1. **Layering.** `ahp/` (WebSocket client, protocol messages), `tts/`, `stt/`, `conversation/` (controller and state machine), `editor/` (selection watcher), `ui/` (commands, settings, log panel), `config/`. `conversation/` depends only on interfaces. Alternative: one service class; rejected because barge-in and selection logic would be untestable.

2. **Audio I/O is split between a webview and a helper extension.** The spike showed that a VS Code webview can play audio but cannot capture it.
   - Playback uses Web Audio in a hidden-by-default webview, with a message channel to the extension host. A webview only runs after it is first shown, so the first playback (turning voice on or previewing a speaker) shows it once and it then stays live while hidden through `retainContextWhenHidden`. If the user closes the webview view while voice is on, it is disposed; the controller then turns voice off, stays ready, and shows an error, and the next playback shows the webview again.
   - Capture and recognition run in a helper extension, `agent-intercom-audio`, with `extensionKind: ["ui"]`, so it runs in the local extension host next to the microphone also when the workspace is in a dev container or on a Remote-SSH host. Its `package.json` sets `"api": "none"` so that an extension in another extension host can depend on it. `agent-intercom` sets `extensionKind: ["workspace"]` and lists the helper in `extensionDependencies`, so installing `agent-intercom` alone, including through `customizations.vscode.extensions`, installs both.
   - The helper captures audio with a bundled FFmpeg (`dshow` on Windows, `avfoundation` on macOS, `pulse` on Linux), lists microphones through it, identifies each microphone by an identifier that stays unique when two microphones share a name (for example the alternative name `dshow` reports), and applies the input level with its `volume` filter.
   - The two extensions communicate only through `vscode.commands.executeCommand`. `agent-intercom` calls helper commands to list microphones, start and stop listening, and set whether input is accepted. The helper calls an `agent-intercom` command to deliver transcripts and errors. Only text and control values cross extension hosts, never audio. No HTTP or WebSocket server is added unless the Command API proves insufficient.
   - `src/stt/` keeps an `SttEngine` interface, and its MVP implementation forwards to the helper. The interface from task 1.2 was shaped for webview capture, so task 5.1 revises it for the helper: it gains switching input acceptance and model download progress and cancel, selects the microphone by the identifier from the list above, and drops `onSpeechStart` and the `DOMException` `AbortError` convention.
   - Alternative: capture in a browser tab served from `localhost`; rejected because it needs a window outside VS Code. Alternative: run the whole extension with `extensionKind: ["ui"]`; rejected because the `local` connection mode could no longer reach an agent host inside a dev container.

3. **STT with a bundled whisper.cpp in the helper.** The helper starts a bundled whisper.cpp process when voice turns on and stops it when voice turns off. The process reads audio on stdin and writes text on stdout, with no port. Speech is split into utterances by voice activity detection, and each utterance is transcribed in the conversation language (the primary subtag of the BCP-47 tag, for example `ja`). The model is not bundled: the helper downloads it on first use into its global storage on the local machine, where all windows and workspaces of the same VS Code user data directory share it. VS Code and VS Code Insiders, for example, each download their own copy. Each download is written to its own temporary file, checked against the size and SHA-256 that the helper pins for the model, and renamed into place only when the check passes, so an interrupted download is never taken for a downloaded model. The model is chosen from the accuracy and latency measured in task 1.4. Alternative: the OS recognizer through a per-OS helper; rejected because Linux has none. Alternative: run whisper.cpp in the workspace extension host; rejected because each dev container would download the model again.

4. **Turn-taking with manual barge-in.** FFmpeg capture has no echo cancellation, so the microphone hears the speech output. The microphone (voice on or off) and input acceptance are separate states.
   - While voice is on, input is not accepted while a turn is in progress, from sending any message (a recognized utterance, the start prompt, or a shared selection) until `chat/turnComplete` or `chat/error`, while a recognized utterance waits to be sent after a turn that could not be cancelled, or while a sentence is queued or the webview plays any audio, including a speaker preview. This also holds when voice is turned on during a turn. A manual barge-in (below) is the only exception. Audio captured while input is not accepted is dropped before recognition, and an utterance that starts while input is not accepted is dropped whole even if it continues after input is accepted again, and `agent-intercom` drops any transcript that reaches it while input is not accepted, so an utterance finalized after the previous one was sent, or before the helper received the change, is not sent.
   - Input acceptance turns back on automatically when the turn has ended (`chat/turnComplete` or `chat/error`), no utterance waits to be sent, no sentence is queued, no audio plays, and a tail delay (initially 400 ms, tuned in testing) has passed since all of these first held, so a pause between sentences does not turn it on. The tail delay is cancelled when any of them stops holding.
   - The user can turn input acceptance on manually while a reply is generated or spoken with a command, also shown in the status bar while input is not accepted. The command is unavailable while a recognized utterance waits to be sent. That is a barge-in: the controller cancels playback, drops queued unsynthesized sentences, and cancels the agent's turn on AHP when the protocol supports it. When audio is playing, input is accepted only after the webview reports that playback has stopped, so the end of the speech output is not captured; when nothing is playing, input is accepted at once. All received reply text stays in the log.
   - Playback is sentence-chunked so cancellation is quick and synthesis can start before the whole reply arrives.
   - Alternative: barge-in triggered by voice activity; rejected because without echo cancellation the speech output would trigger it.

5. **Selection detection.** Use `vscode.window.onDidChangeTextEditorSelection` and act only when `event.kind === TextEditorSelectionChangeKind.Mouse` and the selection is non-empty. Debounce to avoid asking mid-drag. Confirmation uses `showInformationMessage` with Yes/No.

6. **WebSocket client.** Use the `ws` package (Node's global `WebSocket` is not guaranteed in the extension host). It connects to TCP endpoints and, for agent hosts published on a Unix domain socket or Windows named pipe, to those socket endpoints. Protocol framing, `initialize`, `subscribe`, and `listSessions` calls follow the AHP spec; payload types are modeled from it during implementation.

7. **Settings.** Use `contributes.configuration` under `agentIntercom.*` with JSON-schema validation for ranges and enums. Localization uses `vscode.l10n`, which follows VS Code's display language, with English fallback; the extension has no display-language setting of its own. A separate `agentIntercom.conversationLanguage` setting stores a BCP-47 tag from an enum (for example `ja-JP`); its primary subtag (for example `ja`) is passed to the recognizer as decision 3 states, and its English display name (for example Japanese) fills the `{{language}}` placeholder. Start prompt template is a multi-line setting with `{{language}}` placeholder. Speaker and microphone lists are only known at runtime, so each is chosen through a QuickPick command that writes the setting; the Settings UI shows them as plain values.

8. **Conversation log.** A webview panel, hidden by default, toggled by a command; the controller keeps the history in memory and the panel replays it when opened.

9. **AHP connection modes.** `agentIntercom.ahp.connectionMode` is `local` (default) or `manual`.
   - `local` follows VS Code's [local endpoint registry](https://github.com/microsoft/vscode/blob/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md): read every `<userDataPath>/agent-host/local-endpoint/entries/*.json`, validate each entry independently, ignore entries whose `schemaVersion` is not `2` or whose file name is not the SHA-256 of `${type}\0${pid}\0${instanceId}`, drop entries whose PID is confirmed dead, deduplicate by `(type, pid, instanceId)`, use `endpoint` as published, and pass `connectionToken` as `?tkn=<token>`. When several live entries remain, the user picks one in a QuickPick.
   - `userDataPath` candidates: the active VS Code user data directory, then the platform default for the product quality (`%APPDATA%\Code`, `~/Library/Application Support/Code`, `$XDG_CONFIG_HOME/Code` or `~/.config/Code`, with `Code - Insiders` for Insiders). In a dev container, the agent host started by VS Code Server was found in `~/.config/Code`.
   - Observed against that agent host: an upgrade without the token or with a wrong token returns HTTP 403, a correct `?tkn=` returns 101, `initialize` negotiated `1.2.0`, the root state lists `agents`, and `defaultDirectory` is a top-level field of the initialize result.
   - `manual` uses the URL and port settings and a connection token kept in `SecretStorage`, set and cleared by commands.
   - Observed session behavior: the server sends `ping` as a request about every 10 seconds and closes the connection after about 30 seconds without a response, so the client answers it. A new session stays in `creating` until the first message is dispatched on its `defaultChat`, and `session/ready` follows, so the client sends the first message without waiting for `session/ready`. In a Git repository the Claude agent defaults to an isolated worktree beside the folder, which fails when the parent directory is not writable, so sessions are created with the `isolation: "folder"` config value. A turn ends with `chat/turnComplete` or `chat/error`.
   - Alternative: manual URL, port, and token entry only; rejected because VS Code already runs an agent host in the same environment and the user would have to copy a token from a file.

10. **Model selection and visibility.** The model list comes from `agents[].models` (`SessionModelInfo`) in the root state and is refreshed by `root/agentsChanged`; models with `policyState: disabled` are hidden. A QuickPick shows each model's `name` and model source: `vendor` when present, otherwise `_meta.modelGroupId`, otherwise nothing. The VS Code agent host sends no `vendor` and marks the route with `_meta.modelGroupId` (`anthropic` for its Anthropic models) and an `@provider=<group>:` model id prefix; the id is not parsed because its format is not part of AHP. The chosen `{ id }` is sent as `Message.model` on every message, because `createSession` has no model field, and the last choice per provider is kept in `globalState`, not in settings. The status bar shows the agent `displayName`, model `name`, and model source, labeled as reported by the agent host; it does not show `chat/usage`'s `usage.model`, whose format (for example `claude-haiku-5-5`) cannot be matched to the chosen model. Alternative: let the agent host pick the model; rejected because the host's default can route to an account the user cannot use, as observed with Claude below.

11. **One voice window at a time.** Each VS Code window runs its own helper. Voice can be on in only one window of the same VS Code user data directory on a machine, so VS Code and VS Code Insiders, for example, each have their own lock: turning voice on takes a lock file in the helper's global storage, before any model download starts, and the helper in the window that held it sees the change, and that window cancels its model download if one is running, turns voice off, and tells the user. A lock whose owner process is dead is taken over. So at most one whisper.cpp process runs. Two model downloads can overlap only briefly while the lock is taken over, and they write separate temporary files, so neither breaks the other.

12. **Bundled binaries and licenses.** The helper is packaged per platform (`vsce package --target`) with FFmpeg built as LGPL with only the capture inputs and PCM output it needs, and whisper.cpp (MIT). CI builds both from pinned versions and writes `ThirdPartyNotices.md` into the helper package with each component's version, FFmpeg's `configure` options, source URLs, and the license texts of FFmpeg, whisper.cpp, the model, and the voice activity detection model. Each release attaches the matching FFmpeg source tarball to its GitHub Release. FFmpeg and whisper.cpp run as separate processes, so the extensions' own code is not under the LGPL.

## Risks / Trade-offs

- [Dependency installation across extension hosts, installation through `customizations.vscode.extensions`, and command calls across extension hosts are not yet verified] → Spike first (task 1.4) and record the result here before building on decision 2.
- [whisper.cpp on the CPU may be too slow or inaccurate for the conversation language] → Measure accuracy and latency per model in task 1.4 and choose the model from it.
- [The model is hundreds of MB and is downloaded on first use] → Show progress, allow cancelling, and keep voice off until it completes (see stt-recognition spec).
- [The OS may deny VS Code microphone access, for example on the first capture on macOS] → Report clearly (see stt-recognition spec) and document the permission setup.
- [Remote development: the workspace extension host runs remotely while audio devices are local] → Playback runs in the local webview and capture and recognition in the local helper; AHP and VOICEVOX URLs are resolved from where the workspace extension host runs, so the user configures URLs reachable from there.
- [VOICEVOX latency can delay replies] → Sentence-level streaming synthesis and a prefetch of the next sentence.
- [Echo: the microphone hears the speech output] → Turn-taking (decision 4) does not accept input while a reply is spoken.
- [AHP is new and may change] → Isolate it in `ahp/` behind an interface.
- [The local endpoint registry is described only in a document inside the VS Code source tree, with no stability promise for third-party readers] → Keep the registry reader in `ahp/`, ignore entries with an unknown `schemaVersion`, and fall back to the "no local agent host" error that points to the `manual` mode.
- [The active `userDataPath` cannot always be resolved, for example with a custom `--user-data-dir`] → Search the candidates in decision 9 and point to the `manual` mode when none has a live entry.
- [Editor-owned agent hosts publish Unix domain socket or Windows named pipe endpoints, not TCP] → Support both endpoint types; verify on desktop VS Code as well as in the dev container, where only a TCP endpoint was observed.
- [Publishing a registry entry is optional, so an agent host may run without one] → Same "no local agent host" error and `manual` fallback.
- [Connection tokens are secrets] → Never log or display a token, and keep the `manual` token in `SecretStorage`.
- [AHP has no field for the account or billing behind a model; `vendor` is whatever the provider reports, and `_meta.modelGroupId` is a VS Code extension that may change] → Show the model source labeled as reported by the agent host, and omit it when neither field is present and show `chat/error` messages as received.
- [The Claude agent routes to Copilot by default while the user is signed in to GitHub, and its native Anthropic models appear only when the agent host process has `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` in its environment] → Model selection (decision 10) lets the user pick an Anthropic model. Verified in the dev container: with `CLAUDE_CODE_OAUTH_TOKEN` in `containerEnv`, the agent host listed `@provider=anthropic:*` models, and a message with `Message.model` `@provider=anthropic:haiku` completed and `chat/usage` reported `claude-haiku-5-5`. A value in `~/.bashrc` reached only the extension host, and `settings.json` `env` values were not read by the account check; the README points to VS Code's agent harness documentation for authentication.
- [Codex's sandbox (`bwrap`) cannot create user namespaces inside a default Docker container, so Codex turns fail there] → Report the `chat/error` message; dev container settings that allow it are outside the extension.

## Open Questions

- Exact AHP message shapes for sending user messages, streaming replies, and cancelling a turn; resolved by reading the AHP specification at implementation start.
- Which sessions `listSessions` returns: against the dev container agent host it returned no items while VS Code had a Codex session, so whether resumable channels need another source is resolved at implementation start.
- Which languages ship at launch besides English and Japanese.

## Spike result (task 1.3)

Run on 2026-11-29 and 2026-11-30 with a temporary command that opened a webview panel with `retainContextWhenHidden`, in VS Code 1.148.0 (Electron 43.8.10) on Windows with the workspace in a dev container. The webview ran in the local VS Code on Windows, not in the container. Windows allowed desktop apps, including VS Code, to use the microphone.

| Check                                                        | Result                                            |
| ------------------------------------------------------------ | ------------------------------------------------- |
| Audio playback (Web Audio tone)                              | Worked                                            |
| Microphone capture (`getUserMedia`)                          | Failed with `NotAllowedError` (Permission denied) |
| Speech recognition (Web Speech API, `ja-JP`)                 | Failed with `not-allowed`                         |
| Playback while the panel is hidden behind another editor tab | Worked                                            |

The webview developer tools reported `Permissions policy violation: microphone is not allowed in this document`. VS Code creates the webview iframe without the `microphone` permission, and an extension cannot change it, so a webview cannot capture audio in any environment. In the hidden-playback check, 30 tones scheduled one second apart all played on time while the panel was behind another tab, and `document.visibilityState` stayed `visible`, so it does not reflect the hiding. The checks that depend on capture (selected microphone, input level, recognition while hidden) and `setSinkId` were not run. Decisions 2, 3, 4, 11, and 12 follow from this result.
