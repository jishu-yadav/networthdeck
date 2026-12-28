#!/bin/sh
set -e

echo "[networthdeck] Syncing PostgreSQL schema..."
/opt/prisma/node_modules/.bin/prisma db push --schema=./prisma/schema.prisma --skip-generate

echo "[networthdeck] Starting NetWorthDeck Next.js server..."
exec node server.js
