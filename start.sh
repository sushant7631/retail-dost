#!/bin/sh
# One command to install (the first time) and start Retail Dost.
set -e
cd "$(dirname "$0")"

if [ ! -d node_modules ]; then
  echo "Installing the pieces Retail Dost needs. This happens once."
  npm install
fi

echo "Starting Retail Dost."
exec node index.js
