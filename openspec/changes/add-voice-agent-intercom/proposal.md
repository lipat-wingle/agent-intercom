# Proposal

## Why

Developers working with AI coding agents must type every instruction and read every reply. VS Code's Agent Host Protocol (AHP) exposes agents running locally or remotely, but there is no way to talk to them hands-free. This change adds a VS Code extension, Agent Intercom, that lets a developer hold a spoken conversation with an AHP agent while working in the editor.

## What Changes

- Add connection management for an AHP server, including provider discovery, creating a new channel (session) with working directories, and resuming an existing channel chosen from `listSessions`.
- Connect by default, without entering connection details, to the agent host that VS Code already runs in the same environment, found through VS Code's local endpoint registry. Also offer a manual connection (WebSocket `ws://` / `wss://` URL, port, and a connection token kept in secret storage) for an agent host started with `code agent host` elsewhere.
- Let the user choose the agent's model from the models the agent host reports, and show the agent, model, and the model source the agent host reports while a channel is attached.
- Add a TTS capability behind an adapter interface. The MVP ships a VOICEVOX adapter only (address, port, speaker list from `/speakers`, speaker preview).
- Add an STT capability behind an adapter interface. The MVP ships an OS-standard STT adapter only.
- Add audio settings: selected TTS, speaker, output volume; selected STT, microphone, input gain.
- Add a conversation flow: a start prompt (editable template) sent at session start, a voice conversation on/off toggle available once the conversation is ready, and barge-in (human speech interrupts AI speech; the interrupted text remains in the conversation history).
- Add editor text-selection sharing: an auto-share setting (on/off). When on, the current selection is attached as context to every voice input. When off, selecting text prompts a Yes/No dialog asking whether to send it to the conversation.
- Add a conversation log view that shows the STT/TTS exchange and can be toggled on/off.
- Add connection tests for AHP and TTS.
- Localize the extension UI following VS Code's display language, and add a conversation-language setting for the start prompt and speech recognition.

## Capabilities

### New Capabilities

- `ahp-connection`: Connecting to an AHP server, discovering providers, creating and resuming channels, and testing the connection.
- `tts-synthesis`: Pluggable speech synthesis with the VOICEVOX adapter, speaker selection with preview, volume, and TTS connection testing.
- `stt-recognition`: Pluggable speech recognition with the OS-standard adapter, microphone selection, and input gain.
- `voice-conversation`: The spoken conversation loop between the user and the agent: start prompt, voice on/off toggle, barge-in, and the toggleable conversation log.
- `editor-selection-context`: Sharing the editor's text selection with the conversation, either automatically or after Yes/No confirmation.
- `extension-settings`: Settings surface for all configurable fields, UI localization, and the conversation language.

### Modified Capabilities

None. `openspec/specs/` is empty.

## Impact

- New code under `src/` (currently only a stub `extension.ts`): AHP client, TTS/STT adapters, conversation controller, selection watcher, settings, UI.
- `package.json` `contributes` (commands, configuration, views) and likely new runtime dependencies (a WebSocket client; audio capture/playback). Choices are in `design.md`.
- External systems: an AHP server on the same machine (Unix domain socket, Windows named pipe, or TCP) or reachable over the network, and a VOICEVOX engine reachable over the network.
- Reads VS Code's local endpoint registry (`<userDataPath>/agent-host/local-endpoint/entries/`), which holds connection tokens for local agent hosts.
- Open assumptions are recorded in `design.md`.
