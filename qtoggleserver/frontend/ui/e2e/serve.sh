#!/bin/sh
# Start a fresh qtoggleserver for the end-to-end tests; QTOGGLESERVER overrides the server command.
rm -f e2e/.data*.json
exec "${QTOGGLESERVER:-../../../.venv/bin/qtoggleserver}" -c e2e/server.conf
