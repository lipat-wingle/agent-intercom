# Spec Delta

## Purpose

Lets the extension connect to an Agent Host Protocol (AHP) server, discover its agent providers, and create or resume a channel (session) with an AI agent.

## ADDED Requirements

### Requirement: Connect to an AHP server

The system SHALL connect to an AHP server in the connection mode selected in settings: `local` (default) or `manual`. In the `local` mode it SHALL find the agent host through the VS Code local endpoint registry. In the `manual` mode it SHALL use a configured connection URL (`ws://` or `wss://`, without a port), a separate port number, and the stored connection token.

#### Scenario: Local agent host discovered

- **WHEN** the connection mode is `local` and the VS Code local endpoint registry contains exactly one live entry
- **THEN** the system connects to that entry's published endpoint with its connection token, completes the AHP initialize handshake, and reports the connection as established without asking the user for any connection details

#### Scenario: Several local agent hosts

- **WHEN** the connection mode is `local` and the registry contains more than one live entry
- **THEN** the system asks the user to choose one and connects to the chosen entry

#### Scenario: No local agent host

- **WHEN** the connection mode is `local` and the registry is missing or has no live entry with a supported schema version
- **THEN** the system refuses to connect and shows an error saying no local agent host was found and that the `manual` mode can be used instead

#### Scenario: Manual connection

- **WHEN** the connection mode is `manual` and the user connects with a valid `ws://` or `wss://` URL and port of a reachable AHP server
- **THEN** the system sends the stored connection token, if any, completes the AHP initialize handshake, and reports the connection as established

#### Scenario: Unsupported URL scheme

- **WHEN** the connection mode is `manual` and the configured URL does not start with `ws://` or `wss://`
- **THEN** the system refuses to connect and shows an error naming the URL setting without showing its value

#### Scenario: Invalid port

- **WHEN** the connection mode is `manual` and the configured port is outside 1-65535
- **THEN** the system refuses to connect and shows an error naming the port setting

#### Scenario: URL contains a port

- **WHEN** the connection mode is `manual` and the configured URL contains a port, such as `ws://host:8080/ahp`
- **THEN** the system refuses to connect and shows an error saying the port belongs in the port setting

#### Scenario: Connection token rejected

- **WHEN** the server rejects the connection token during the connection
- **THEN** the system refuses to connect and shows an error saying the connection token was rejected

#### Scenario: Server unreachable

- **WHEN** the server cannot be reached or the handshake fails
- **THEN** the system reports the connection as failed with the failure reason and does not enter a conversation-ready state

### Requirement: Connection tokens

The system SHALL let the user set and clear the connection token for the `manual` mode through commands, and SHALL store it in VS Code secret storage. In either connection mode, the system SHALL NOT write a connection token, including one inside a connection URL, to settings, logs, error messages, or the conversation log.

#### Scenario: Token set

- **WHEN** the user runs the set-token command and enters a token
- **THEN** the token is stored in secret storage and used by later `manual` connections

#### Scenario: Token cleared

- **WHEN** the user runs the clear-token command
- **THEN** later `manual` connections send no token

#### Scenario: URL contains a connection token

- **WHEN** the connection mode is `manual` and the configured URL has a `tkn` query parameter
- **THEN** the system refuses to connect and shows an error naming the URL setting, without showing its value, saying the token belongs in the set-token command

#### Scenario: Local connection fails

- **WHEN** a `local` connection to an endpoint with a connection token fails
- **THEN** the failure reason shown and logged does not contain the token

### Requirement: Connection loss

The system SHALL detect when an established AHP connection is lost without the user disconnecting, leave the conversation-ready state, turn voice conversation off, and tell the user. The system SHALL NOT reconnect automatically.

#### Scenario: Connection drops during a conversation

- **WHEN** the AHP connection closes or fails while a channel is attached and the user did not run the Disconnect command
- **THEN** the system leaves the conversation-ready state, turns voice conversation off, and shows an error saying the connection was lost and must be reconnected manually

#### Scenario: User disconnects

- **WHEN** the user runs the Disconnect command while a channel is attached
- **THEN** the system closes the connection, leaves the conversation-ready state, and turns voice conversation off without showing an error

