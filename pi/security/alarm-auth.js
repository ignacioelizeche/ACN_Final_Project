/*
 * Login, sessions and request checks for the alarm dashboard.
 *
 * Node-RED calls this module for every request to an "http in" node
 * (httpNodeMiddleware) and for every WebSocket handshake
 * (webSocketNodeVerifyClient). See settings.js. No external packages.
 *
 * Without a valid session only the login page and its static files are served.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const COOKIE = '__Host-alarm';
const SESSION_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 50;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_CLIENT = 5;
const MAX_FAILS_TOTAL = 40;
const MAX_LOGIN_BODY = 2048;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const ASSETS = {
    'dashboard.css': 'text/css; charset=utf-8',
    'dashboard.js': 'text/javascript; charset=utf-8',
    'login.js': 'text/javascript; charset=utf-8',
    'manifest.webmanifest': 'application/manifest+json',
    'icon-180.png': 'image/png',
    'icon-512.png': 'image/png',
    'barlow-500.woff2': 'font/woff2',
    'barlow-600.woff2': 'font/woff2'
};

const HEADERS = {
    'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
        "connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cache-Control': 'no-store'
};

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

function scrypt(password, salt) {
    return new Promise((resolve, reject) =>
        crypto.scrypt(password.normalize('NFKC'), salt, 32, SCRYPT, (err, key) => err ? reject(err) : resolve(key)));
}

async function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    return salt.toString('hex') + ':' + (await scrypt(password, salt)).toString('hex');
}

async function checkPassword(password, stored) {
    const [salt, hash] = stored.split(':').map(part => Buffer.from(part, 'hex'));
    if (!salt || !hash || hash.length !== 32) throw new Error('password file is damaged');
    return crypto.timingSafeEqual(await scrypt(password, salt), hash);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', chunk => {
            size += chunk.length;
            if (size > MAX_LOGIN_BODY) { reject(new Error('too large')); return; }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

/**
 * passwordFile  file written by set-password.js
 * webDir        folder with login.html and the static files
 * origins       allowed page origins, e.g. ["https://group4.local"]
 */
function createAlarmAuth({ passwordFile, webDir, origins, now = Date.now, log = console.warn }) {
    const sessions = new Map();   // sha256(token) -> { expires, sockets }
    const failures = new Map();   // client -> { count, since }

    // Node-RED only listens on localhost, so this header always comes from Caddy.
    const clientOf = req => String(req.headers['x-real-ip'] || req.socket.remoteAddress || 'unknown');

    function endSession(id) {
        const session = sessions.get(id);
        if (!session) return;
        sessions.delete(id);
        for (const socket of session.sockets) socket.destroy();
    }

    function sweep() {
        for (const [id, session] of sessions) if (session.expires <= now()) endSession(id);
        for (const [client, f] of failures) if (now() - f.since > WINDOW_MS) failures.delete(client);
    }
    setInterval(sweep, 60 * 1000).unref();

    function sessionId(req) {
        for (const part of String(req.headers.cookie || '').split(';')) {
            const eq = part.indexOf('=');
            if (eq > 0 && part.slice(0, eq).trim() === COOKIE) {
                const id = sha256(part.slice(eq + 1).trim());
                const session = sessions.get(id);
                if (session && session.expires > now()) return id;
            }
        }
        return null;
    }

    const originAllowed = req => origins.includes(req.headers.origin);

    function isBlocked(client) {
        sweep();
        let total = 0;
        for (const f of failures.values()) total += f.count;
        const mine = failures.get(client);
        return total >= MAX_FAILS_TOTAL || (mine && mine.count >= MAX_FAILS_PER_CLIENT);
    }

    function countAttempt(client) {
        const f = failures.get(client) || { count: 0, since: now() };
        f.count += 1;
        failures.set(client, f);
    }

    const json = (res, status, body) => res.status(status).json(body);

    function sendFile(res, file, type) {
        fs.readFile(path.join(webDir, file), (err, data) => {
            if (err) { res.status(500).type('text/plain').send('Missing file on the Pi: ' + file); return; }
            res.setHeader('Content-Type', type);
            res.end(data);
        });
    }

    async function login(req, res) {
        const client = clientOf(req);
        if (isBlocked(client)) {
            res.setHeader('Retry-After', String(WINDOW_MS / 1000));
            return json(res, 429, { ok: false, error: 'Too many attempts. Try again in 15 minutes.' });
        }
        // Counted before the slow hash, so parallel guesses cannot slip past the limit.
        countAttempt(client);

        let ok = false;
        try {
            const password = JSON.parse(await readBody(req)).password;
            const stored = fs.readFileSync(passwordFile, 'utf8').trim();
            ok = typeof password === 'string' && password.length <= 256 && await checkPassword(password, stored);
        } catch (err) {
            if (err.code === 'ENOENT') {
                log('[alarm-auth] no password set: run set-password.js');
                return json(res, 503, { ok: false, error: 'No password is set on the Pi yet.' });
            }
        }
        if (!ok) {
            log('[alarm-auth] failed sign-in from ' + client.replace(/[^\w.:-]/g, '?'));
            return json(res, 401, { ok: false, error: 'Wrong password.' });
        }

        failures.delete(client);
        if (sessions.size >= MAX_SESSIONS) endSession(sessions.keys().next().value);
        const token = crypto.randomBytes(32).toString('base64url');
        sessions.set(sha256(token), { expires: now() + SESSION_MS, sockets: new Set() });
        res.setHeader('Set-Cookie', COOKIE + '=' + token +
            '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + SESSION_MS / 1000);
        return json(res, 200, { ok: true });
    }

    function middleware(req, res, next) {
        for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
        const url = req.path;

        // Any request that changes something must come from our own page.
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            if (!originAllowed(req)) return json(res, 403, { ok: false, error: 'Request blocked: unknown origin.' });
            if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
                return json(res, 415, { ok: false, error: 'Send JSON.' });
            }
        }

        if (url.startsWith('/alarm/assets/')) {
            const file = url.slice('/alarm/assets/'.length);
            if (!Object.prototype.hasOwnProperty.call(ASSETS, file)) return res.status(404).end();
            return sendFile(res, file, ASSETS[file]);
        }
        if (url === '/alarm/login') {
            if (req.method === 'POST') return login(req, res).catch(next);
            if (sessionId(req)) return res.redirect(303, '/alarm');
            return sendFile(res, 'login.html', 'text/html; charset=utf-8');
        }

        const id = sessionId(req);
        if (!id) {
            if (url === '/alarm') return res.redirect(303, '/alarm/login');
            return json(res, 401, { ok: false, error: 'Sign in first.' });
        }
        if (url === '/alarm/logout' && req.method === 'POST') {
            endSession(id);
            res.setHeader('Set-Cookie', COOKIE + '=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
            return json(res, 200, { ok: true });
        }
        return next();
    }

    function verifyClient(info) {
        const id = originAllowed(info.req) && sessionId(info.req);
        if (!id) return false;
        const { sockets } = sessions.get(id);
        const socket = info.req.socket;
        sockets.add(socket);          // Closed on sign-out or when the session expires
        socket.once('close', () => sockets.delete(socket));
        return true;
    }

    return { middleware, verifyClient };
}

module.exports = { createAlarmAuth, hashPassword, checkPassword };
