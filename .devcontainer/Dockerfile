FROM mcr.microsoft.com/devcontainers/typescript-node:1-22-bookworm

# @vscode/test-electron で拡張のテストを実行するための仮想ディスプレイと依存ライブラリ
RUN apt-get update \
    && export DEBIAN_FRONTEND=noninteractive \
    && apt-get install -y --no-install-recommends \
        xvfb \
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
