# Tasks

## PR Grouping

Every PR in this grouping follows these rules:

1. A reversible change is a PR that can be reverted alone without breaking any other merged PR.
2. An irreversible change is its own PR and includes the path that first uses it. Unrelated changes stay out of it.
3. A PR does not mix changes that keep behavior with changes that alter it. Tests for a behavior change go in the same PR.
4. Each PR lists the PRs that must merge before it. Dependencies do not form cycles.

`agentIntercom.*` setting keys, secret-storage keys, and `globalState` keys count as irreversible because users keep their values in `settings.json`, secret storage, and `globalState`. Each settings group is declared in the PR that first uses it.

| PR  | Tasks                | Behavior | Reversibility                                                                                                                                                                                             | Depends on       |
| --- | -------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| P1  | 1.2                  | Keeps    | Reversible                                                                                                                                                                                                | None             |
| P2  | 1.3                  | Keeps    | Reversible                                                                                                                                                                                                | None             |
| P3  | 2.3                  | Keeps    | Reversible                                                                                                                                                                                                | None             |
| P4  | 1.1, 3.1, 3.4        | Keeps    | Reversible                                                                                                                                                                                                | P1               |
| P5  | 6.1a                 | Keeps    | Reversible                                                                                                                                                                                                | P1               |
| P6  | 2.1a, 2.2a, 3.2, 3.5 | Alters   | Irreversible: AHP connection mode, URL, and port setting keys, and the connection token secret-storage key. First use: Connect (local and manual), Create channel, Resume channel, and set-token commands | P3, P4, P5       |
| P7  | 3.3                  | Alters   | Reversible                                                                                                                                                                                                | P6               |
| P8  | 4.1                  | Keeps    | Reversible                                                                                                                                                                                                | P1               |
| P9  | 2.1b, 2.2b, 4.2, 4.3 | Alters   | Irreversible: TTS and VOICEVOX setting keys. First use: volume and speaker selection with preview                                                                                                         | P2, P3, P8       |
| P10 | 4.4                  | Alters   | Reversible                                                                                                                                                                                                | P9               |
| P11 | 2.1c, 2.2c, 5.1      | Alters   | Irreversible: STT and conversation language setting keys. First use: microphone selection and recognition language                                                                                        | P2, P3, P9, P22  |
| P12 | 5.2                  | Alters   | Reversible                                                                                                                                                                                                | P11              |
| P13 | 2.1d, 2.2d, 6.2      | Alters   | Irreversible: start prompt setting key. First use: sending the start prompt on a new session                                                                                                              | P6, P11, P18     |
| P14 | 6.1b, 6.3            | Alters   | Reversible                                                                                                                                                                                                | P6, P9, P11, P18 |
| P15 | 6.4                  | Alters   | Reversible                                                                                                                                                                                                | P14              |
| P16 | 2.1e, 2.2e, 7.1, 7.2 | Alters   | Irreversible: automatic selection sharing setting key. First use: selection attachment (on) and the Yes/No dialog (off)                                                                                   | P14              |
| P17 | 8.1, 8.2, 8.3        | Keeps    | Reversible                                                                                                                                                                                                | P1–P16, P18–P23  |
| P18 | 3.6                  | Alters   | Irreversible: last chosen model per provider in `globalState`. First use: the model QuickPick when creating or resuming a channel and the Select model command                                            | P6               |
| P19 | 3.7                  | Alters   | Reversible                                                                                                                                                                                                | P14, P18         |
| P20 | 1.4                  | Keeps    | Reversible                                                                                                                                                                                                | P2               |
| P21 | 1.5                  | Keeps    | Reversible                                                                                                                                                                                                | P1, P20          |
| P22 | 1.6                  | Keeps    | Reversible                                                                                                                                                                                                | P21              |
| P23 | 6.5                  | Alters   | Reversible                                                                                                                                                                                                | P14              |

Merge order: P1 → P4 → P5 → P8 → P6 → P18 → P7 → P9 → P10 → P20 → P21 → P22 → P11 → P12 → P13 → P14 → P23 → P19 → P15 → P16 → P17, with P2 and P3 merged before P6.

- P1, P2, and P3 can merge in any order. P4, P5, and P8 can merge in any order after P1.
- P7, P10, P12, and P13 can merge at any point after the PRs they depend on.
- P15 and P16 can merge in either order.
- P18 can merge at any point after P6 and before P13 and P14.
- P19 can merge at any point after P14.
- P20 can merge at any point after P2, P21 at any point after P1 and P20, and P23 at any point after P14.

Reverting:

- Revert dependent PRs before the PR they depend on.
- Reverting an irreversible PR does not remove values users already stored under its setting, secret-storage, or `globalState` keys. A later PR that uses those keys must keep their names, types, and meaning.
- The audio webview is introduced in P9 (4.2). Reverting P9 requires reverting P10, P11, P12, P13, P14, P15, P16, P17, P19, and P23 first.
- Reverting P18 requires reverting P13, P14, P15, P16, P17, P19, and P23 first.
- The helper extension is introduced in P21 (1.5). Reverting P21 requires reverting P22, P11, P12, P13, P14, P15, P16, P17, P19, and P23 first.

