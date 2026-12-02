# Spec Delta

## Purpose

Converts the user's spoken input to text through a replaceable STT engine, with whisper.cpp running on the user's machine as the MVP engine, including microphone and input level settings.

## ADDED Requirements

### Requirement: Selectable STT engine

The system SHALL recognize speech through the STT engine selected in settings. The MVP SHALL offer whisper.cpp as the only engine, and the engine choice SHALL be extensible without changing conversation behavior.

#### Scenario: whisper.cpp selected

- **WHEN** the selected STT engine is whisper.cpp
- **THEN** the user's speech is transcribed by it

#### Scenario: Engine list

- **WHEN** the user opens the STT engine setting in the MVP
- **THEN** whisper.cpp is the only available choice

### Requirement: Local capture in remote workspaces

The system SHALL capture speech from a microphone on the machine where the VS Code window runs, also when the workspace is in a dev container or on a Remote-SSH host, with only `agent-intercom` installed by the user. When the workspace side stops answering, the local helper SHALL stop capturing, cancel a model download, and release the voice lock; when the helper stops answering, the system SHALL turn voice conversation off or end the turn-on attempt and show an error.

#### Scenario: Dev container workspace

- **WHEN** the workspace is open in a dev container whose configuration lists only `agent-intercom` and the user turns voice on
- **THEN** speech is captured from the local machine's microphone and transcribed

#### Scenario: Remote workspace lost

- **WHEN** voice is on or being turned on and the dev container stops or the Remote-SSH connection drops while the local window stays open
- **THEN** within a few seconds the local helper stops capturing, cancels a model download if one runs, and releases the voice lock

#### Scenario: Helper stops answering

- **WHEN** voice is on or being turned on, including the model download, and the helper's periodic calls stop arriving, for example after a short Remote-SSH disconnect that the workspace extension host survived
- **THEN** the system turns voice conversation off, ends the turn-on attempt, including a download, so the voice toggle is available again, stays ready, and shows an error

#### Scenario: Platform without a helper build

- **WHEN** the user turns voice on or opens the microphone list on a platform that has no helper build for it
- **THEN** voice stays off and the system tells the user that voice is not supported on that platform

### Requirement: Speech model download

The system SHALL download the speech recognition model on first use when it is not on the user's machine, show the download progress, let the user cancel it from the progress display, and keep voice conversation off until the download completes. The voice toggle SHALL be unavailable while the download runs. A downloaded model SHALL be shared by all windows and workspaces of the same VS Code user data directory on the machine.

#### Scenario: First use

- **WHEN** the user turns voice on and the model is not on the machine
- **THEN** the system downloads it with progress shown and turns voice on when the download completes

#### Scenario: Voice toggle during the download

- **WHEN** the model download is running
- **THEN** the voice toggle is unavailable, and the user can stop the download only through its progress display

#### Scenario: Conversation stops being ready during the download

- **WHEN** the conversation leaves the ready state, for example because the AHP connection is lost, while the model download runs
- **THEN** the system cancels the download and keeps voice conversation off

#### Scenario: Download fails or is cancelled

- **WHEN** the model download fails or the user cancels it
- **THEN** the system keeps voice conversation off, stays ready, and shows an error naming the failure unless the user cancelled; a download the system cancels, for example on a voice lock takeover or when leaving the ready state, shows only the notice its own scenario specifies

#### Scenario: Model already downloaded

- **WHEN** the model was downloaded earlier in any window or workspace of the same VS Code user data directory on the machine
- **THEN** voice turns on without a download

### Requirement: Recognition language

The system SHALL recognize speech in the configured conversation language.

#### Scenario: Conversation language applied

- **WHEN** the conversation language is Japanese
- **THEN** the recognizer transcribes speech as Japanese

### Requirement: Microphone selection and input level

The system SHALL capture speech from the selected microphone at the configured input level.

#### Scenario: Microphone chosen

- **WHEN** the user selects a microphone
- **THEN** subsequent voice input is captured from that device

#### Scenario: Selected microphone missing

- **WHEN** the saved microphone is no longer available
- **THEN** the system tells the user and falls back to the default microphone

### Requirement: Recognized text delivery

The system SHALL deliver each finalized transcription as a user message to the conversation, except a transcription the voice-conversation spec's turn-taking requirement drops because input is not accepted.

#### Scenario: Utterance finalized

- **WHEN** the recognizer finalizes an utterance
- **THEN** the text is sent to the agent as a user message

#### Scenario: Short noise

- **WHEN** a captured sound is shorter than the minimum speech duration and does not continue an utterance closed at the maximum length whose transcript has text
- **THEN** it is not recognized and no message is sent

#### Scenario: Utterance longer than the maximum length

- **WHEN** the user keeps speaking past the maximum utterance length for longer than the minimum speech duration
- **THEN** the speech up to the maximum length is sent and the user is told that the rest was not sent

#### Scenario: Nothing recognized

- **WHEN** the recognizer produces no text for a captured sound
- **THEN** no message is sent

### Requirement: Recognition failure reporting

The system SHALL report STT failures, including denied microphone permission, to the user.

#### Scenario: Permission denied

- **WHEN** the OS denies microphone access and the microphone cannot be opened
- **THEN** the system shows an error explaining that microphone access is required and keeps voice conversation off

#### Scenario: Microphone delivers only silence

- **WHEN** voice conversation is on and the microphone delivers only digital silence for the first few seconds of a capture
- **THEN** the system shows a notice asking the user to check the OS microphone permission, the device, and the input level, and keeps voice conversation on

#### Scenario: Recognizer or microphone fails during a conversation

- **WHEN** voice conversation is on and the recognizer reports an error or the microphone in use becomes unavailable
- **THEN** the system turns voice conversation off (stopping both listening and speaking), stays ready, and shows an error naming the STT failure
