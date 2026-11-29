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
- Authentication or TLS client-certificate management for AHP beyond the connection token and what `wss://` provides by default.
- Mobile or web-only VS Code support.
- Agent or model authentication and billing. The agents and models available depend on how the user's agent host is authenticated; the extension never handles Claude, Copilot, or ChatGPT credentials.
- Calling the Claude, Codex, or Copilot SDKs directly. Rejected for the MVP: Anthropic does not permit third-party products to use claude.ai login, each SDK needs its own authentication, approval UI, and per-platform binaries, and sessions would not be shared with VS Code. The `ahp/` interface (decision 1) leaves room for an API-key backend later.

## Decisions

1. **Layering.** `ahp/` (WebSocket client, protocol messages), `tts/`, `stt/`, `conversation/` (controller and state machine), `editor/` (selection watcher), `ui/` (commands, settings, log panel), `config/`. `conversation/` depends only on interfaces. Alternative: one service class; rejected because barge-in and selection logic would be untestable.

2. **Audio I/O lives in a hidden-by-default webview.** Playback uses Web Audio, and capture uses `getUserMedia`, with a message channel to the extension host. A webview only runs after it is first shown, so the first use of any audio feature (turning voice on, previewing a speaker, or selecting a microphone or output device) shows it once and it then stays live while hidden through `retainContextWhenHidden`. If the user closes the webview view while voice is on, it is disposed; the controller then turns voice off, stays ready, and shows an error, and the next audio use shows the webview again. Alternative: native helper binaries (`sox`, `ffplay`); rejected because they add per-OS installs. Device selection (`setSinkId`, `deviceId`) maps to the output speaker and microphone settings.

3. **STT "OS standard".** The MVP SHALL use the platform's built-in recognizer through the webview's Web Speech API where available. This is the weakest assumption (see Risks). The `SttEngine` interface isolates it so a fallback can be swapped in.

4. **Barge-in via voice activity.** The webview reports speech start from the capture stream. On that event the controller cancels playback, drops queued unsynthesized sentences, and cancels the agent's turn on AHP when the protocol supports it. All received reply text stays in the log. Playback is sentence-chunked so cancellation is quick and synthesis can start before the whole reply arrives.

5. **Selection detection.** Use `vscode.window.onDidChangeTextEditorSelection` and act only when `event.kind === TextEditorSelectionChangeKind.Mouse` and the selection is non-empty. Debounce to avoid asking mid-drag. Confirmation uses `showInformationMessage` with Yes/No.