## 1. Foundations

- [ ] 1.1 Add `ws` and its types as dependencies and verify `npm run typecheck` passes
- [x] 1.2 Create the module layout (`ahp/`, `tts/`, `stt/`, `conversation/`, `editor/`, `ui/`, `config/`) with `TtsEngine`/`SttEngine` interfaces and verify `npm run typecheck` passes
- [x] 1.3 Spike: confirm microphone capture, audio playback, and the OS speech recognizer work from a VS Code webview, including while the webview is hidden after first being shown (`retainContextWhenHidden`), confirm that recognition uses the selected microphone and input level, record the result in design.md and the supported environments in README.md, and verify with a manual run in the Extension Development Host
- [ ] 1.4 Spike: confirm that installing `agent-intercom` (`extensionKind: ["workspace"]`) alone, including through a dev container's `customizations.vscode.extensions`, installs `agent-intercom-audio` (`extensionKind: ["ui"]`, `"api": "none"`) through `extensionDependencies` in the local extension host, that each extension can call the other's commands across extension hosts, that FFmpeg lists microphone names and captures from the chosen one on Windows, macOS, and Linux, that whisper.cpp reads audio on stdin and writes text on stdout, and measure Japanese accuracy and latency per model; record the results and the chosen model in design.md, and verify with a manual run in a dev container
- [ ] 1.5 Add the `agent-intercom-audio` package to the repository (its own `package.json` with `extensionKind: ["ui"]` and `"api": "none"`, build, tests, and packaging alongside `agent-intercom`), set `extensionKind: ["workspace"]` and `extensionDependencies` in `agent-intercom`, and verify `npm run typecheck` and `npm test` pass for both packages
- [ ] 1.6 Add CI that builds pinned LGPL FFmpeg with only the needed capture inputs and PCM output and whisper.cpp for each target platform, packages the helper per platform, writes `ThirdPartyNotices.md`, and attaches the FFmpeg source tarball to the GitHub Release, and verify each packaged helper contains its binaries and notices

## 2. Settings and localization

- [ ] 2.1a (P6) Declare the AHP fields (connection mode with default `local`, AHP URL and port) of `agentIntercom.*` configuration in `package.json` (with defaults and range/enum validation), document the settings in README.md, and verify the settings UI shows them
- [ ] 2.1b (P9) Declare the TTS fields (TTS engine, volume, VOICEVOX address, port, and speaker) of `agentIntercom.*` configuration in `package.json` (with defaults and range/enum validation), document the settings in README.md, and verify the settings UI shows them
- [ ] 2.1c (P11) Declare the STT fields (STT engine, microphone, input level) and the conversation language of `agentIntercom.*` configuration in `package.json` (with defaults and range/enum validation), document the settings in README.md, and verify the settings UI shows them
- [ ] 2.1d (P13) Declare the start prompt field of `agentIntercom.*` configuration in `package.json` (with its default), document the setting in README.md, and verify the settings UI shows it
- [ ] 2.1e (P16) Declare the automatic selection sharing field of `agentIntercom.*` configuration in `package.json` (with its default), document the setting in README.md, and verify the settings UI shows it
- [ ] 2.2a (P6) Implement a typed config reader with validation for the AHP settings and verify unit tests show that, in the `manual` mode, a malformed URL scheme, a URL containing a port, or AHP port 70000 is reported as invalid, and that in the `local` mode AHP port 70000 is not reported
- [ ] 2.2b (P9) Extend the typed config reader with validation for the TTS settings and verify unit tests show that an out-of-range volume falls back to the default with an error
- [ ] 2.2c (P11) Extend the typed config reader with validation for the STT settings and the conversation language
- [ ] 2.2d (P13) Extend the typed config reader with the start prompt setting
- [ ] 2.2e (P16) Extend the typed config reader with the automatic selection sharing setting
- [ ] 2.3 Add `vscode.l10n` bundles and `package.nls.json`/`package.nls.ja.json` for English and Japanese with English fallback and verify a test shows the fallback for a missing key and that command titles and setting descriptions are translated

## 3. AHP connection

