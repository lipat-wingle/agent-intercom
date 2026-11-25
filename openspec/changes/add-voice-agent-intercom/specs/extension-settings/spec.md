# Spec Delta

## Purpose

Defines the user-configurable settings of the extension and how they are validated and localized.

## ADDED Requirements

### Requirement: Configurable settings

The system SHALL let the user configure: AHP connection mode, and for the `manual` mode the AHP URL and port; TTS engine, output speaker, volume; VOICEVOX address, port, speaker; STT engine, microphone, input level; start prompt; automatic selection sharing; and conversation language. The `manual` mode connection token SHALL be kept in secret storage, not in settings, as the ahp-connection spec specifies.

#### Scenario: Setting persisted

- **WHEN** the user changes a setting
- **THEN** the new value is saved and used by subsequent operations

#### Scenario: Defaults

- **WHEN** the user has not configured a setting
- **THEN** the setting has a documented default value

### Requirement: Setting validation

The system SHALL NOT use an invalid stored value, including a malformed URL scheme and a port outside 1-65535. For an invalid AHP URL or AHP port in the `manual` mode it SHALL refuse to connect as the ahp-connection spec specifies. In the `local` mode it SHALL neither validate nor report the AHP URL and port. For any other invalid value it SHALL use the setting's default value instead and show an error naming the setting.

#### Scenario: Invalid port

- **WHEN** the connection mode is `manual` and the stored AHP port is 70000
- **THEN** the system refuses to connect and shows an error naming the AHP port setting

#### Scenario: Unused AHP port in the local mode

- **WHEN** the connection mode is `local` and the stored AHP port is 70000
- **THEN** the system connects in the `local` mode without an error about the AHP port setting

#### Scenario: Other invalid value

- **WHEN** the stored output volume is outside its allowed range
- **THEN** the system uses the default volume and shows an error naming the volume setting

### Requirement: UI language

The system SHALL show its UI text in VS Code's display language and fall back to English for untranslated text.

#### Scenario: Language changed

- **WHEN** VS Code's display language is a supported language
- **THEN** the extension's UI text appears in that language

#### Scenario: Missing translation

- **WHEN** a string has no translation in the selected language
- **THEN** the English text is shown

### Requirement: Conversation language

The system SHALL provide a conversation-language setting, independent of the UI language, that sets the language the agent is asked to speak in and the language speech is recognized in. The value SHALL be one of a fixed set of supported languages.

#### Scenario: Conversation language differs from UI language

- **WHEN** VS Code's display language is English and the conversation language is Japanese
- **THEN** the UI text is English, the start prompt asks the agent to speak Japanese, and speech is recognized as Japanese
