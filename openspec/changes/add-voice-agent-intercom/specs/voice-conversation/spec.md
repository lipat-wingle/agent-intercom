# Spec Delta

## Purpose

Runs the spoken conversation between the user and the AI agent, including the start prompt, the voice on/off toggle, turn-taking with manual barge-in, one voice window at a time, and a toggleable view of the exchange.

## ADDED Requirements

### Requirement: Start prompt

The system SHALL send the configured start prompt to the agent when a new session starts. The prompt SHALL come from an editable template whose default tells the agent to speak in the configured conversation language, to reply in a form suited to speech synthesis, to consider the text selection when a reference such as "here" is ambiguous, and to ask at most one question at a time and then stop and wait for the user's answer.

#### Scenario: New session

- **WHEN** a new channel is created
- **THEN** the start prompt is sent before any voice input

#### Scenario: Edited template

- **WHEN** the user edits the start prompt template and starts a new session
- **THEN** the edited prompt is sent

#### Scenario: Resumed session

- **WHEN** an existing channel is resumed
- **THEN** the start prompt is not sent again

### Requirement: Voice conversation toggle

The system SHALL let the user turn voice conversation on and off once the conversation is ready, and SHALL NOT allow turning it on before then. The toggle SHALL be unavailable while the speech recognition model downloads, as the stt-recognition spec specifies.

#### Scenario: Not ready

- **WHEN** no channel is attached
- **THEN** the voice toggle is unavailable

#### Scenario: Turn on

- **WHEN** the conversation is ready and the user turns voice on
- **THEN** the system starts listening and speaks agent replies

#### Scenario: Turn off

- **WHEN** the user turns voice off
- **THEN** the system stops listening and stops speaking, and agent replies remain readable in the conversation log

#### Scenario: Audio view closed

- **WHEN** voice conversation is on and the user closes the audio webview view
- **THEN** the system turns voice conversation off (stopping both listening and speaking), stays ready, and shows an error saying the audio view was closed

### Requirement: Turn-taking

The system SHALL keep voice on/off and input acceptance as separate states. While voice is on, the system SHALL NOT accept voice input while an agent turn is in progress, whatever message or client started it, while a message waits to be sent, or while reply speech is queued or any speech, including a speaker preview, is playing, unless the user accepts input manually, in which case it SHALL accept input once no speech plays and a short delay has passed since speech last played, or at once when no speech played within that delay, until the first utterance after that is recognized with text, a message is sent, or speech starts playing, and SHALL NOT send speech that is captured or finishes recognition while input is not accepted. It SHALL accept input again automatically after the agent's turn has ended, no reply speech is queued, no speech plays, no message waits to be sent, and a short delay has passed since then. A shared selection held after a manual barge-in SHALL NOT count as a message waiting to be sent for these conditions.

#### Scenario: User speaks while the reply is generated

- **WHEN** voice is on, a recognized utterance was sent, the agent has not yet spoken any of its reply, and the user speaks without accepting input manually
- **THEN** no message is sent

#### Scenario: User speaks during a reply

- **WHEN** voice is on, an agent reply is being spoken, and the user speaks without accepting input manually
- **THEN** no message is sent

#### Scenario: Utterance recognized after the previous one was sent

- **WHEN** the user says two utterances in a row and the second finishes recognition after the first was sent
- **THEN** only the first is sent

#### Scenario: Speech started before input is accepted again

- **WHEN** the user starts speaking before input is accepted again automatically and keeps speaking after it is
- **THEN** that utterance is not sent

#### Scenario: Reply to a message not sent by voice

- **WHEN** voice is on, the agent's reply to the start prompt or to a shared selection is being generated or spoken, and the user speaks without accepting input manually
- **THEN** no message is sent

#### Scenario: Turn started by another client

- **WHEN** voice is on, input is accepted, and another client such as VS Code's chat starts a turn on the same session
- **THEN** input is not accepted from the first event of that turn until the conditions of this requirement accept it again

#### Scenario: Voice turned on during a turn

- **WHEN** the user turns voice on while an agent turn is in progress
- **THEN** input is not accepted until the conditions of this requirement accept it again

