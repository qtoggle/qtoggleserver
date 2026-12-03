/** All user-facing text, kept in one place so translations can be added later. API error texts are in `api/`. */
export const strings = {
    appName: 'qToggleServer',

    sections: {
        dashboard: 'Dashboard',
        ports: 'Ports',
        devices: 'Devices',
        peripherals: 'Peripherals',
        settings: 'Settings'
    },
    settings: {
        browser: 'This browser',
        browserDescription: 'These settings are kept in this browser only.',
        theme: 'Theme',
        themes: {light: 'Light', dark: 'Dark', auto: 'System'},
        mobileScreenMode: 'Mobile screen mode',
        mobileScreenModes: {auto: 'Auto', always: 'Always', never: 'Never'},
        scalingFactor: 'UI scaling factor',
        effectsDisabled: 'Disable effects',
        appVersion: 'App version',
        device: 'Device',
        deviceComingSoon: 'Device settings are not part of the new UI yet.'
    },
    pwa: {
        updateAvailable: 'A new version is available.',
        reload: 'Reload',
        installPrompt: 'Install the app?',
        install: 'Install',
        installApp: 'Install app',
        installDescription: 'Adds the app to this device, to run in its own window.'
    },
    dashboard: {
        search: 'Search...',
        empty: 'No panels yet.',
        noMatches: 'Nothing matches.',
        setDefault: 'Set as default',
        isDefault: 'Default panel',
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
        panelSettings: 'Panel settings',
        name: 'Name',
        width: 'Width',
        height: 'Height',
        save: 'Save',
        cancel: 'Cancel',
        remove: 'Remove',
        removeWidget: 'Remove this widget?',
        resize: 'Resize',
        nameRequired: 'Please enter a name.',
        nameExists: 'This name already exists!',
        widgetsDontFit: 'Some widgets would not fit. Move them first.',
        saveFailed: 'The dashboard could not be saved.',
        addWidget: 'Add widget',
        pickWidget: 'Pick a widget',
        duplicate: 'Duplicate'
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
            MultiValueSlider: 'Multi-value Slider',
            OnOffButton: 'On/Off Button',
            Slider: 'Slider'
        } as Record<string, string>,
        label: 'Label',
        port: 'Port',
        pickPort: 'Pick a port',
        color: 'Color',
        requestTimeout: 'Request timeout (seconds)',
        requestTimeoutHelp: 'How long to wait for the new port value to take effect, when setting it. ' +
            'Value 0 disables waiting for confirmation altogether.',
        invertedLogic: 'Inverted logic',
        offValue: 'Off value',
        onValue: 'On value',
        pressedValue: 'Pressed value',
        releasedValue: 'Released value',
        releaseTimeout: 'Release timeout (milliseconds)',
        releaseTimeoutHelp: 'Sets the time after which the button is automatically released. ' +
            'Value 0 disables automatic release.',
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
    comingSoon: 'This page is not part of the new UI yet.',
    pageNotFound: 'Page not found.',

    login: {
        title: 'Login',
        username: 'Username',
        password: 'Password',
        rememberMe: 'Remember me',
        submit: 'Login',
        failed: 'Login failed!',
        usernameRequired: 'Username is required.',
        authenticating: 'Authenticating...',
        authFailed: 'Authentication failed',
        logout: 'Logout'
    },
    notAuthorized: 'You are not authorized to access this page!',
    adminPasswordWarning: 'Please go to Settings to set an administrator password.',

    events: {
        deviceEnabled: 'Device %(device)s has been enabled.',
        deviceDisabled: 'Device %(device)s has been disabled.',
        deviceOnline: 'Device %(device)s is now online.',
        deviceOffline: 'Device %(device)s is offline.',
        deviceAdded: 'Device %(device)s has been added.',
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
        portsRemoved: '%(count)s ports have been removed.'
    },
    reconnecting: 'Reconnecting...',
    status: {
        ok: 'Connected',
        syncing: 'Syncing...',
        error: 'The last request failed.',
        disconnected: 'Disconnected'
    },

    connection: {
        idle: 'Not connected',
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