6. **WebSocket client.** Use the `ws` package (Node's global `WebSocket` is not guaranteed in the extension host). It connects to TCP endpoints and, for agent hosts published on a Unix domain socket or Windows named pipe, to those socket endpoints. Protocol framing, `initialize`, `subscribe`, and `listSessions` calls follow the AHP spec; payload types are modeled from it during implementation.

7. **Settings.** Use `contributes.configuration` under `agentIntercom.*` with JSON-schema validation for ranges and enums. Localization uses `vscode.l10n`, which follows VS Code's display language, with English fallback; the extension has no display-language setting of its own. A separate `agentIntercom.conversationLanguage` setting stores a BCP-47 tag from an enum (for example `ja-JP`); the tag is passed to the recognizer as is, and its English display name (for example Japanese) fills the `{{language}}` placeholder. Start prompt template is a multi-line setting with `{{language}}` placeholder. Speaker, microphone, and output device lists are only known at runtime, so each is chosen through a QuickPick command that writes the setting; the Settings UI shows them as plain values.

8. **Conversation log.** A webview panel, hidden by default, toggled by a command; the controller keeps the history in memory and the panel replays it when opened.

9. **AHP connection modes.** `agentIntercom.ahp.connectionMode` is `local` (default) or `manual`.
   - `local` follows VS Code's [local endpoint registry](https://github.com/microsoft/vscode/blob/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md): read every `<userDataPath>/agent-host/local-endpoint/entries/*.json`, validate each entry independently, ignore entries whose `schemaVersion` is not `2` or whose file name is not the SHA-256 of `${type}\0${pid}\0${instanceId}`, drop entries whose PID is confirmed dead, deduplicate by `(type, pid, instanceId)`, use `endpoint` as published, and pass `connectionToken` as `?tkn=<token>`. When several live entries remain, the user picks one in a QuickPick.
   - `userDataPath` candidates: the active VS Code user data directory, then the platform default for the product quality (`%APPDATA%\Code`, `~/Library/Application Support/Code`, `$XDG_CONFIG_HOME/Code` or `~/.config/Code`, with `Code - Insiders` for Insiders). In a dev container, the agent host started by VS Code Server was found in `~/.config/Code`.
   - Observed against that agent host: an upgrade without the token or with a wrong token returns HTTP 403, a correct `?tkn=` returns 101, `initialize` negotiated `1.2.0`, the root state lists `agents`, and `defaultDirectory` is a top-level field of the initialize result.
   - `manual` uses the URL and port settings and a connection token kept in `SecretStorage`, set and cleared by commands.
   - Observed session behavior: the server sends `ping` as a request about every 10 seconds and closes the connection after about 30 seconds without a response, so the client answers it. A new session stays in `creating` until the first message is dispatched on its `defaultChat`, and `session/ready` follows, so the client sends the first message without waiting for `session/ready`. In a Git repository the Claude agent defaults to an isolated worktree beside the folder, which fails when the parent directory is not writable, so sessions are created with the `isolation: "folder"` config value. A turn ends with `chat/turnComplete` or `chat/error`.
   - Alternative: manual URL, port, and token entry only; rejected because VS Code already runs an agent host in the same environment and the user would have to copy a token from a file.

10. **Model selection and visibility.** The model list comes from `agents[].models` (`SessionModelInfo`) in the root state and is refreshed by `root/agentsChanged`; models with `policyState: disabled` are hidden. A QuickPick shows each model's `name` and model source: `vendor` when present, otherwise `_meta.modelGroupId`, otherwise nothing. The VS Code agent host sends no `vendor` and marks the route with `_meta.modelGroupId` (`anthropic` for its Anthropic models) and an `@provider=<group>:` model id prefix; the id is not parsed because its format is not part of AHP. The chosen `{ id }` is sent as `Message.model` on every message, because `createSession` has no model field, and the last choice per provider is kept in `globalState`, not in settings. The status bar shows the agent `displayName`, model `name`, and model source, labeled as reported by the agent host; it does not show `chat/usage`'s `usage.model`, whose format (for example `claude-haiku-5-5`) cannot be matched to the chosen model. Alternative: let the agent host pick the model; rejected because the host's default can route to an account the user cannot use, as observed with Claude below.

## Risks / Trade-offs

- [Web Speech API may not work in VS Code webviews, requires network or permissions, or ignores the selected microphone and input level] → Spike first (task 1.3); if unusable, keep the `SttEngine` interface and implement the OS recognizer through a small platform helper instead, which would change tasks but not specs.
- [Microphone permission in webviews may be blocked, especially in remote development] → Report clearly (see stt-recognition spec); document supported environments.
- [Remote development: the extension host may run remotely while audio devices are local] → Audio I/O already runs in the webview on the local side; AHP and VOICEVOX URLs are resolved from where the extension host runs, so the user configures URLs reachable from there. Verify in a Remote-SSH/Dev Container setup.
- [VOICEVOX latency can delay replies] → Sentence-level streaming synthesis and a prefetch of the next sentence.
- [Echo: the microphone may hear the TTS output and falsely trigger barge-in] → Require a minimum speech duration and recommend headphones; use echo cancellation constraints on capture.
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

Run on 2026-11-29 with a temporary command that opened a webview panel with `retainContextWhenHidden`. The VS Code UI ran on Windows with Windows' desktop-app microphone access on and VS Code listed, and the extension host ran in a dev container.

| Check                                        | Result                                            |
| -------------------------------------------- | ------------------------------------------------- |
| Audio playback (Web Audio tone)              | Worked                                            |
| Microphone capture (`getUserMedia`)          | Failed with `NotAllowedError` (Permission denied) |
| Speech recognition (Web Speech API, `ja-JP`) | Failed with `not-allowed`; the recognizer ended   |
| Selected microphone and input level          | Not checked: no capture                           |
| Capture and recognition while hidden         | Not checked: no capture                           |
| Output device selection (`setSinkId`)        | Not checked                                       |

Capture and the Web Speech API are denied in a VS Code webview in this setup even though the OS allows the microphone. The decision 3 assumption does not hold here, so the Risks entry on the Web Speech API applies: keep `SttEngine` and move capture and recognition out of the webview. This result covers only the dev container setup; desktop VS Code without a dev container was not run. Tasks 4.2 and 5.1 and the stt-recognition spec need revising before P9 and P11.
