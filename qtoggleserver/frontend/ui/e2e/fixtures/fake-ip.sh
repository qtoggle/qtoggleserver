#!/bin/sh
# Stands in for qtoggleOS's qs-ip in the test server: keeps the static settings in the file given as $2.
if [ "$1" = set ]; then
    {
        echo "ADDRESS=$QS_ADDRESS"
        echo "NETMASK=$QS_NETMASK"
        echo "GATEWAY=$QS_GATEWAY"
        echo "DNS=$QS_DNS"
    } > "$2"
else
    [ -f "$2" ] && . "$2"
    echo "QS_ADDRESS=$ADDRESS"
    echo "QS_NETMASK=$NETMASK"
    echo "QS_GATEWAY=$GATEWAY"
    echo "QS_DNS=$DNS"
    echo "QS_ADDRESS_CURRENT=10.0.0.37"
    echo "QS_NETMASK_CURRENT=24"
    echo "QS_GATEWAY_CURRENT=10.0.0.1"
    echo "QS_DNS_CURRENT=10.0.0.2"
fi
