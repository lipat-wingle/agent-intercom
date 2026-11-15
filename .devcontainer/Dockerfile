FROM mcr.microsoft.com/devcontainers/typescript-node:5-22-bookworm@sha256:9da9189c17645819064a4e1c4f7e10e9a758a5b7e6ca6ad3ec39c52ad0015dd3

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
