#!/usr/bin/env node
/* Sets the dashboard password. Usage: node set-password.js <password-file> */
'use strict';
const fs = require('fs');
const readline = require('readline');
const { hashPassword } = require('./alarm-auth');

const file = process.argv[2];
if (!file) { console.error('Usage: node set-password.js <password-file>'); process.exit(1); }

function ask(question) {
    return new Promise(resolve => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
        process.stdout.write(question);
        rl._writeToOutput = () => {};   // Do not show what is typed
        rl.question('', answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
    });
}

(async () => {
    const password = await ask('New dashboard password (12 characters or more): ');
    if (password.length < 12 || password.length > 256) { console.error('Use 12 to 256 characters.'); process.exit(1); }
    if (await ask('Type it again: ') !== password) { console.error('The passwords do not match.'); process.exit(1); }
    fs.writeFileSync(file, await hashPassword(password) + '\n', { mode: 0o600 });
    fs.chmodSync(file, 0o600);
    console.log('Password saved. It applies to the next sign-in.');
})();
