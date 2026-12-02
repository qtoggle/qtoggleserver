/** All user-facing text, kept in one place so translations can be added later. API error texts are in `api/`. */
export const strings = {
    appName: 'qToggleServer',
    ports: 'Ports',
    noPorts: 'No ports.',

    sections: {
        dashboard: 'Dashboard',
        ports: 'Ports',
        devices: 'Devices',
        peripherals: 'Peripherals',
        settings: 'Settings'
    },
    comingSoon: 'This page is not part of the new UI yet.',
    pageNotFound: 'Page not found.',
    menu: 'Menu',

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
