#!/bin/sh
# Start a fresh qtoggleserver for the tests to add as a slave device; QTOGGLESERVER overrides the server command.
rm -f e2e/.slave-data*.json
exec "${QTOGGLESERVER:-../../../.venv/bin/qtoggleserver}" -c e2e/slave.conf