- [ ] 3.1 Implement the AHP client (connect over TCP or a Unix domain socket / Windows named pipe with an optional `?tkn=` connection token, initialize, answer the server's `ping` requests, subscribe `ahp-root://`, `listSessions`) and verify unit tests against a fake WebSocket server, including an HTTP 403 token rejection and a connection that stays open past 30 seconds of pings
- [ ] 3.2 Implement the Connect command for the `local` mode (QuickPick when several live entries remain, "no local agent host" error) and the `manual` mode, and create-channel (provider, working directories defaulting to `defaultDirectory`, the `isolation: "folder"` config value, and channel creation that does not wait for `session/ready`) and resume-channel flows with Create channel, Resume channel, and Disconnect commands, and verify tests cover both modes, default and custom directories, empty lists, Disconnect leaving the ready state with voice off without an error, and a failed `local` connection showing and logging no connection token, and verify manually that the `local` mode connects to the agent host VS Code runs in the dev container
- [ ] 3.3 Add the "Test AHP connection" command for the selected connection mode, document the `local` mode and the `manual` setup with `code agent host` in README.md, and verify success and failure messages in tests
- [ ] 3.4 Implement local agent host discovery from the VS Code local endpoint registry (user data directory candidates, `schemaVersion` 2 and file name validation, dead PID filtering, deduplication, TCP and socket endpoints) and verify unit tests with fixture registries, including a missing registry and stale entries
- [ ] 3.5 Add set-token and clear-token commands that keep the `manual` mode connection token in `SecretStorage` and verify tests show the token is sent on `manual` connections, not sent after clearing, and never written to settings or logs
- [ ] 3.6 (P18) Implement model selection (QuickPick of the provider's models with name and model source (`vendor`, else `_meta.modelGroupId`), hiding `policyState: disabled`, "Agent host default" when none are reported, a "no usable model" error without creating or resuming the channel when all are disabled, Select model command, last choice per provider in `globalState`, preselected only while still offered, the chosen model supplied for `Message.model`, re-selection when `root/agentsChanged` removes or disables the chosen model, and no further message when no usable model remains) and verify unit tests cover each case
- [ ] 3.7 (P19) Show the agent, model, and model source in the status bar while a channel is attached, and show `chat/error` messages, and verify unit tests cover the shown text with `vendor`, with only `_meta.modelGroupId`, and with neither, and with "Agent host default", and an authentication error

## 4. TTS

- [ ] 4.1 Implement the VOICEVOX engine (`/speakers`, `audio_query`, `synthesis`) and verify unit tests with a stubbed HTTP server
- [ ] 4.2 Implement audio playback in the webview with volume through the default output device and verify manually that volume changes apply
- [ ] 4.3 Implement the speaker selection QuickPick command with preview that does not change the saved speaker and verify with a unit test
- [ ] 4.4 Add the "Test TTS connection" command, document VOICEVOX setup in README.md, and verify success and failure messages in tests

## 5. STT

- [ ] 5.1 Implement capture and recognition in `agent-intercom-audio` per the 1.4 spike (FFmpeg capture with input level, whisper.cpp run only while voice is on, the conversation language as the recognition language, and first-use model download with progress and cancel) and the `SttEngine` implementation in `agent-intercom` that calls the helper's commands, with a microphone selection QuickPick command listing the names FFmpeg reports, and verify unit tests for the command exchange and a failed or cancelled download, and transcription in the conversation language manually in a dev container
- [ ] 5.2 Handle permission denied and missing microphone (fallback to default), document microphone permission setup in README.md, and verify with unit tests on the engine's error paths

## 6. Conversation

- [ ] 6.1a (P5) Implement the conversation controller state machine (not ready, ready, voice on/off) and verify unit tests cover leaving the ready state with voice off when the AHP connection is lost, and turning voice off while staying ready when the TTS engine or STT fails or the audio webview is closed
- [ ] 6.1b (P14) Add a Toggle voice command enabled through a ready context key and verify unit tests cover toggle availability
- [ ] 6.2 Send the start prompt on new sessions only, rendering the editable template, as the first message without waiting for `session/ready`, and verify tests for new, edited, and resumed sessions and that the default template asks the agent to ask one question at a time and wait for the answer, and that the start prompt carries the chosen model as `Message.model`
- [ ] 6.3 Implement sentence-chunked speech, turn-taking (input not accepted from the start of reply playback until the turn ends, nothing is queued or playing, and the tail delay passes), and manual barge-in through an accept-input command and status bar item (cancel playback, drop queued text, cancel the agent's turn on AHP or, when it cannot be cancelled, silence the rest of the turn and send the new message after it ends, keep received text in history) and verify unit tests with fake engines, including a pause between sentences, speech while input is not accepted, and that every sent message carries the chosen model as `Message.model`
- [ ] 6.4 Implement the toggleable conversation log panel (hidden by default) and verify it replays history when opened
- [ ] 6.5 Allow voice in one window at a time through a lock file in the helper's global storage and verify unit tests cover turning voice off in the window that held the lock with a notice and taking over a lock whose owner process is dead

## 7. Editor selection context

- [ ] 7.1 Implement automatic selection attachment to voice input and verify tests for selection present and absent
- [ ] 7.2 Implement mouse-selection detection with debounce and the Yes/No dialog (only when auto-share is off and ready) and verify tests for Yes, No, Yes during an agent turn, keyboard selection, and not-ready

## 8. Integration and docs

- [ ] 8.1 Run an end-to-end session against a real AHP server and VOICEVOX engine (speak, hear reply, interrupt) and verify barge-in behaves as specified
- [ ] 8.2 Verify `npm run typecheck`, `npm run lint`, and `npm test` pass
- [ ] 8.3 Verify the README.md setup steps work from a clean checkout

## Workflow follow-up

- Archive the change after review requirements are satisfied.
