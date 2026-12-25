#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Please install Node.js from https://nodejs.org"; exit 1; }
exec node server.js
