# agent-intercom

## Development

The dev container starts a [VOICEVOX engine](https://github.com/VOICEVOX/voicevox_engine) next to the workspace. It answers at `http://localhost:50021` from inside the container, for example `curl http://localhost:50021/version`. The first build downloads an image of about 2 GB.

## Supported environments

Voice input is not supported in a VS Code webview in the following environment, found by the spike recorded in `openspec/changes/add-voice-agent-intercom/design.md`:

| Environment                             | Audio playback | Microphone capture | Speech recognition |
| --------------------------------------- | -------------- | ------------------ | ------------------ |
| Windows VS Code with a dev container    | Works          | Denied             | Denied             |
| Desktop VS Code without a dev container | Not checked    | Not checked        | Not checked        |
