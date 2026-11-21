# Spec Delta

## Purpose

Converts agent replies to speech through a replaceable TTS engine, with VOICEVOX as the MVP engine, including speaker selection, preview, and volume control.

## ADDED Requirements

### Requirement: Selectable TTS engine

The system SHALL speak through the TTS engine selected in settings. The MVP SHALL offer VOICEVOX as the only engine, and the engine choice SHALL be extensible without changing conversation behavior.

#### Scenario: VOICEVOX selected

- **WHEN** the selected TTS engine is VOICEVOX
- **THEN** agent replies are synthesized by the configured VOICEVOX engine

#### Scenario: Engine list

- **WHEN** the user opens the TTS engine setting in the MVP
- **THEN** VOICEVOX is the only available choice

#### Scenario: Conversation language not supported by the engine

- **WHEN** the user turns voice on and the selected TTS engine cannot speak the configured conversation language (for example, VOICEVOX with English)
- **THEN** the system shows a warning naming the engine and the language, and turns voice on

### Requirement: VOICEVOX connection settings

The system SHALL let the user configure the VOICEVOX address, port number, and speaker.

#### Scenario: Speaker choices from engine

- **WHEN** the user runs the speaker selection command and the VOICEVOX engine is reachable
- **THEN** the choices are the speakers returned by the engine's `/speakers` endpoint

#### Scenario: Engine unreachable while listing speakers

- **WHEN** the VOICEVOX engine cannot be reached
- **THEN** the system shows an error and keeps the previously saved speaker

### Requirement: Engine loss during a conversation

The system SHALL turn voice conversation off (stopping both listening and speaking) and tell the user when the TTS engine cannot be reached or returns an error response while voice conversation is on. The conversation SHALL stay ready, so the user can turn voice on again once the engine works.

#### Scenario: VOICEVOX becomes unreachable

- **WHEN** voice conversation is on and a synthesis request to VOICEVOX fails because the engine cannot be reached or returns an error response
- **THEN** the system turns voice conversation off and shows an error naming the TTS engine and the failure reason, and agent replies remain readable in the conversation log

### Requirement: Speaker preview

The system SHALL play a sample utterance with a speaker when the user previews it during speaker selection.

#### Scenario: Preview a speaker

- **WHEN** the user requests a preview of a speaker in the selection list
- **THEN** the system plays a sample utterance in that speaker's voice at the configured volume

#### Scenario: Preview does not change the saved speaker

- **WHEN** the user previews a speaker but does not confirm the selection
- **THEN** the saved speaker is unchanged

### Requirement: Output volume and device

The system SHALL play speech at the configured volume and through the selected output speaker.

#### Scenario: Volume applied

- **WHEN** the user changes the volume setting
- **THEN** subsequent speech plays at the new volume

#### Scenario: Selected output speaker missing

- **WHEN** the saved output speaker is no longer available
- **THEN** the system tells the user and plays speech through the default output device

### Requirement: TTS connection test

The system SHALL provide a command that tests the TTS connection and reports success or the failure reason.

#### Scenario: Test passes

- **WHEN** the user runs the TTS connection test and the engine responds
- **THEN** the system reports success

#### Scenario: Test fails

- **WHEN** the engine does not respond
- **THEN** the system reports failure with the reason
