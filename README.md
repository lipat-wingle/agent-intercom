# agent-intercom

## Development

The dev container starts a [VOICEVOX engine](https://github.com/VOICEVOX/voicevox_engine) next to the workspace. It answers at `http://localhost:50021` from inside the container, for example `curl http://localhost:50021/version`. The first build downloads an image of about 2 GB.

## Supported environments

A VS Code webview cannot capture the microphone. The supported environments are documented when voice input is implemented.
