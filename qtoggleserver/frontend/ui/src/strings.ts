/** All user-facing text, kept in one place so translations can be added later. API error texts are in `api/`. */
export const strings = {
    appName: 'qToggleServer',

    sections: {
        dashboard: 'Dashboard',
        ports: 'Ports',
        devices: 'Devices',
        peripherals: 'Peripherals',
        eventHandlers: 'Event Handlers',
        settings: 'Settings'
    },
    settings: {
        browser: 'This Device',
        browserDescription: 'These settings are kept on this device only.',
        theme: 'Theme',
        themes: {light: 'Light', dark: 'Dark', auto: 'System'},
        mobileScreenMode: 'Mobile Screen Mode',
        mobileScreenModes: {auto: 'Auto', always: 'Always', never: 'Never'},
        scalingFactor: 'UI Scaling Factor',
        effectsDisabled: 'Disable Effects',
        appVersion: 'App Version'
    },
    pwa: {
        updateAvailable: 'A new version is available.',
        reload: 'Reload',
        installPrompt: 'Install the app?',
        install: 'Install',
        installApp: 'Install App',
        installDescription: 'Adds the app to this device, to run in its own window.'
    },
    pageBar: {
        up: 'Up',
        back: 'Back to %(name)s',
        collapseSidebar: 'Collapse Sidebar',
        expandSidebar: 'Expand Sidebar',
        more: 'More Actions'
    },
    lists: {
        sortBy: 'Sort by %(column)s',
        showCards: 'Show as Cards',
        showList: 'Show as a List'
    },
    ports: {
        searchDevices: 'Search Devices...',
        searchPorts: 'Search Ports...',
        offlineDevices: 'Offline Devices',
        noDevices: 'No devices match.',
        noPorts: 'No ports.',
        noMatches: 'Nothing matches.',
        mainDevice: 'Main Device',
        statuses: {
            'main': 'Main Device',
            'online': 'Online',
            'permanently-offline': 'Offline, and Never Checked',
            'offline': 'Offline',
            'disabled': 'Disabled',
            'unavailable': 'Not Available'
        },
        writable: 'Writable',
        virtual: 'Virtual',
        columns: {
            status: 'Status', name: 'Name', peripheral: 'Peripheral', value: 'Value', type: 'Type', flags: 'Flags'
        },
        portCount: {one: '1 port', many: '%(count)s ports'},
        filtersButton: 'Filters',
        resetFilters: 'Reset Filters',
        groups: {
            type: 'Group',
            rename: 'Rename Group',
            reset: 'Reset Group Name',
            name: 'Name',
            hint: 'Groups come from port ids. The name only changes how the group shows, for everyone.',
            save: 'Save',
            cancel: 'Cancel',
            saveFailed: 'Saving the group name failed.',
            searchAll: 'Search All Ports',
            searchAllPlaceholder: 'Search All Ports...'
        },
        filters: {
            all: 'All',
            online: 'Online Status',
            offline: 'Offline',
            onlineChoice: 'Online',
            enabled: 'Enabled Status',
            disabledChoice: 'Disabled',
            enabledChoice: 'Enabled',
            type: 'Type',
            boolean: 'Boolean',
            number: 'Number',
            writable: 'Writable',
            readOnly: 'Read-Only',
            writableChoice: 'Writable',
            virtual: 'Virtual',
            virtualChoice: 'Virtual',
            real: 'Real'
        },
        add: {
            button: 'Add',
            title: 'Add Virtual Port',
            id: 'Identifier',
            idPlaceholder: 'my_port_1',
            invalidId: 'Only letters, digits, hyphens, underscores and dots are permitted.',
            reservedId: 'This identifier is reserved.',
            slaveId: 'This identifier is reserved for the ports of device "%(device)s".',
            type: 'Type',
            min: 'Minimum Value',
            max: 'Maximum Value',
            integer: 'Integer',
            step: 'Step',
            cancel: 'Cancel',
            submit: 'Add'
        },
        form: {
            device: 'Device',
            deviceDescription: 'Device to which the port belongs.',
            peripheral: 'Peripheral',
            peripheralDescription: 'Peripheral to which the port belongs.',
            history: 'History',
            remove: 'Remove Port',
            removeTitle: 'Remove port %(name)s?',
            removeText: 'This virtual port and its value will be deleted.',
            removeAction: 'Remove Port',
            updated: 'Port has been updated.',
            invalidValue: 'Invalid value.'
        },
        history: {
            title: 'History',
            pageTitle: '%(port)s History',
            noHistory: 'Port history is not available.',
            loading: 'Loading...',
            noData: 'No history in this period.',
            loadFailed: 'Loading the history failed.',
            retry: 'Retry',
            window: 'Time Window',
            custom: 'Custom',
            previous: 'Previous Period',
            next: 'Next Period',
            now: 'Now',
            resetZoom: 'Last Day',
            zoomHint: 'Drag to move through time. Scroll to zoom, or Shift and drag over an area to zoom into it.',
            zoomHintTouch: 'Drag to move through time. Pinch to zoom.',
            options: 'Options',
            smooth: 'Smooth Lines',
            fillArea: 'Fill Area',
            showDataPoints: 'Show Data Points',
            pointsOff: 'Off',
            pointsAuto: 'Auto',
            pointsOn: 'On',
            max: 'Maximum Value',
            min: 'Minimum Value',
            limitDescription: 'Leave empty for automatic adjustment.',
            on: 'On',
            off: 'Off',
            windows: {
                60: '1 minute',
                600: '10 minutes',
                3600: '1 hour',
                86400: '1 day',
                604800: '1 week',
                2678400: '1 month',
                31622400: '1 year',
                315532800: '10 years'
            } as Record<number, string>,
            windowsShort: {
                60: '1m',
                600: '10m',
                3600: '1h',
                86400: '1d',
                604800: '1w',
                2678400: '1M',
                31622400: '1Y',
                315532800: '10Y'
            } as Record<number, string>
        }
    },
    attrdefs: {
        // Keys are the group names in lowercase, as attribute definitions name them.
        groups: {
            value: {title: 'Value', description: 'The current value of the port.'},
            general: {title: 'General', description: 'Identity and state.'},
            limits: {title: 'Limits', description: 'The values this port accepts.'},
            expressions: {title: 'Expressions', description: 'Work out the value, or change it on the way in or out.'},
            writing: {title: 'Writing', description: 'What to do when a write does not go through.'},
            history: {title: 'History', description: 'How often values are saved, and for how long.'},
            connection: {title: 'Connection', description: 'How this server talks to the device.'},
            security: {title: 'Security', description: 'The passwords that protect the device.'},
            time: {title: 'Time', description: 'The clock of the device and how long it has been up.'},
            network: {title: 'Network', description: 'The address of the device and the Wi-Fi network it joins.'},
            system: {title: 'System', description: 'Load and health of the device.'},
            advanced: {title: 'Advanced', description: 'Features, configuration and virtual ports.'},
            other: {title: 'Other', description: 'Settings that this device or port adds itself.'}
        } as Record<string, {title: string, description: string}>,
        updatedMeanwhile: 'Value has been updated in the meantime.',
        provisioned: 'Value will be provisioned when device gets back online.',
        validation: {
            integer: 'Value must be a valid integer number.',
            real: 'Value must be a valid real number.',
            minValue: 'Value must be at least %(min)s.',
            maxValue: 'Value must be at most %(max)s.',
            multiple: 'Value must be %(min)s + a multiple of %(step)s.',
            minLength: 'Enter a text of at least %(count)s characters.',
            maxLength: 'Enter a text of at most %(count)s characters.',
            pattern: 'Value has an invalid format.',
            required: 'This field is required.',
            choice: 'Value is not among the available choices.',
            exclude: 'This value is not allowed.',
            minItems: 'Number of items must be at least %(count)s.',
            maxItems: 'Number of items must be at most %(count)s.',
            duplicate: 'Same as item %(number)s.',
            duplicateKey: 'This name is already used.',
            json: 'Enter valid JSON.'
        },
        // What is wrong with a value in a JSON text
        problems: {
            syntax: 'This is not valid JSON.',
            line: 'Line %(line)s',
            unknown: 'There is no such field.',
            hidden: 'This only tells that a password was set. Type the password itself, or remove this line.',
            type: 'This must be %(type)s.',
            types: {
                boolean: 'true or false',
                number: 'a number',
                string: 'a text',
                list: 'a list',
                object: 'an object',
                union: 'of another type'
            }
        },
        // The kinds of values that a union may hold
        types: {
            boolean: 'Yes/No',
            number: 'Number',
            string: 'Text',
            list: 'List',
            object: 'Group',
            union: 'Other',
            json: 'JSON'
        },
        nested: {
            type: 'Type of %(field)s',
            add: 'Add',
            remove: 'Remove',
            key: 'Name',
            value: 'Value',
            notSet: 'Not Set',
            default: 'Default (%(value)s)',
            none: 'None',
            entry: 'Item %(number)s',
            invalid: 'Some fields inside are not valid.',
            done: 'Done'
        },
        network: {
            ipMode: {name: 'Configure IP', description: "Automatic takes the address from the network's DHCP server."},
            dnsMode: {
                name: 'Configure DNS',
                description: "Automatic takes the DNS server from the network's DHCP server.",
                manualOnly: 'A manual IP address needs a manual DNS server.'
            },
            automatic: 'Automatic',
            manual: 'Manual',
            gatewayHint: 'Leave empty for a device that only talks to its local network.',
            invalidIp: 'Enter an IP address such as 192.168.1.10.',
            gatewayOutside: 'The gateway must be on the same network as the IP address.'
        },
        wifi: {
            mode: {name: 'Wi-Fi', description: 'Off keeps the device off wireless networks.'},
            ssid: 'Network Name',
            key: {name: 'Password', description: 'Leave empty for an open network.'},
            apMode: {name: 'Access Point', description: "Any lets the device pick one of the network's access points."},
            any: 'Any',
            specific: 'Specific',
            apAddress: 'Access Point Address',
            status: 'Status',
            connected: 'Connected',
            signal: 'Signal',
            notConnected: 'Not connected',
            apInUse: 'Access Point in Use',
            invalidBssid: 'Enter an address such as AA:BB:CC:DD:EE:FF.'
        },
        yes: 'Yes',
        no: 'No',
        on: 'On',
        off: 'Off',
        none: '-',
        custom: 'custom...',
        customPlaceholder: 'custom configuration...',
        choose: 'Choose...',
        value: 'Value',
        ticksOff: 'off',
        never: 'never',
        ago: '%(age)s ago',
        // One and many, for spans such as uptime and ages.
        spans: {
            day: {one: '%(count)s day', many: '%(count)s days'},
            hour: {one: '%(count)s h', many: '%(count)s h'},
            minute: {one: '%(count)s min', many: '%(count)s min'},
            second: {one: '%(count)s s', many: '%(count)s s'}
        },
        spanJoin: ' ',
        durations: {
            milliseconds: '%(count)s milliseconds',
            second: '1 second',
            seconds: '%(count)s seconds',
            minute: '1 minute',
            minutes: '%(count)s minutes',
            hour: '1 hour',
            hours: '%(count)s hours',
            day: '1 day',
            week: '1 week',
            month: '1 month',
            year: '1 year',
            disabled: 'disabled',
            onChange: 'when value changes',
            forever: 'forever',
            immediately: 'immediately'
        },
        expressionReasons: {
            'unknown-function': 'Unknown function "%(token)s".',
            'invalid-number-of-arguments': 'Invalid number of arguments for function "%(token)s".',
            'invalid-argument-kind': 'Invalid argument %(num)s kind for function "%(token)s" at position %(pos)s.',
            'unbalanced-parentheses': 'Unbalanced parentheses.',
            'unexpected-end': 'Expression is unterminated.',
            'unexpected-character': 'Unexpected character "%(token)s" at position %(pos)s.',
            'empty': 'Expression is empty.',
            'too-long': 'Expression is too long.',
            'missing-attr-prefix': 'Missing attribute prefix at position %(pos)s.',
            'transform-not-supported': 'Expression "%(token)s" is not supported in transform expressions.'
        } as Record<string, string>,
        port: {
            id: {name: 'Port Identifier', description: 'The unique identifier of the port.'},
            enabled: {name: 'Enabled'},
            online: {name: 'Online'},
            lastRead: {name: 'Last Read', description: 'The last time when the port was read successfully.'},
            expires: {
                name: 'Expires',
                description: 'For how many seconds after a successful read the port value stays valid. ' +
                    'An expired port is offline. 0 means that the port value never expires.',
                unit: 's'
            },
            type: {
                name: 'Type', description: 'The data type of the port value.',
                boolean: 'Boolean', number: 'Number'
            },
            displayName: {name: 'Display Name', description: 'A friendly name to be used when showing the port.'},
            unit: {name: 'Unit', description: 'The unit of measurement for the value of this port.'},
            writable: {name: 'Writable', description: 'Tells if values can be written to the port.'},
            persisted: {
                name: 'Persist Value',
                description: 'Controls whether the port value is preserved and restored when device is restarted.'
            },
            internal: {
                name: 'Internal',
                description: "Indicates that the port's usage is limited to the device internal scope and has no " +
                    'meaning outside of it.'
            },
            min: {name: 'Minimum Value', description: 'The minimum accepted value for this port.'},
            max: {name: 'Maximum Value', description: 'The maximum accepted value for this port.'},
            integer: {
                name: 'Integer Values',
                description: 'Indicates that only integer values are accepted for this port.'
            },
            step: {name: 'Step', description: "Indicates the granularity for this port's value."},
            virtual: {name: 'Virtual Port', description: 'Tells whether this is a virtual port or not.'},
            expression: {name: 'Expression', description: 'An expression that controls the port value.'},
            transformWrite: {
                name: 'Write Transform Expression',
                description: 'An expression to be applied on the value when written to the port.'
            },
            transformRead: {
                name: 'Read Transform Expression',
                description: 'An expression to be applied on the value read from the port.'
            },
            writeRetryCount: {name: 'Write Retries', description: 'How many times a failed write is retried.'},
            writeRetryInterval: {
                name: 'Write Retry Interval',
                description: 'The time to wait between write attempts.'
            },
            enforceValue: {
                name: 'Enforce Value',
                description: 'Writes the last written value again whenever the port changes to something else.'
            },
            historyInterval: {
                name: 'History Sampling Interval',
                description: 'Determines how often the port value will be sampled and saved to history.'
            },
            historyRetention: {
                name: 'History Retention Duration',
                description: 'Determines for how long historical data will be kept for this port.'
            }
        },
        device: {
            passwordDescription: 'Please set a password. Leaving this password empty is extremely unsafe!',
            unset: '(unset)',
            name: {
                name: 'Device Name',
                description: 'A unique name given to the device (usually its hostname).'
            },
            displayName: {name: 'Display Name', description: 'A friendly name to be used when showing the device.'},
            version: {name: 'Firmware Version'},
            firmwareAutoUpdate: {
                name: 'Firmware Auto-Update',
                description: 'Automatically check and apply firmware updates.'
            },
            apiVersion: {
                name: 'API Version',
                description: 'The qToggle API version implemented and supported by the device.'
            },
            vendor: {name: 'Vendor'},
            adminPassword: {
                name: 'Administrator Password',
                description: "The administrator's password, required to perform administrative tasks."
            },
            normalPassword: {
                name: 'Normal Password',
                description: "The normal user's password, required to perform regular tasks."
            },
            viewonlyPassword: {
                name: 'View-Only Password',
                description: "The view-only user's password required for view-only privileges."
            },
            date: {
                name: 'System Date/Time',
                description: "The current system date and time, in your app's timezone."
            },
            timezone: {name: 'Timezone'},
            uptime: {
                name: 'Uptime',
                description: 'How long the device has been running since it was turned on.'
            },
            wifiSsid: {
                name: 'Wi-Fi Network',
                description: 'Your Wi-Fi network name. Leave empty when not using Wi-Fi.'
            },
            wifiKey: {
                name: 'Wi-Fi Key',
                description: 'Your Wi-Fi network key (password). Leave empty for an open Wi-Fi network.'
            },
            wifiBssid: {
                name: 'Wi-Fi BSSID',
                description: 'A specific BSSID (MAC address) of a Wi-Fi access point. ' +
                    'Leave empty for automatic selection.'
            },
            wifiBssidCurrent: {
                name: 'Wi-Fi BSSID (Current)',
                description: 'The BSSID (MAC address) of the access point to which the device is currently connected.'
            },
            wifiSignal: {
                name: 'Wi-Fi Strength',
                description: 'Indicates the quality of the Wi-Fi connection.',
                levels: ['weak', 'fair', 'good', 'excellent']
            },
            ipAddress: {
                name: 'IP Address',
                description: 'Manually configured IP address. Leave empty for automatic (DHCP) configuration.'
            },
            ipNetmask: {
                name: 'Network Mask',
                description: 'Manually configured network mask. Leave empty for automatic (DHCP) configuration.'
            },
            ipGateway: {
                name: 'Gateway',
                description: 'Manually configured gateway (default route). Leave empty for automatic (DHCP) ' +
                    'configuration.'
            },
            ipDns: {
                name: 'DNS Server',
                description: 'Manually configured DNS server. Leave empty for automatic (DHCP) configuration.'
            },
            ipAddressCurrent: {name: 'IP Address (Current)'},
            ipNetmaskCurrent: {name: 'Network Mask (Current)'},
            ipGatewayCurrent: {name: 'Gateway (Current)'},
            ipDnsCurrent: {name: 'DNS Server (Current)'},
            cpuUsage: {name: 'CPU Usage'},
            memUsage: {name: 'Memory Usage'},
            storageUsage: {name: 'Storage Usage'},
            temperature: {name: 'Temperature'},
            batteryLevel: {name: 'Battery Level'},
            lowBattery: {name: 'Low Battery'},
            flags: {
                name: 'Device Features',
                description: 'Device flags that indicate support for various optional functions.'
            },
            configName: {name: 'Configuration Name', description: 'Indicates a particular device configuration.'},
            virtualPorts: {
                name: 'Virtual Ports',
                description: 'Indicates the maximum number of virtual ports supported by the device.'
            }
        }
    },
    dashboard: {
        search: 'Search...',
        meta: {
            widgets: {zero: 'No widgets', one: '1 widget', many: '%(count)s widgets'},
            panels: {one: '1 panel', many: '%(count)s panels'},
            groups: {one: '1 group', many: '%(count)s groups'},
            emptyGroup: 'Empty group'
        },
        widgetStatus: {
            progress: 'Working...',
            error: 'The last change failed.',
            invalid: 'Not available now. Its port may be missing, disabled or offline.'
        },
        empty: 'No panels yet.',
        noMatches: 'Nothing matches.',
        setDefault: 'Set as Default',
        isDefault: 'Default Panel',
        changed: 'The dashboard has been changed.',
        widgetNotSupported: 'Not part of the new UI yet',
        decrease: 'Decrease',
        tooMuchHistory: 'Please choose a smaller interval of time!',
        on: 'On',
        off: 'Off',
        increase: 'Increase',
        remaining: 'Remaining',
        edit: 'Edit',
        done: 'Done',
        panelSettings: 'Panel Settings',
        name: 'Name',
        width: 'Width',
        height: 'Height',
        save: 'Save',
        cancel: 'Cancel',
        remove: 'Remove',
        widgetRemoved: 'Widget removed',
        panelRemoved: 'Panel removed',
        groupRemoved: 'Group removed',
        undo: 'Undo',
        undoFailed: 'Could not undo the change.',
        undoNoPanel: 'The panel is gone, so the widget cannot be put back.',
        undoNoGroup: 'The group is gone, so it cannot be put back.',
        undoNameTaken: 'Something with this name exists now, so it cannot be put back.',
        resize: 'Resize',
        nameRequired: 'Please enter a name.',
        nameExists: 'This name already exists!',
        widgetsDontFit: 'Some widgets would not fit. Move them first.',
        saveFailed: 'The dashboard could not be saved.',
        addWidget: 'Add Widget',
        pickWidget: 'Pick a Widget',
        duplicate: 'Duplicate',
        move: 'Move',
        moveTitle: 'Move Widget %(name)s',
        moveText: 'It goes to the first free spot of the chosen panel.',
        movePick: 'Pick a Panel',
        moveAction: 'Move',
        panel: 'Panel',
        group: 'Group',
        add: 'Add',
        addNew: 'Add New',
        addPanelOrGroup: 'Add Panel or Group',
        namePlaceholder: 'e.g. Living Room',
        rename: 'Rename',
        renameGroup: 'Rename Group',
        removePanelTitle: 'Remove panel %(name)s?',
        removePanelAction: 'Remove Panel',
        removeGroupTitle: 'Remove group %(name)s?',
        removeGroupText: 'Its %(count)s panels are removed too.',
        removeGroupTextOne: 'Its panel is removed too.',
        removeGroupAction: 'Remove Group',
        removeWidgetTitle: 'Remove widget %(name)s?',
        removeWidgetAction: 'Remove Widget',
        setDefaultTip: 'Make this the panel that opens first',
        isDefaultTip: 'This panel opens first',
        defaultPanel: 'Default Panel',
        defaultPanelHelp: 'Opens when you go to the dashboard.',
        screens: {landscape: 'Landscape Screens', portrait: 'Portrait Screens'},
        fit: 'Fit',
        padding: 'Padding',
        paddingHelp: 'Empty space on each side the panel fits. Fitting the whole panel, it goes on the tighter side.',
        fits: {
            width: 'Fit the Width',
            height: 'Fit the Height',
            both: 'Fit the Whole Panel',
            reflow: 'Rearrange to Fit the Width'
        } as Record<string, string>
    },
    widgets: {
        categories: {
            charts: 'Charts',
            displays: 'Displays',
            media: 'Media',
            pushButtons: 'Push Buttons',
            slidersKnobs: 'Sliders/Knobs'
        },
        names: {
            BarChart: 'Bar Chart',
            LineChart: 'Line Chart',
            PieChart: 'Pie Chart',
            OnOffIndicator: 'On/Off Indicator',
            ProgressBar: 'Progress Bar',
            TextIndicator: 'Text Indicator',
            MJPEGVideo: 'MJPEG Video',
            IncDecButtons: 'Increase/Decrease Button',
            PushButton: 'Push Button',
            RadioButtons: 'Radio Buttons',
            SequencePushButton: 'Sequence Push Button',
            MultiValueSlider: 'Multi-Value Slider',
            OnOffButton: 'On/Off Button',
            Slider: 'Slider'
        } as Record<string, string>,
        label: 'Label',
        port: 'Port',
        pickPort: 'Pick a Port',
        openPort: 'Open the Port Page',
        color: 'Color',
        requestTimeout: 'Request Timeout (Seconds)',
        requestTimeoutHelp: 'How long to wait for the new port value to take effect, when setting it. ' +
            'Value 0 disables waiting for confirmation altogether.',
        invertedLogic: 'Inverted Logic',
        offValue: 'Off Value',
        onValue: 'On Value',
        pressedValue: 'Pressed Value',
        releasedValue: 'Released Value',
        releaseTimeout: 'Release Timeout (Milliseconds)',
        releaseTimeoutHelp: 'Sets the time after which the button is automatically released. ' +
            'Value 0 disables automatic release.',
        unit: 'Unit',
        decimals: 'Decimals',
        minimumValue: 'Minimum Value',
        maximumValue: 'Maximum Value',
        minimumColor: 'Min Color',
        maximumColor: 'Max Color',
        add: 'Add',
        remove: 'Remove',
        value: 'Value',
        text: 'Text',
        delay: 'Delay (Milliseconds)',
        size: 'Size',
        textIndicator: {
            falseText: 'False Text',
            trueText: 'True Text',
            falseColor: 'False Color',
            trueColor: 'True Color',
            displayUnit: 'Display Unit',
            customText: 'Custom Text',
            customTextHelp: 'Use {{value}} as a placeholder for the current port value.',
            customValues: 'Custom Values',
            customValue: 'Custom Value'
        },
        analog: {
            negativeProgress: 'Negative Values Progress',
            negativeProgressHelp: 'The negatives of defined values will be shown as widget progress.',
            displayValue: 'Display Value',
            snapping: 'Snapping',
            snap: {none: 'None', loose: 'Loose', strict: 'Strict'},
            displayTicks: 'Display Ticks',
            displayTicksUnits: 'Display Ticks Units',
            colorTicks: 'Color Tick Labels',
            ticksStep: 'Ticks Step',
            ticks: 'Ticks',
            customTicks: 'Custom Ticks',
            tick: 'Tick',
            tickLabel: 'Tick Label',
            tickColor: 'Tick Color'
        },
        incDec: {
            increment: 'Increment',
            decreaseColor: 'Decrease Color',
            increaseColor: 'Increase Color'
        },
        radio: {
            normalColor: 'Normal Color',
            activeColor: 'Active Color',
            separateColors: 'Separate Colors',
            vertical: 'Vertical',
            buttonSize: 'Button Size (Cells)',
            button: 'Button'
        },
        sequence: {
            repeat: 'Repeat',
            repeatForever: 'Repeat Forever',
            repeatCount: 'Repeat Count (Times)',
            step: 'Step'
        },
        video: {
            url: 'URL',
            backgroundColor: 'Background Color',
            preserveAspectRatio: 'Preserve Aspect Ratio'
        },
        chart: {
            barInformation: 'Bar Information',
            barInfo: {
                'difference': 'Difference',
                'maximum': 'Maximum',
                'minimum': 'Minimum',
                'average': 'Average',
                'changes': 'Changes',
                'on-time': 'On Time',
                'off-time': 'Off Time'
            } as Record<string, string>,
            timeInterval: 'Time Interval',
            timeGroups: 'Time Groups',
            minHelp: 'Lower chart limit. Leave empty for automatic adjustment.',
            maxHelp: 'Upper chart limit. Leave empty for automatic adjustment.',
            multiplier: 'Multiplier',
            multiplierHelp: 'A multiplying factor for port values.',
            inverted: 'Inverted Logic',
            smoothing: 'Smoothing',
            smooth: ['Off', 'Slight', 'Medium', 'Strong'],
            fillArea: 'Fill Area',
            showDataPoints: 'Show Data Points',
            showTotal: 'Show Total',
            showLegend: 'Show Legend',
            ports: 'Ports',
            port: 'Port',
            maxHelpPie: 'The value that fills the whole chart. Used with a single port.',
            every: {
                second: 'every second',
                minute: 'every minute',
                hour: 'every hour',
                day: 'every day',
                weekDay: 'every day',
                month: 'every month'
            } as Record<string, string>,
            spans: {
                second: ['second', 'seconds'],
                minute: ['minute', 'minutes'],
                hour: ['hour', 'hours'],
                day: ['day', 'days'],
                week: ['week', 'weeks'],
                month: ['month', 'months'],
                year: ['year', 'years']
            } as Record<string, string[]>
        },
        colors: {
            darkgray: 'Dark Gray',
            gray: 'Gray',
            lightgray: 'Light Gray',
            white: 'White',
            blue: 'Blue',
            magenta: 'Magenta',
            red: 'Red',
            orange: 'Orange',
            yellow: 'Yellow',
            green: 'Green',
            cyan: 'Cyan',
            background: 'Background Color',
            foreground: 'Foreground Color',
            border: 'Border Color',
            disabled: 'Disabled Color',
            interactive: 'Interactive Color',
            highlight: 'Highlight Color',
            danger: 'Danger Color',
            warning: 'Warning Color',
            info: 'Information Color',
            error: 'Error Color'
        } as Record<string, string>
    },
    devices: {
        search: 'Search Devices...',
        offlineDevices: 'Offline Devices',
        disabledDevices: 'Disabled Devices',
        columns: {device: 'Device', address: 'IP Address', vendor: 'Vendor', firmware: 'Firmware'},
        none: 'No devices yet.',
        noMatches: 'No devices match.',
        add: 'Add Device',
        statuses: {
            'online': 'Online',
            'permanently-offline': 'Offline, and Never Checked',
            'offline': 'Offline',
            'disabled': 'Disabled'
        },
        addForm: {
            title: 'Add Device',
            url: 'URL',
            urlPlaceholder: 'http://192.168.1.123/device',
            urlInvalid: 'Enter a valid URL.',
            password: 'Password',
            cancel: 'Cancel',
            submit: 'Add',
            discover: 'Discover'
        },
        discover: {
            title: 'Discovered Devices',
            search: 'Search Discovered Devices...',
            scanning: 'Discovering devices...',
            refresh: 'Refresh',
            none: 'No new devices were found.',
            noneHint: 'Make sure the device is powered on and connected to this hub, then refresh.',
            noMatches: 'No devices match.',
            scanFailed: 'Discovering devices failed.',
            retry: 'Try Again',
            columns: {name: 'Display Name', id: 'Name'},
            adopt: 'Adopt',
            adopting: 'Adopting...',
            adoptFailed: 'Adopting the device failed.',
            form: {
                title: 'Adopt Device',
                ssid: 'Target Wi-Fi Network',
                ssidDescription: 'The name of the Wi-Fi network to be used by adopted devices.',
                ssidRequired: 'Enter the name of the Wi-Fi network.',
                key: 'Target Wi-Fi Key',
                keyDescription: 'The key (password) of this network. Leave empty for an open network.',
                keyRequired: 'Enter the key of this network. The hub does not reveal the one it uses.',
                useIpAddresses: 'Use IP Addresses',
                useIpAddressesDescription: 'Use IP addresses instead of hostnames when adopting devices ' +
                    '(on networks with missing local DNS resolving).',
                useCustomPassword: 'Use Custom Password',
                useCustomPasswordDescription: 'Set a custom password instead of the hub auto-generated one ' +
                    'on adopted devices.',
                customPassword: 'Custom Password',
                customPasswordRequired: 'Enter a password.',
                noAdminPassword: 'You don\'t have an administrator password. Please set one before adopting devices.',
                cancel: 'Cancel',
                submit: 'Adopt'
            }
        },
        form: {
            url: 'URL',
            enabled: 'Enabled',
            pollInterval: 'Polling Interval',
            listenEnabled: 'Enable Listening',
            lastSeen: 'Last Seen',
            remove: 'Remove Device',
            removeTitle: 'Remove device %(name)s?',
            removeText: 'This server stops polling the device, and its ports disappear from here. ' +
                'The device itself is not changed.',
            removeAction: 'Remove Device',
            updated: 'Device has been updated.',
            confirmConfig: 'Are you sure you want to change the device configuration?',
            confirmRename: 'Are you sure you want to rename the device?',
            confirmReconnect: 'Device will reconnect. Are you sure?',
            confirmTitle: 'Apply changes?',
            confirmApply: 'Apply',
            disabledTitle: 'Device Was Disabled',
            disabledFix: 'Rename the device, or whatever else uses the name, then enable the device again.',
            waitingOnline: 'Waiting for the device to come online...',
            waitingReconnect: 'Waiting for the device to reconnect...',
            offlineTimeout: 'Device is offline.',
            reconnectTimeout: 'Timeout waiting for device to reconnect.',
            stopWaiting: 'Stop Waiting'
        },
        tools: {
            ports: 'Ports',
            reboot: 'Reboot',
            firmware: 'Firmware',
            factoryReset: 'Factory Reset',
            backup: 'Backup',
            restore: 'Restore',
            rebootTitle: 'Reboot device %(name)s?',
            rebootText: 'The device restarts. It is offline for a short time.',
            rebootAction: 'Reboot',
            factoryResetTitle: 'Reset device %(name)s?',
            factoryResetText: 'All its settings and data are erased, and it goes back to factory defaults. ' +
                'This cannot be undone.',
            factoryResetAction: 'Reset Device',
            rebooted: 'Device has been rebooted.',
            wasReset: 'Device has been reset.',
            waitingDisconnect: 'Waiting for the device to disconnect...',
            disconnectTimeout: 'Timeout waiting for device to disconnect.',
            close: 'Close',
            firmwareDialog: {
                title: 'Update Firmware',
                currentVersion: 'Current Version',
                status: 'Status',
                latestVersion: 'Latest Version',
                releaseDate: 'Release Date',
                advanced: 'Advanced',
                advancedDescription: 'Update to a specific version or from a URL.',
                version: 'Version',
                url: 'URL',
                versionOrUrl: 'Either a version or a URL must be given!',
                versionAndUrl: 'Version and URL cannot be both given!',
                update: 'Update',
                loading: 'Loading...',
                updated: 'Firmware has been updated.',
                statuses: {
                    'updatable': 'newer version available',
                    'uptodate': 'up to date',
                    'not-available': 'not available',
                    'checking': 'checking',
                    'downloading': 'downloading',
                    'validating': 'validating',
                    'extracting': 'extracting',
                    'flashing': 'flashing',
                    'restarting': 'restarting',
                    'error': 'an error occurred'
                } as Record<string, string>
            },
            backupDialog: {
                title: 'Back Up Configuration',
                description: 'Choose what to save in the backup file.',
                create: 'Create',
                loadFailed: 'Failed to obtain backup information.',
                skipped: 'Backup has been skipped.'
            },
            restoreDialog: {
                title: 'Restore Configuration',
                description: 'Choose a backup file, then what to restore from it.',
                file: 'Backup File',
                invalidFile: 'Please supply a valid backup file!',
                rebootAfter: 'Reboot Device',
                rebootAfterDescription: 'Reboot after restoring, so that all changes take effect.',
                restore: 'Restore',
                restored: 'Configuration has been restored.',
                skipped: 'Restore has been skipped.',
                problemDevice: 'Problematic device has URL "%(url)s", at position %(position)s.',
                problemPort: 'Problematic port has id "%(id)s".'
            },
            endpoints: {
                device: 'Device',
                ports: 'Ports',
                webhooks: 'Webhooks',
                reverse: 'Reverse API Calls',
                slaves: 'Slave Devices'
            }
        },
        poll: {
            disabled: '(disabled)',
            second: '1 second',
            seconds: '%(count)s seconds',
            minute: '1 minute',
            minutes: '%(count)s minutes',
            hour: '1 hour',
            hours: '%(count)s hours',
            day: '1 day'
        }
    },
    /** The forms of everything that a driver runs, such as peripherals. */
    drivers: {
        id: 'ID',
        displayName: 'Display Name',
        driver: 'Driver',
        view: 'View',
        views: {form: 'Form', json: 'JSON'},
        viewBroken: {
            title: 'Switch the view?',
            description: 'This JSON has errors, so the other view can only show it as it was before them.',
            action: 'Switch'
        },
        loadingDrivers: 'Loading the drivers...',
        driverPick: 'Pick a driver',
        driverCustom: 'Custom',
        driverPath: 'Driver Path',
        driverPathDescription: 'The full path of a driver that is not in the list.',
        driverError: 'This driver could not be loaded: %(error)s',
        unavailable: 'Not Available',
        changedMeanwhile: 'Something that you have edited was also changed somewhere else in the meantime. Applying ' +
            'replaces that change with yours.',
        unavailableTitle: 'Could Not Be Loaded',
        unavailableLocked: 'Its settings are still saved. Install the add-on that has its driver, then restart ' +
            'the server. If you no longer need it, remove it.',
        unavailableFix: 'Its settings are still saved. Change what is wrong, or restart the server to try again.',
        params: 'Parameters',
        paramsDescription: 'A JSON object with the driver\'s settings.',
        paramsUnknown: 'The driver no longer takes these saved parameters: %(names)s. ' +
            'They go away once you change any other parameter.',
        paramsNotObject: 'Enter a JSON object, such as {"key": "value"}.',
        sections: {general: 'General'},
        profile: {
            label: 'Profile',
            description: 'Holds parameters that are shared with others.',
            noneYet: 'There are no profiles for this driver yet.',
            none: 'None',
            unknown: 'Unknown Profile',
            missing: 'There is no such profile for this driver.',
            all: 'All Profiles',
            open: 'Open Profile',
            inherited: 'From the profile',
            overridden: 'Overrides the profile',
            same: 'Same as in the profile',
            differs: 'Differs from the profile',
            differsFrom: 'Differs from the profile, which has "%(value)s"',
            differsIn: 'Differs from the profile in %(names)s',
            differsInMore: 'Differs from the profile in %(names)s and %(more)s more',
            override: 'Override',
            reset: 'Use Profile Value'
        },
        cancel: 'Cancel',
        add: 'Add'
    },
    peripherals: {
        search: 'Search Peripherals...',
        add: 'Add Peripheral',
        none: 'No peripherals yet.',
        noMatches: 'No peripherals match.',
        columns: {status: 'Status', name: 'Name', driver: 'Driver', ports: 'Ports'},
        ports: {
            title: 'Ports',
            pageTitle: 'Ports of %(peripheral)s',
            none: 'This peripheral has no ports.'
        },
        statuses: {
            online: 'Online',
            offline: 'Offline',
            disabled: 'Disabled'
        },
        form: {
            name: 'Name',
            namePlaceholder: 'my_peripheral',
            nameInvalid: 'Only letters, digits, hyphens, underscores and dots are permitted.',
            nameReserved: 'This name is reserved for the ports of device "%(device)s".',
            generalDescription: 'Basic information about this peripheral.',
            driverDescription: 'The code that runs this peripheral.',
            driverPathPlaceholder: 'qtoggleserver.mypackage.MyPeripheral',
            advanced: {title: 'Advanced', description: 'Control whether the peripheral runs.'},
            ports: 'Ports',
            showPorts: 'Show Ports',
            forceEnabled: 'Force Enabled',
            forceEnabledDescription: 'Override the automatic enabled state. Auto follows the ports.',
            forceEnabledChoices: {disabled: 'Disabled', auto: 'Auto', enabled: 'Enabled'},
            duplicate: 'Duplicate Peripheral',
            remove: 'Remove Peripheral',
            removeTitle: 'Remove peripheral %(name)s?',
            removeText: 'The peripheral stops working, and its ports disappear.'
        }
    },
    driverProfiles: {
        title: 'Profiles',
        search: 'Search Profiles...',
        add: 'Add Profile',
        none: {
            'peripheral': 'No profiles yet. A profile holds parameters that several peripherals share, such as the ' +
                'address and the password of a server.',
            'event-handler': 'No profiles yet. A profile holds parameters that several event handlers share, such as ' +
                'the key of a notification service.'
        },
        noMatches: 'No profiles match.',
        columns: {status: 'Status', name: 'Name', driver: 'Driver'},
        usedBy: 'Used By',
        usedByDescription: 'They change along with this profile. While they use it, it can\'t be removed.',
        instanceCount: {
            'peripheral': {one: '1 peripheral', many: '%(count)s peripherals'},
            'event-handler': {one: '1 event handler', many: '%(count)s event handlers'}
        },
        notUsed: 'Not used',
        notUsedYet: {
            'peripheral': 'No peripheral uses this profile.',
            'event-handler': 'No event handler uses this profile.'
        },
        create: {
            action: 'Create Profile',
            title: 'Create Profile',
            description: {
                'peripheral': 'Choose the parameters that other peripherals can share. This one will use the ' +
                    'profile, too.',
                'event-handler': 'Choose the parameters that other event handlers can share. This one will use the ' +
                    'profile, too.'
            },
            create: 'Create',
            othersTitle: 'Use the Profile for Others?',
            others: {
                'peripheral': 'These peripherals have the same values as "%(name)s". They can use it instead, and go ' +
                    'on running as they are.',
                'event-handler': 'These event handlers have the same values as "%(name)s". They can use it instead, ' +
                    'and go on running as they are.'
            },
            use: 'Use Profile',
            notNow: 'Not Now'
        },
        form: {
            generalDescription: 'Basic information about this profile.',
            driverDescription: 'This profile holds parameters of this driver.',
            driverPathPlaceholder: 'qtoggleserver.mypackage.MyDriver',
            driverFixed: 'The driver of a profile can\'t be changed.',
            duplicate: 'Duplicate Profile',
            remove: 'Remove Profile',
            removeTitle: 'Remove profile %(name)s?',
            removeText: 'Its parameters are lost.'
        }
    },
    eventHandlers: {
        search: 'Search Event Handlers...',
        add: 'Add Event Handler',
        none: 'No event handlers yet. They react to what happens on this device, such as by sending notifications.',
        noMatches: 'No event handlers match.',
        columns: {status: 'Status', name: 'Name', driver: 'Driver', events: 'Events'},
        statuses: {online: 'Enabled', offline: 'Enabled', disabled: 'Disabled', unavailable: 'Not Available'},
        allEvents: 'All events',
        eventTypes: {
            'value-change': 'Port value change',
            'port-update': 'Port update',
            'port-add': 'Port add',
            'port-remove': 'Port remove',
            'port-rename': 'Port rename',
            'device-update': 'Device update',
            'full-update': 'Full update',
            'slave-device-update': 'Slave device update',
            'slave-device-add': 'Slave device add',
            'slave-device-remove': 'Slave device remove',
            'peripheral-update': 'Peripheral update',
            'peripheral-add': 'Peripheral add',
            'peripheral-remove': 'Peripheral remove'
        } as Record<string, string>,
        form: {
            enabled: 'Enabled',
            enabledDescription: 'A disabled event handler keeps its settings, but does nothing.',
            generalDescription: 'Basic information about this event handler.',
            driverDescription: 'The code that handles the events.',
            driverPathPlaceholder: 'qtoggleserver.mypackage.MyEventHandler',
            duplicate: 'Duplicate Event Handler',
            remove: 'Remove Event Handler',
            removeTitle: 'Remove event handler %(name)s?',
            removeText: 'It stops working, and its settings are lost.'
        },
        test: {
            action: 'Test',
            title: 'Test Event Handler',
            description: 'Sends a real message, as if this event had just happened. Nothing changes on the device, ' +
                'and the filter is ignored.',
            type: 'Event Type',
            subjects: {port: 'Port', slave: 'Slave Device', peripheral: 'Peripheral'},
            pick: 'Pick one',
            payload: 'Payload',
            payloadDescription: 'What the event carries. Change anything you like.',
            payloadError: 'Enter a JSON object.',
            send: 'Send',
            sent: 'The test message has been sent.'
        }
    },
    form: {
        apply: 'Apply',
        discard: 'Discard',
        unapplied: 'Unapplied Changes'
    },
    confirm: {
        cancel: 'Cancel',
        typeToConfirm: 'Type %(name)s to confirm.'
    },
    leave: {
        title: 'Unapplied Changes',
        question: 'There are changes that have not been applied. Leave anyway?',
        leave: 'Leave',
        stay: 'Stay'
    },
    pageNotFound: 'Page not found.',

    login: {
        title: 'Login',
        username: 'Username',
        password: 'Password',
        rememberMe: 'Remember Me',
        submit: 'Login',
        failed: 'Login failed!',
        usernameRequired: 'Username is required.',
        authenticating: 'Authenticating...',
        authFailed: 'Authentication failed',
        logout: 'Logout',
        // By access level number: admin 30, normal 20, view-only 10, none 0.
        levels: {30: 'Administrator', 20: 'Normal', 10: 'View Only', 0: 'No Access'} as Record<number, string>
    },
    notAuthorized: 'You are not authorized to access this page!',
    loadingData: 'Loading data...',
    adminPasswordWarning: 'Please go to Settings to set an administrator password.',

    events: {
        deviceEnabled: 'Device %(device)s has been enabled.',
        deviceDisabled: 'Device %(device)s has been disabled.',
        deviceOnline: 'Device %(device)s is now online.',
        deviceOffline: 'Device %(device)s is offline.',
        deviceAdded: 'Device %(device)s has been added.',
        deviceRenamed: 'Device %(device)s has been renamed.',
        deviceRemoved: 'Device %(device)s has been removed.',
        portEnabled: 'Port %(port)s has been enabled.',
        portDisabled: 'Port %(port)s has been disabled.',
        portOnline: 'Port %(port)s is now online.',
        portsOnline: '%(count)s ports are now online.',
        portOffline: 'Port %(port)s is offline.',
        portsOffline: '%(count)s ports are offline.',
        portAdded: 'Port %(port)s has been added.',
        portsAdded: '%(count)s ports have been added.',
        portRemoved: 'Port %(port)s has been removed.',
        portsRemoved: '%(count)s ports have been removed.',
        profileAdded: 'Profile %(profile)s has been added.',
        profileUpdated: 'Profile %(profile)s has been updated.',
        profileRemoved: 'Profile %(profile)s has been removed.',
        peripheralAdded: 'Peripheral %(peripheral)s has been added.',
        peripheralUpdated: 'Peripheral %(peripheral)s has been updated.',
        peripheralsUpdated: '%(count)s peripherals have been updated.',
        peripheralRemoved: 'Peripheral %(peripheral)s has been removed.',
        peripheralEnabled: 'Peripheral %(peripheral)s has been enabled.',
        peripheralDisabled: 'Peripheral %(peripheral)s has been disabled.',
        peripheralOnline: 'Peripheral %(peripheral)s is now online.',
        peripheralOffline: 'Peripheral %(peripheral)s is offline.',
        eventHandlerAdded: 'Event handler %(handler)s has been added.',
        eventHandlerUpdated: 'Event handler %(handler)s has been updated.',
        eventHandlersUpdated: '%(count)s event handlers have been updated.',
        eventHandlerRemoved: 'Event handler %(handler)s has been removed.',
        eventHandlerEnabled: 'Event handler %(handler)s has been enabled.',
        eventHandlerDisabled: 'Event handler %(handler)s has been disabled.'
    },
    reconnecting: 'Reconnecting...',
    status: {
        ok: 'Connected',
        syncing: 'Syncing...',
        error: 'The last request failed.',
        disconnected: 'Disconnected'
    },

    connection: {
        idle: 'Not Connected',
        connecting: 'Connecting...',
        connected: 'Connected',
        disconnected: 'Disconnected'
    },

    errors: {
        disconnected: 'Connection with the server was lost.',
        timeout: 'Timeout waiting for a response from the server.',
        unexpected: 'Unexpected error while communicating with the server.',
        adminRequired: 'Administrator access level required.',
        normalRequired: 'Normal access level or higher required.',
        viewonlyRequired: 'View-only access level or higher required.'
    }
}
