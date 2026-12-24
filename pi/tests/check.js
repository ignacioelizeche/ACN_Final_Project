#!/usr/bin/env node
/*
 * End-to-end check of a running dashboard: access control, REST API, WebSocket.
 *
 *   ALARM_PASSWORD=... node check.js https://group4.local [--commands] [--lockout]
 *
 * --commands  arms and disarms the real alarm (the object must be on its base)
 * --lockout   also checks the sign-in limit; blocks this computer for 15 minutes
 * Needs Node 22 or later. No packages.
 */
'use strict';
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const base = new URL(process.argv[2]);
const flags = process.argv.slice(3);
const password = process.env.ALARM_PASSWORD;
const origin = process.env.ALARM_ORIGIN || base.origin;   // Set it when testing behind the HTTPS proxy
const lib = base.protocol === 'https:' ? https : http;
let failed = 0;

function check(name, ok, detail) {
    console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok || detail === undefined ? '' : '  (got ' + JSON.stringify(detail) + ')'));
    if (!ok) failed++;
}

function request(path, { method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
        const req = lib.request(new URL(path, base), { method, headers, timeout: 8000 }, res => {
            let data = '';
            res.on('data', c => { data += c; });
            res.on('end', () => {
                let json = null;
                try { json = JSON.parse(data); } catch (e) { /* not JSON */ }
                resolve({ status: res.statusCode, headers: res.headers, data, json });
            });
        });
        req.on('timeout', () => req.destroy(new Error('timeout: ' + path)));
        req.on('error', reject);
        req.end(body);
    });
}
const post = (path, body, headers = {}) => request(path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Origin: origin, ...headers }
});

// Resolves with { status, socket }: 101 means the handshake was accepted.
function openSocket(headers) {
    return new Promise((resolve, reject) => {
        const req = lib.request(new URL('/ws/alarm', base), { timeout: 8000, headers: {
            Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': 13,
            'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), ...headers } });
        req.on('upgrade', (res, socket) => resolve({ status: 101, socket }));
        req.on('response', res => { res.resume(); resolve({ status: res.statusCode }); });
        req.on('timeout', () => req.destroy(new Error('timeout: websocket')));
        req.on('error', reject);
        req.end();
    });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
    let r = await request('/alarm');
    check('dashboard sends visitors to sign-in', r.status === 303 && r.headers.location === '/alarm/login', r.status);
    r = await request('/api/state');
    check('state is private', r.status === 401, r.status);
    r = await post('/api/cmd', { command: 'DISARM' });
    check('disarm without sign-in is refused', r.status === 401, r.status);
    r = await openSocket({ Origin: origin });
    check('live connection without sign-in is refused', r.status === 401, r.status);
    r = await request('/alarm/login');
    check('sign-in page loads', r.status === 200 && r.data.includes('Password'), r.status);
    check('content policy is set', /default-src 'none'/.test(r.headers['content-security-policy'] || ''));
    r = await request('/alarm/assets/..%2f..%2fpassword.hash');
    check('files outside the web folder are hidden', r.status === 404, r.status);
    if (base.port !== '1880') {   // Everything except Node-RED's own port
        for (const path of ['/', '/editor/', '/editor/flows', '/flows']) {
            r = await request(path);
            check('Node-RED editor is not reachable at ' + path, r.status === 404, r.status);
        }
    }

    r = await post('/alarm/login', { password: 'wrong-' + Date.now() });
    check('wrong password is refused', r.status === 401 && !r.headers['set-cookie'], r.status);
    r = await post('/alarm/login', { password }, { Origin: 'https://evil.example' });
    check('sign-in from another site is refused', r.status === 403, r.status);
    r = await post('/alarm/login', { password });
    const setCookie = String(r.headers['set-cookie'] || '');
    check('correct password signs in', r.status === 200, r.status);
    check('cookie is Secure, HttpOnly and SameSite', /Secure/.test(setCookie) && /HttpOnly/.test(setCookie) && /SameSite=Lax/.test(setCookie));
    const Cookie = setCookie.split(';')[0];

    r = await request('/alarm', { headers: { Cookie } });
    check('dashboard loads after sign-in', r.status === 200 && r.data.includes('id="scene"'), r.status);
    r = await request('/api/state', { headers: { Cookie } });
    check('Arduino is answering', r.json && r.json.link === true, r.json && { state: r.json.state, link: r.json.link });
    r = await post('/api/cmd', { command: 'DISARM' }, { Cookie, Origin: 'https://evil.example' });
    check('command from another site is refused', r.status === 403, r.status);
    r = await post('/api/cmd', { command: 'REBOOT' }, { Cookie });
    check('unknown command is refused', r.status === 400, r.status);
    r = await openSocket({ Origin: 'https://evil.example', Cookie });
    check('live connection from another site is refused', r.status === 401, r.status);

    const live = await openSocket({ Origin: origin, Cookie });
    check('live connection opens after sign-in', live.status === 101, live.status);
    let received = '';
    let closed = false;
    if (live.socket) {
        live.socket.on('data', d => { received += d.toString('latin1'); });
        live.socket.on('close', () => { closed = true; });
        live.socket.on('error', () => {});
    }

    if (flags.includes('--commands')) {
        await post('/api/cmd', { command: 'DISARM' }, { Cookie });   // Known starting point
        await sleep(1000);
        r = await post('/api/cmd', { command: 'ARM' }, { Cookie });
        check('arm command is accepted', r.status === 200, r.json);
        await sleep(1500);
        check('state change arrives live', received.includes('"STATE:ARMING"'));
        r = await post('/api/cmd', { command: 'DISARM' }, { Cookie });
        await sleep(1500);
        r = await request('/api/state', { headers: { Cookie } });
        check('disarm works', r.json && r.json.state === 'DISARMED', r.json && r.json.state);
    }

    r = await post('/alarm/logout', {}, { Cookie });
    await sleep(500);
    check('sign-out closes the live connection', closed);
    r = await request('/api/state', { headers: { Cookie } });
    check('old cookie stops working', r.status === 401, r.status);

    if (flags.includes('--lockout')) {
        let last;
        for (let i = 0; i < 6; i++) last = await post('/alarm/login', { password: 'wrong' });
        check('sixth wrong password is blocked', last.status === 429, last.status);
        r = await post('/alarm/login', { password });
        check('correct password is also blocked meanwhile', r.status === 429, r.status);
    }
    console.log(failed ? failed + ' check(s) failed' : 'All checks passed');
    process.exit(failed ? 1 : 0);
})().catch(err => { console.error('FAIL  ' + err.message); process.exit(1); });
