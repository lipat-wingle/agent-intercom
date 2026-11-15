FROM mcr.microsoft.com/devcontainers/typescript-node:1-22-bookworm@sha256:7c2e711a4f7b02f32d2da16192d5e05aa7c95279be4ce889cff5df316f251c1d

# Virtual display and libraries required to run extension tests with @vscode/test-electron
RUN apt-get update \
    && export DEBIAN_FRONTEND=noninteractive \
    && apt-get install -y --no-install-recommends \
        xvfb \
        xauth \
        libgtk-3-0 \
        libgbm1 \
        libnss3 \
        libasound2 \
        libxss1 \
        libatk-bridge2.0-0 \
        libdrm2 \
        libxkbcommon0 \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*
