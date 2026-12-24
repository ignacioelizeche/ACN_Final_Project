/*
 * Node-RED settings for the alarm. Installed as ~/.node-red/settings.js.
 * Values come from ~/.node-red/environment (see environment.example).
 */
'use strict';
const path = require('path');
const { createAlarmAuth } = require(path.join(process.env.ALARM_DIR, 'security', 'alarm-auth.js'));

const auth = createAlarmAuth({
    passwordFile: path.join(process.env.ALARM_DIR, 'password.hash'),
    webDir: path.join(process.env.ALARM_DIR, 'web'),
    origins: String(process.env.ALARM_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
});

// Node drops a connection attempt after 250 ms by default. Telegram is often
// slower than that, which would lose alerts.
require('net').setDefaultAutoSelectFamilyAttemptTimeout(5000);

module.exports = {
    flowFile: 'flows.json',
    credentialSecret: process.env.ALARM_CREDENTIAL_SECRET,

    // Only programs on the Pi can reach Node-RED. Phones go through Caddy (HTTPS).
    uiHost: '127.0.0.1',
    uiPort: 1880,
    // The editor can run any code on the Pi. Caddy never forwards this path:
    // open it through an SSH tunnel.
    httpAdminRoot: '/editor',
    httpNodeRoot: '/',

    httpNodeMiddleware: auth.middleware,
    webSocketNodeVerifyClient: auth.verifyClient,
    apiMaxLength: '10kb',

    functionExternalModules: false,
    externalModules: { autoInstall: false, palette: { allowInstall: false }, modules: { allowInstall: false } },
    telemetry: { enabled: false, updateNotification: false },
    logging: { console: { level: 'info', metrics: false, audit: false } },
    editorTheme: { tours: false, projects: { enabled: false } }
};
