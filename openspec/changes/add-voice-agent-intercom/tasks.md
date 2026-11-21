# Tasks

## 1. Foundations

- [ ] 1.1 Add `ws` and its types as dependencies and verify `npm run typecheck` passes
- [ ] 1.2 Create the module layout (`ahp/`, `tts/`, `stt/`, `conversation/`, `editor/`, `ui/`, `config/`) with `TtsEngine`/`SttEngine` interfaces and verify `npm run typecheck` passes
- [ ] 1.3 Spike: confirm microphone capture, audio playback, and the OS speech recognizer work from a VS Code webview, including while the webview is hidden after first being shown (`retainContextWhenHidden`), confirm that recognition uses the selected microphone and input level, record the result in design.md and the supported environments in README.md, and verify with a manual run in the Extension Development Host

## 2. Settings and localization

- [ ] 2.1 Declare `agentIntercom.*` configuration in `package.json` (all fields from extension-settings, with defaults and range/enum validation), document the settings in README.md, and verify the settings UI shows them
- [ ] 2.2 Implement a typed config reader with validation and verify unit tests show that an out-of-range volume falls back to the default with an error and that a malformed URL scheme, a URL containing a port, or AHP port 70000 is reported as invalid
- [ ] 2.3 Add `vscode.l10n` bundles and `package.nls.json`/`package.nls.ja.json` for English and Japanese with English fallback and verify a test shows the fallback for a missing key and that command titles and setting descriptions are translated

## 3. AHP connection

- [ ] 3.1 Implement the AHP client (connect, initialize, subscribe `ahp-root://`, `listSessions`) and verify unit tests against a fake WebSocket server
- [ ] 3.2 Implement create-channel (provider, working directories defaulting to `environment.defaultDirectory`) and resume-channel flows with Connect, Create channel, Resume channel, and Disconnect commands and verify tests cover default and custom directories, empty lists, and Disconnect leaving the ready state with voice off without an error
- [ ] 3.3 Add the "Test AHP connection" command, document AHP server setup in README.md, and verify success and failure messages in tests

## 4. TTS

- [ ] 4.1 Implement the VOICEVOX engine (`/speakers`, `audio_query`, `synthesis`) and verify unit tests with a stubbed HTTP server
- [ ] 4.2 Implement audio playback in the webview with volume and an output device selection QuickPick command (obtaining microphone permission through `getUserMedia` before listing devices, so device names are shown) and verify manually that volume changes apply, the list shows device names, and a missing saved output device falls back to the default with a notice
- [ ] 4.3 Implement the speaker selection QuickPick command with preview that does not change the saved speaker and verify with a unit test
- [ ] 4.4 Add the "Test TTS connection" command, document VOICEVOX setup in README.md, and verify success and failure messages in tests

## 5. STT

- [ ] 5.1 Implement the OS-standard STT engine and microphone capture (a microphone selection QuickPick command that obtains microphone permission before listing devices so device names are shown, input level, the conversation language as the recognition language) per the 1.3 spike and verify transcription in the conversation language manually
- [ ] 5.2 Handle permission denied and missing microphone (fallback to default), document microphone permission setup in README.md, and verify with unit tests on the engine's error paths

## 6. Conversation

- [ ] 6.1 Implement the conversation controller state machine (not ready, ready, voice on/off) with a Toggle voice command enabled through a ready context key and verify unit tests cover toggle availability, leaving the ready state with voice off when the AHP connection is lost, and turning voice off while staying ready when the TTS engine or STT fails or the audio webview is closed, and a warning without blocking voice when the TTS engine cannot speak the conversation language
- [ ] 6.2 Send the start prompt on new sessions only, rendering the editable template, and verify tests for new, edited, and resumed sessions and that the default template asks the agent to ask one question at a time and wait for the answer
- [ ] 6.3 Implement sentence-chunked speech and barge-in (cancel playback, drop queued text, cancel the agent's turn on AHP or, when it cannot be cancelled, silence the rest of the turn and send the new message after it ends, keep received text in history) and verify unit tests with fake engines
- [ ] 6.4 Implement the toggleable conversation log panel (hidden by default) and verify it replays history when opened

## 7. Editor selection context

- [ ] 7.1 Implement automatic selection attachment to voice input and verify tests for selection present and absent
- [ ] 7.2 Implement mouse-selection detection with debounce and the Yes/No dialog (only when auto-share is off and ready) and verify tests for Yes, No, Yes during an agent turn, keyboard selection, and not-ready

## 8. Integration and docs

- [ ] 8.1 Run an end-to-end session against a real AHP server and VOICEVOX engine (speak, hear reply, interrupt) and verify barge-in behaves as specified
- [ ] 8.2 Verify `npm run typecheck`, `npm run lint`, and `npm test` pass
- [ ] 8.3 Verify the README.md setup steps work from a clean checkout

## Workflow follow-up

- Archive the change after review requirements are satisfied.
