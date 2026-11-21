# Spec Delta

## Purpose

Lets the extension connect to an Agent Host Protocol (AHP) server, discover its agent providers, and create or resume a channel (session) with an AI agent.

## ADDED Requirements

### Requirement: Connect to an AHP server

The system SHALL connect to an AHP server using a configured connection URL (`ws://` or `wss://`, without a port) and a separate port number.

#### Scenario: Successful connection

- **WHEN** the user connects with a valid `ws://` or `wss://` URL and port of a reachable AHP server
- **THEN** the system completes the AHP initialize handshake and reports the connection as established

#### Scenario: Unsupported URL scheme

- **WHEN** the configured URL does not start with `ws://` or `wss://`
- **THEN** the system refuses to connect and shows an error naming the invalid URL

#### Scenario: Invalid port

- **WHEN** the configured port is outside 1-65535
- **THEN** the system refuses to connect and shows an error naming the port setting

#### Scenario: URL contains a port

- **WHEN** the configured URL contains a port, such as `ws://host:8080/ahp`
- **THEN** the system refuses to connect and shows an error saying the port belongs in the port setting

#### Scenario: Server unreachable

- **WHEN** the server cannot be reached or the handshake fails
- **THEN** the system reports the connection as failed with the failure reason and does not enter a conversation-ready state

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

The system SHALL create a new channel for a selected provider and working directories, defaulting the working directories to `environment.defaultDirectory` from the initialize response.

#### Scenario: Default working directory

- **WHEN** the user creates a channel and does not change the working directories
- **THEN** the system uses `environment.defaultDirectory` as the working directory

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

### Requirement: AHP connection test

The system SHALL provide a command that tests the AHP connection settings and reports success or the failure reason.

#### Scenario: Test passes

- **WHEN** the user runs the AHP connection test against a reachable server
- **THEN** the system reports success without creating a channel

#### Scenario: Test fails

- **WHEN** the user runs the AHP connection test against an unreachable server
- **THEN** the system reports failure with the reason
