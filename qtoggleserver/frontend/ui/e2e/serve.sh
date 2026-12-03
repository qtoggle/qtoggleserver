#!/bin/sh
# Start a fresh qtoggleserver for the end-to-end tests; QTOGGLESERVER overrides the server command.
rm -f e2e/.data*.json
# The test peripheral driver lives in e2e/fixtures.
export PYTHONPATH="e2e/fixtures${PYTHONPATH:+:$PYTHONPATH}"
exec "${QTOGGLESERVER:-../../../.venv/bin/qtoggleserver}" -c e2e/server.conf