#### Scenario: Speaker preview while voice is on

- **WHEN** voice is on, input is accepted, and the user previews a speaker
- **THEN** input is not accepted while the preview plays, and the preview is not sent as a message

#### Scenario: Pause between sentences

- **WHEN** playback pauses between sentences and the agent's turn has not ended
- **THEN** input stays not accepted

#### Scenario: Reply ended

- **WHEN** the agent's turn has ended and every other condition of this requirement holds
- **THEN** input is accepted again after the delay

### Requirement: Barge-in

The system SHALL let the user accept input manually while a reply is being generated or spoken, through a command. The command SHALL be available only while voice is on, a reply is being generated or spoken, input is not accepted, no earlier barge-in is waiting for input to be accepted, and no recognized utterance waits to be sent, and its status bar item SHALL be shown exactly while the command is available. Doing so SHALL stop speaking and give priority to the user's input. Text that was not spoken because of the interruption SHALL remain available in the conversation history.

#### Scenario: User interrupts

- **WHEN** the agent reply is being spoken and the user accepts input manually
- **THEN** speech playback stops, queued text is dropped, and the system captures the user's input once playback has stopped and the tail delay has passed

#### Scenario: Reply still generating

- **WHEN** the user interrupts while the agent's reply is still being generated and AHP supports cancelling the turn
- **THEN** the system cancels the agent's turn, keeps the text received so far in the conversation log, does not speak any further text of the interrupted turn, and sends the user's new message after the cancelled turn has ended

#### Scenario: Reply still generating and turn cannot be cancelled

- **WHEN** the user interrupts while the agent's reply is still being generated and AHP does not support cancelling the turn
- **THEN** the system does not speak any further text of the interrupted turn, keeps that text in the conversation log, and sends the user's new message after the current turn ends

#### Scenario: User speaks again while the new message waits

- **WHEN** the user interrupted a turn, spoke, and speaks again before that turn ends
- **THEN** only the first new utterance is sent after the turn ends, and input stays not accepted until the reply to it has been spoken unless the user accepts input manually

#### Scenario: Voice turned off while the new message waits

- **WHEN** the user interrupted a turn and spoke, and voice turns off or the conversation leaves the ready state before that turn ends
- **THEN** the new message is not sent

#### Scenario: Interrupted text kept

- **WHEN** playback was interrupted
- **THEN** all agent reply text received, including the unspoken part, is still visible in the conversation log

### Requirement: One voice window at a time

The system SHALL allow voice conversation to be on in at most one window of the same VS Code user data directory on a machine at a time.

#### Scenario: Voice turned on in another window

- **WHEN** voice is on in one window and the user turns voice on in another window
- **THEN** the first window turns voice off and tells the user, and voice turns on in the second window

#### Scenario: Voice turned on in another window after it was turned off

- **WHEN** voice was turned on and then off in one window and the user turns voice on in another window
- **THEN** voice turns on in the second window and the first window shows no notice

#### Scenario: Voice turned on in another window after a failed attempt

- **WHEN** an attempt to turn voice on in one window ended with voice still off, for example because the model download was cancelled, and the user turns voice on in another window
- **THEN** voice turns on in the second window and the first window shows no notice

#### Scenario: Voice turned on in another window during the model download

- **WHEN** one window is downloading the speech recognition model after the user turned voice on, and the user turns voice on in another window
- **THEN** the first window cancels its download, keeps voice off, and tells the user, and the second window downloads the model and turns voice on when the download completes

#### Scenario: Window with voice on ended unexpectedly

- **WHEN** the window that had voice on ended without turning voice off and the user turns voice on in another window
- **THEN** voice turns on in the other window

### Requirement: Conversation log view

The system SHALL show the exchange of recognized user speech and the full text of agent replies, whether or not they were spoken, in a dialog that the user can show or hide. It SHALL be hidden by default.

#### Scenario: Show log

- **WHEN** the user turns the conversation log on
- **THEN** the dialog shows the exchange so far and new entries as they arrive

#### Scenario: Hide log

- **WHEN** the user turns the conversation log off
- **THEN** the dialog is hidden and the conversation continues unaffected
