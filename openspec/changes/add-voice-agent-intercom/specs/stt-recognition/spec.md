# Spec Delta

## Purpose

Converts the user's spoken input to text through a replaceable STT engine, with the OS-standard recognizer as the MVP engine, including microphone and input level settings.

## ADDED Requirements

### Requirement: Selectable STT engine

The system SHALL recognize speech through the STT engine selected in settings. The MVP SHALL offer the OS-standard recognizer as the only engine, and the engine choice SHALL be extensible without changing conversation behavior.

#### Scenario: OS-standard engine selected

- **WHEN** the selected STT engine is the OS-standard recognizer
- **THEN** the user's speech is transcribed by it

#### Scenario: Engine list

- **WHEN** the user opens the STT engine setting in the MVP
- **THEN** the OS-standard recognizer is the only available choice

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

The system SHALL deliver each finalized transcription as a user message to the conversation.

#### Scenario: Utterance finalized

- **WHEN** the recognizer finalizes an utterance
- **THEN** the text is sent to the agent as a user message

#### Scenario: Nothing recognized

- **WHEN** the recognizer produces no text for a captured sound
- **THEN** no message is sent

### Requirement: Recognition failure reporting

The system SHALL report STT failures, including denied microphone permission, to the user.

#### Scenario: Permission denied

- **WHEN** the OS denies microphone access
- **THEN** the system shows an error explaining that microphone access is required and keeps voice conversation off

#### Scenario: Recognizer or microphone fails during a conversation

- **WHEN** voice conversation is on and the recognizer reports an error or the microphone in use becomes unavailable
- **THEN** the system turns voice conversation off (stopping both listening and speaking), stays ready, and shows an error naming the STT failure
