#!/bin/sh
# Keeps the time zone in a file, instead of changing that of the machine. Usage: fake-timezone.sh get|set <file>

if [ "$1" = set ]; then
    echo "$QS_TIMEZONE" > "$2"
elif [ -f "$2" ]; then
    echo "QS_TIMEZONE=$(cat "$2")"
else
    echo "QS_TIMEZONE=Etc/GMT+3"
fi
