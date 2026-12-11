# agent-intercom

## Connecting to an agent host

In the `local` connection mode, the default, Agent Intercom connects to the agent host that VS Code runs in the same environment as the workspace: on your machine in a local window, and on the remote machine in a remote window, such as a dev container. It finds the agent host through VS Code's local endpoint registry, so no connection details are needed. When several agent hosts are running, it asks which one to use.

To connect to an agent host elsewhere, use the `manual` mode:

1. On the machine that runs the agents, start an agent host with a port and a connection token, for example `code agent host --port 8080 --connection-token <token>`. It binds to `localhost` unless `--host` is given, for example `--host 0.0.0.0` to accept connections from other machines.
2. Set `agentIntercom.ahp.connectionMode` to `manual`, and `agentIntercom.ahp.url` and `agentIntercom.ahp.port` to the agent host's address and port, for example `ws://192.0.2.10` and `8080`.
3. Run **Agent Intercom: Set Connection Token** and enter the token.
4. Run **Agent Intercom: Test AHP Connection** to check the settings.

A `ws://` connection is not encrypted. Across a network you do not trust, use `wss://` through a proxy that terminates TLS, or forward the port through SSH.

## Settings

| Setting                            | Default          | Description                                                                                                                                                                                                                 |
| ---------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agentIntercom.ahp.connectionMode` | `local`          | `local` connects to the agent host that VS Code runs in the same environment, found through VS Code's local endpoint registry. `manual` connects to the agent host at `agentIntercom.ahp.url` and `agentIntercom.ahp.port`. |
| `agentIntercom.ahp.url`            | `ws://localhost` | The agent host URL for the `manual` mode. It starts with `ws://` or `wss://` and contains no port and no `tkn` connection token. Not used in the `local` mode.                                                              |
| `agentIntercom.ahp.port`           | `8080`           | The agent host port for the `manual` mode, from 1 to 65535. Not used in the `local` mode.                                                                                                                                   |

Set these settings in your user settings in a local window and in the remote settings in a remote window, such as a dev container; a remote window ignores them in your local user settings. Workspace settings cannot set them, so that a workspace cannot send the connection token to another host.

The `manual` mode sends the connection token set with **Agent Intercom: Set Connection Token**, which keeps it in VS Code's secret storage, not in the settings. **Agent Intercom: Clear Connection Token** removes it.

## Commands

- **Agent Intercom: Connect to Agent Host** connects in the selected connection mode. In the `local` mode it asks which agent host to use when several are running.
- **Agent Intercom: Create Channel** asks for an agent and the working directories, which default to the agent host's default directory, and creates a channel. It connects first when not connected.
- **Agent Intercom: Resume Channel** attaches to a channel the agent host lists. It connects first when not connected.
- **Agent Intercom: Disconnect** closes the connection.
- **Agent Intercom: Test AHP Connection** connects in the selected connection mode, completes the handshake and the root subscription that Connect needs, and reports success or the failure reason. It creates no channel and leaves an open connection as it is.

## Development

The dev container starts a [VOICEVOX engine](https://github.com/VOICEVOX/voicevox_engine) next to the workspace. It answers at `http://localhost:50021` from inside the container, for example `curl http://localhost:50021/version`. The first build downloads an image of about 2 GB.

This repository holds two extensions: `agent-intercom` at the root and its helper `agent-intercom-audio` in [agent-intercom-audio/](agent-intercom-audio/). `npm run compile`, `npm run typecheck`, `npm test`, and `npm run package` cover both (`npm run package` packages the helper without a target, so run `node agent-intercom-audio/scripts/prepare-fallback.mjs` first), and the debug launch and the extension tests load both from the repository. The extension tests run once more with Japanese as the display language, for which `npm test` installs the Japanese language pack from the Visual Studio Marketplace.

## Releasing

[.github/workflows/release.yml](.github/workflows/release.yml) builds and checks both extensions on every pull request that changes the helper. It builds FFmpeg (LGPL, only the capture inputs, the `volume` filter, resampling, and PCM output) and whisper.cpp (every CPU backend variant) for each of `win32-x64`, `darwin-x64`, `darwin-arm64`, `linux-x64`, and `linux-arm64`, with the Linux binaries built against glibc 2.28, the oldest that VS Code supports. A pull request leaves out `darwin-arm64`, because macOS arm64 runners are often too scarce to pick its job up, so that target is first built when a tag is pushed. A package without a target reports through the protocol version command that voice is not supported. The versions, checksums, and FFmpeg's configure options are in [agent-intercom-audio/third-party/versions.json](agent-intercom-audio/third-party/versions.json).

Pushing a tag `v<version>`, where `<version>` is the `version` of both `package.json` files, publishes both extensions to the Visual Studio Marketplace and creates a GitHub Release with the packages and the FFmpeg source tarball. The publish job needs the repository secret `VSCE_PAT`, a Marketplace token for the publisher in `package.json`.

## Supported environments

A VS Code webview cannot capture the microphone. The supported environments are documented when voice input is implemented.
