# Spec Delta

## Purpose

Defines the user-configurable settings of the extension and how they are validated and localized.

## ADDED Requirements

### Requirement: Configurable settings

The system SHALL let the user configure: AHP URL and port; TTS engine, output speaker, volume; VOICEVOX address, port, speaker; STT engine, microphone, input level; start prompt; automatic selection sharing; and display language.

#### Scenario: Setting persisted

- **WHEN** the user changes a setting
- **THEN** the new value is saved and used by subsequent operations

#### Scenario: Defaults

- **WHEN** the user has not configured a setting
- **THEN** the setting has a documented default value

### Requirement: Setting validation

The system SHALL NOT use an invalid stored value, including a malformed URL scheme and a port outside 1-65535. For an invalid AHP URL it SHALL refuse to connect as the ahp-connection spec specifies. For any other invalid value it SHALL use the setting's default value instead and show an error naming the setting.

#### Scenario: Invalid port

- **WHEN** the stored port is 70000
- **THEN** the system uses the default port and shows an error naming the port setting

### Requirement: Display language

The system SHALL show its UI text in the configured display language and fall back to English for untranslated text.

#### Scenario: Language changed

- **WHEN** the user selects a supported display language
- **THEN** the extension's UI text appears in that language

#### Scenario: Missing translation

- **WHEN** a string has no translation in the selected language
- **THEN** the English text is shown