### Requirement: Discover agent providers

The system SHALL obtain the list of available AI agent providers by subscribing to `ahp-root://` after connecting.

#### Scenario: Providers listed

- **WHEN** the connection is established and the root subscription returns providers
- **THEN** the system offers those providers for selection when creating a new channel

#### Scenario: No providers

- **WHEN** the root subscription returns no providers
- **THEN** the system tells the user that no agent is available and does not create a channel

### Requirement: Create a new channel

The system SHALL create a new channel for a selected provider and working directories, defaulting the working directories to `defaultDirectory` from the initialize response.

#### Scenario: Default working directory

- **WHEN** the user creates a channel and does not change the working directories
- **THEN** the system uses `defaultDirectory` as the working directory

#### Scenario: Custom working directories

- **WHEN** the user supplies one or more working directories
- **THEN** the channel is created with exactly those directories

### Requirement: Resume an existing channel

The system SHALL let the user resume an existing channel chosen from the result of `listSessions`.

#### Scenario: Resume selected channel

- **WHEN** the user selects a channel from the `listSessions` result
- **THEN** the system attaches to that channel and reaches the conversation-ready state

#### Scenario: No existing channels

- **WHEN** `listSessions` returns no channels
- **THEN** the system tells the user there is nothing to resume and offers to create a new channel

### Requirement: Model selection

The system SHALL let the user choose a model from the selected provider's models in the AHP root state when creating or resuming a channel and through a Select model command while ready. It SHALL send the chosen model as `Message.model` with every message and SHALL remember the last chosen model per provider, preselecting it only while the provider still offers it. It SHALL NOT offer models whose `policyState` is `disabled`.

#### Scenario: Models listed

- **WHEN** the user creates a channel and the provider reports models
- **THEN** the system lists each model with its name and model source and uses the chosen model for the channel's messages

#### Scenario: No models reported

- **WHEN** the provider reports no models
- **THEN** the system offers only "Agent host default", sends messages without `Message.model`, and says the agent host chooses the model

#### Scenario: All models disabled

- **WHEN** the provider reports models and every one has `policyState` `disabled`
- **THEN** the system tells the user that no usable model is available and does not create or resume the channel

#### Scenario: Chosen model removed

- **WHEN** a `root/agentsChanged` action removes the chosen model or sets its `policyState` to `disabled` while a channel is attached
- **THEN** the system tells the user and asks for another model before sending the next message

#### Scenario: No usable model while attached

- **WHEN** the chosen model is removed or disabled while a channel is attached and the provider offers no other model that is not disabled
- **THEN** the system tells the user that no usable model is available and sends no further message

### Requirement: Agent and model visibility

The system SHALL show, while a channel is attached, the agent's display name, the chosen model's name, and the model's source, marked as reported by the agent host. The model source SHALL be the model's `vendor` when present, otherwise its `_meta.modelGroupId`, and SHALL be omitted when neither is present. The system SHALL show `chat/error` messages from the agent host as received.

#### Scenario: Status shown

- **WHEN** a channel is attached with a chosen model
- **THEN** the status bar shows the agent, the model, and the model source

#### Scenario: Agent host default in use

- **WHEN** a channel is attached with "Agent host default"
- **THEN** the status bar shows the agent and "Agent host default" as the model

#### Scenario: No vendor reported

- **WHEN** the chosen model has no `vendor` and has `_meta.modelGroupId` `anthropic`
- **THEN** the model source is shown as `anthropic`

#### Scenario: No model source

- **WHEN** the chosen model has neither `vendor` nor `_meta.modelGroupId`
- **THEN** the status bar shows the agent and the model without a model source

#### Scenario: Agent turn fails

- **WHEN** an agent turn ends with `chat/error`
- **THEN** the system shows the error message from the agent host, including authentication failures

### Requirement: AHP connection test

The system SHALL provide a command that tests the AHP connection in the selected connection mode and reports success or the failure reason.

#### Scenario: Test passes

- **WHEN** the user runs the AHP connection test against a reachable server
- **THEN** the system reports success without creating a channel

#### Scenario: Test fails

- **WHEN** the user runs the AHP connection test against an unreachable server
- **THEN** the system reports failure with the reason
