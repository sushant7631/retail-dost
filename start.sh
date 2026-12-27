#!/bin/sh
# Start the shop on this computer. Needs Node.js 22 or newer.
cd "$(dirname "$0")"
exec node scripts/serve_site.mjs . --port 8080
