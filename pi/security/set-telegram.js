#!/usr/bin/env node
/*
 * Connects the alarm to a Telegram bot. Usage: node set-telegram.js <environment-file>
 * Checks the token, finds the chat that wrote to the bot, sends a test message
 * and saves both values. The token is never shown or passed on a command line.
 */
'use strict';
const { environmentFile, ask, request, save, clean, run } = require('./setup-lib.js');
const file = environmentFile();

async function call(token, method, body) {
    const { data } = await request('Telegram', 'https://api.telegram.org/bot' + token + '/' + method, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
    });
    if (!data.ok) throw new Error(data.description || data.message);
    return data.result;
}

run(async () => {
    const token = await ask('Paste the bot token from @BotFather (it will not show), then press Enter: ', true);
    if (!/^\d+:[\w-]{30,}$/.test(token)) throw new Error('That does not look like a bot token.');
    const bot = await call(token, 'getMe');
    console.log('Token accepted. Bot: @' + bot.username);
    console.log('\nNow open https://t.me/' + bot.username + ' on your phone and send it any message.');
    console.log('For a group, add the bot to the group and send /start@' + bot.username + ' there.');
    console.log('Waiting for the message (up to 5 minutes)...');

    let offset;
    const refused = new Set();
    const end = Date.now() + 5 * 60 * 1000;
    while (Date.now() < end) {
        const updates = await call(token, 'getUpdates', { offset, timeout: 10, allowed_updates: ['message'] });
        for (const update of updates) {
            offset = update.update_id + 1;
            const chat = update.message && update.message.chat;
            if (!chat || refused.has(chat.id)) continue;
            // Anyone can write to a bot, so the owner confirms who gets the alerts.
            const name = clean(chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' '));
            if (!/^y/i.test(await ask('Send the alarm alerts to "' + name + '" (' + chat.type + ')? [y/n]'))) {
                refused.add(chat.id);
                continue;
            }
            await call(token, 'sendMessage', { chat_id: chat.id, text: '✅ The anti-theft alarm is connected. Alerts will arrive here.' });
            save(file, { TELEGRAM_TOKEN: token, TELEGRAM_CHAT_ID: chat.id });
            console.log('Saved, and a test message was sent. Restart Node-RED to start the alerts.');
            return;
        }
    }
    throw new Error('No message arrived. Run this again after writing to the bot.');
});
