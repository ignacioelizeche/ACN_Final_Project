/* Helpers for set-telegram.js. Tokens are never shown or passed on a command line. */
'use strict';
const fs = require('fs');
const readline = require('readline');

// Node drops a connection attempt after 250 ms by default. These servers are often slower than that.
require('net').setDefaultAutoSelectFamilyAttemptTimeout(5000);

function environmentFile() {
    const file = process.argv[2];
    if (!file || !fs.existsSync(file)) {
        console.error('Usage: node ' + require('path').basename(process.argv[1]) + ' <environment-file>');
        process.exit(1);
    }
    return file;
}

function ask(question, hidden) {
    return new Promise(resolve => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
        process.stdout.write(question);
        if (hidden) rl._writeToOutput = () => {};
        rl.question(hidden ? '' : ' ', answer => {
            rl.close();
            if (hidden) process.stdout.write('\n');
            resolve(answer.trim());
        });
    });
}

async function request(service, url, options) {
    for (let attempt = 1; ; attempt++) {
        try {
            const res = await fetch(url, { ...options, signal: AbortSignal.timeout(25000) });
            const text = await res.text();
            let data;
            try { data = JSON.parse(text); } catch (e) { data = { message: 'unexpected answer (HTTP ' + res.status + ')' }; }
            return { status: res.status, data };
        } catch (e) {
            // Show only the error code: the full error can contain the URL, which has the Telegram token.
            const code = (e.cause && e.cause.code) || e.name;
            if (attempt === 4) throw new Error('The Pi could not reach ' + service + ' (' + code + '). Check its internet connection.');
            await new Promise(resolve => setTimeout(resolve, 2000));
        }
    }
}

function save(file, values) {
    let text = fs.readFileSync(file, 'utf8');
    for (const [key, value] of Object.entries(values)) {
        const line = key + '=' + value;
        const pattern = new RegExp('^' + key + '=.*$', 'm');
        text = pattern.test(text) ? text.replace(pattern, () => line) : text.replace(/\n?$/, '\n') + line + '\n';
    }
    fs.writeFileSync(file, text, { mode: 0o600 });
    fs.chmodSync(file, 0o600);
}

// Names come from other people's accounts: keep only plain characters.
const clean = name => String(name).replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, '');

function run(main) {
    main().then(() => process.exit(0), err => { console.error('\n' + err.message); process.exit(1); });
}

module.exports = { environmentFile, ask, request, save, clean, run };
