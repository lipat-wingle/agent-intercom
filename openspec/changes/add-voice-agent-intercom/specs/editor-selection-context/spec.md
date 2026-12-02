# Spec Delta

## Purpose

Lets the user give the agent the text they have selected in the editor, either automatically with each voice input or after explicit confirmation.

## ADDED Requirements

### Requirement: Automatic selection sharing

When automatic sharing is on, the system SHALL attach the current editor text selection as context to every voice input.

#### Scenario: Selection present

- **WHEN** automatic sharing is on, text is selected, and the user speaks
- **THEN** the selected text is sent with the spoken message

#### Scenario: No selection

- **WHEN** automatic sharing is on, nothing is selected, and the user speaks
- **THEN** the message is sent without selection context

### Requirement: Confirmation on mouse selection

When automatic sharing is off and conversation is ready, the system SHALL ask the user Yes or No whether to send the selected text to the conversation after text is selected with the mouse.

#### Scenario: User answers Yes

- **WHEN** the user selects text with the mouse and answers Yes
- **THEN** the selected text is sent to the conversation

#### Scenario: Agent turn in progress

- **WHEN** the user answers Yes while the agent's turn is still in progress
- **THEN** the selected text is sent after the current turn ends and its reply speech has finished playing or been stopped, after any waiting barge-in message and any selection that started waiting before it, each in its own turn

#### Scenario: Reply still spoken after the turn ended

- **WHEN** the user answers Yes after the agent's turn has ended while its reply is still spoken
- **THEN** the selected text is sent once the reply speech has finished playing or been stopped, not in a pause between sentences

#### Scenario: Manual barge-in while a selection waits

- **WHEN** the user answered Yes during a turn, then accepts input manually, and the interrupted turn ends before the user speaks
- **THEN** the selection is not sent until the user's next utterance has been sent, the user shares another selection, or voice turns off

#### Scenario: Conversation stops being ready while the selection waits

- **WHEN** the user answered Yes during a turn and the conversation leaves the ready state before the selection is sent
- **THEN** the selection is not sent

#### Scenario: User answers No

- **WHEN** the user selects text with the mouse and answers No
- **THEN** nothing is sent

#### Scenario: Non-mouse selection

- **WHEN** a selection changes by keyboard or by command
- **THEN** no dialog is shown

#### Scenario: Not ready

- **WHEN** no channel is attached and text is selected
- **THEN** no dialog is shown

### Requirement: Automatic sharing setting

The system SHALL provide a setting that turns automatic selection sharing on or off, and SHALL NOT show the confirmation dialog while it is on.

#### Scenario: Setting on

- **WHEN** automatic sharing is on and the user selects text with the mouse
- **THEN** no dialog is shown
