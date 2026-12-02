# agent-intercom

## Development

The dev container starts a [VOICEVOX engine](https://github.com/VOICEVOX/voicevox_engine) next to the workspace. It answers at `http://localhost:50021` from inside the container, for example `curl http://localhost:50021/version`. The first build downloads an image of about 2 GB.

This repository holds two extensions: `agent-intercom` at the root and its helper `agent-intercom-audio` in [agent-intercom-audio/](agent-intercom-audio/). `npm run compile`, `npm run typecheck`, `npm test`, and `npm run package` cover both, and the debug launch and the extension tests load both from the repository.

## Supported environments

A VS Code webview cannot capture the microphone. The supported environments are documented when voice input is implemented.
