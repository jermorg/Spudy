const TelegramBot = require('node-telegram-bot-api');
const { getBotToken, getConfig, addLog } = require('./db');
const { downloadViaCobalt } = require('./cobalt');
const { sendToDiscord } = require('./discord');

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const PENDING_TTL = 10 * 60 * 1000;
const pendingMessages = new Map();

let bot = null;
let activeToken = null;
let botInfo = null;

function logMessage({ msg, from, msgType, payload, webhookName, status, errorMsg = null }) {
    const sender = from || msg?.from || {};
    let preview = '';
    if (msgType === 'MESSAGE_TEXT') {
        preview = payload?.content || msg?.text || '';
    } else if (msgType === 'TIKTOK' || msgType === 'INSTAGRAM') {
        preview = msg?.text || `${msgType} Link`;
    } else if (['MESSAGE_PHOTO', 'MESSAGE_VIDEO', 'MESSAGE_GIF', 'MESSAGE_VIDEO_NOTE'].includes(msgType)) {
        preview = `[${msgType.replace('MESSAGE_', '')} File]`;
    }

    addLog({
        telegramId: sender.id !== undefined && sender.id !== null ? sender.id.toString() : 'unknown',
        username: sender.username ? `@${sender.username}` : sender.first_name || 'Unknown',
        msgType: msgType || 'UNKNOWN',
        payloadPreview: preview,
        webhookName: webhookName || 'null',
        status,
        errorMessage: errorMsg
    });
}

async function safeSendMessage(chatId, text, options) {
    if (!bot || chatId === undefined || chatId === null) return null;
    try {
        return await bot.sendMessage(chatId, text, options);
    } catch (err) {
        console.error('[BOT][❌] Failed to send Telegram message:', err.message);
        return null;
    }
}

function deletePendingMessage(pendingKey) {
    const pending = pendingMessages.get(pendingKey);
    if (!pending) return;
    if (pending.timeout) clearTimeout(pending.timeout);
    pendingMessages.delete(pendingKey);
}

function formatFileSize(bytes) {
    if (!bytes) return 'unknown size';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getBestPhoto(photos) {
    return photos
        .filter((p) => !p.file_size || p.file_size <= MAX_FILE_SIZE)
        .sort((a, b) => (b.file_size || 0) - (a.file_size || 0))[0];
}

async function getTelegramFileUrl(fileId) {
    const file = await bot.getFile(fileId);
    return `https://api.telegram.org/file/bot${activeToken}/${file.file_path}`;
}

async function getTelegramMediaUrl(msg) {
    const media = msg.video || msg.video_note || msg.document || (msg.photo ? getBestPhoto(msg.photo) : null);
    if (!media) return { ok: false, error: `Media file is too large or unavailable (limit ${formatFileSize(MAX_FILE_SIZE)})` };
    if (media.file_size && media.file_size > MAX_FILE_SIZE) {
        return { ok: false, error: `File too large: ${formatFileSize(media.file_size)} (limit ${formatFileSize(MAX_FILE_SIZE)})` };
    }

    const url = await getTelegramFileUrl(media.file_id);
    return { ok: true, url };
}

async function getUserPhotoUrl(userId) {
    try {
        const profilePhotos = await bot.getUserProfilePhotos(userId);
        if (!profilePhotos.total_count || !profilePhotos.photos?.length) return null;

        const latestPhotoSizes = profilePhotos.photos[0];
        const targetSize = latestPhotoSizes[latestPhotoSizes.length - 2] || latestPhotoSizes[0];
        if (!targetSize?.file_id) return null;
        return await getTelegramFileUrl(targetSize.file_id);
    } catch (err) {
        console.error('[BOT][⚠️] Failed to fetch user profile photo:', err.message);
        return null;
    }
}

function extractUrls(msg) {
    const urls = [];
    const seen = new Set();
    const add = (value) => {
        if (!value) return;
        const trimmed = value.trim().replace(/[),.;!?]+$/, '');
        if (trimmed && !seen.has(trimmed)) {
            seen.add(trimmed);
            urls.push(trimmed);
        }
    };

    if (typeof msg.text === 'string') {
        for (const entity of msg.entities || []) {
            if (entity.type === 'text_link' && entity.url) {
                add(entity.url);
            } else if (entity.type === 'url') {
                add(msg.text.slice(entity.offset, entity.offset + entity.length));
            }
        }
        for (const match of msg.text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
            add(match[0]);
        }
    }

    return urls;
}

function getHostname(value) {
    try {
        return new URL(value).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
        return null;
    }
}

function isDomain(hostname, domain) {
    return hostname === domain || Boolean(hostname && hostname.endsWith(`.${domain}`));
}

async function handleMessage(msg) {
    if (!msg.from) return;

    const userId = msg.from.id.toString();
    let detectedType = null;
    let payload = null;
    let webhookLabel = 'null';

    try {
        const { webhooks, webhookNames, users, settings } = getConfig();
        const available = [...new Set(users[userId]?.length ? users[userId] : users['0'] || [])];
        if (!available.length) return;
        if (available.length === 1) {
            webhookLabel = webhookNames[available[0]] || available[0];
        }

        const mediaRules = [
            { check: msg.photo && settings.MESSAGE_PHOTO, type: 'MESSAGE_PHOTO' },
            { check: msg.video && settings.MESSAGE_VIDEO, type: 'MESSAGE_VIDEO' },
            { check: msg.document && settings.MESSAGE_GIF, type: 'MESSAGE_GIF' },
            { check: msg.video_note && settings.MESSAGE_VIDEO_NOTE, type: 'MESSAGE_VIDEO_NOTE' }
        ];

        const matchedMedia = mediaRules.find((r) => r.check);

        if (matchedMedia) {
            const media = await getTelegramMediaUrl(msg);
            if (!media.ok) {
                logMessage({ msg, msgType: matchedMedia.type, payload: null, webhookName: webhookLabel, status: false, errorMsg: media.error });
                return safeSendMessage(msg.chat.id, 'File too big (');
            }
            payload = { files: [{ attachment: media.url }] };
            detectedType = matchedMedia.type;
        } else if (msg.text) {
            let mediaUrl = null;
            for (const candidate of extractUrls(msg)) {
                const hostname = getHostname(candidate);
                if (!hostname) continue;

                if (settings.TIKTOK && isDomain(hostname, 'tiktok.com')) {
                    detectedType = 'TIKTOK';
                    mediaUrl = candidate;
                    break;
                }
                if (settings.INSTAGRAM && isDomain(hostname, 'instagram.com')) {
                    detectedType = 'INSTAGRAM';
                    mediaUrl = candidate;
                    break;
                }
            }

            if (mediaUrl) {
                const result = await downloadViaCobalt(mediaUrl);
                if (!result.ok) {
                    logMessage({ msg, msgType: detectedType, payload: null, webhookName: webhookLabel, status: false, errorMsg: result.error });
                    return safeSendMessage(msg.chat.id, result.tooLarge ? `❌ ${result.error}` : '❌');
                }
                payload = { files: result.files };
            } else if (settings.MESSAGE_TEXT) {
                detectedType = 'MESSAGE_TEXT';
                payload = { content: msg.text };
            }
        }

        if (!payload) return;

        const options = {
            username: msg.from.first_name,
            avatarURL: await getUserPhotoUrl(msg.from.id)
        };

        if (available.length === 1) {
            const targetKey = available[0];
            const webhookUrl = webhooks[targetKey];
            const currentWebhookName = webhookNames[targetKey] || targetKey;

            if (!webhookUrl) {
                logMessage({ msg, msgType: detectedType, payload, webhookName: currentWebhookName, status: false, errorMsg: 'Webhook URL not found' });
                return safeSendMessage(msg.chat.id, '[BOT][❌] Webhook URL not found');
            }

            try {
                await sendToDiscord(webhookUrl, payload, options);
                logMessage({ msg, msgType: detectedType, payload, webhookName: currentWebhookName, status: true });
                return safeSendMessage(msg.chat.id, '✅');
            } catch (err) {
                logMessage({ msg, msgType: detectedType, payload, webhookName: currentWebhookName, status: false, errorMsg: err.message });
                return safeSendMessage(msg.chat.id, '❌');
            }
        }

        const buttons = available.map((k) => [{ text: webhookNames[k] || k, callback_data: `send:${k}` }]);
        const sentMessage = await bot.sendMessage(msg.chat.id, 'Send to?:', {
            reply_markup: { inline_keyboard: buttons },
            reply_to_message_id: msg.message_id
        });

        const pendingKey = `${msg.chat.id}:${sentMessage.message_id}`;
        const timeout = setTimeout(() => {
            pendingMessages.delete(pendingKey);
        }, PENDING_TTL);
        if (typeof timeout.unref === 'function') timeout.unref();

        pendingMessages.set(pendingKey, {
            payload,
            options,
            detectedType,
            originalMsg: msg,
            sending: false,
            timeout
        });
    } catch (err) {
        console.error('[BOT][❌] Error processing message:', err.message);
        logMessage({ msg, msgType: detectedType, payload, webhookName: webhookLabel, status: false, errorMsg: err.message });
        await safeSendMessage(msg.chat.id, '❌');
    }
}

async function handleCallbackQuery(query) {
    const chatId = query.message?.chat?.id;
    const messageId = query.message?.message_id;
    const data = query.data || '';
    const [action, key] = data.split(':');

    const pendingKey = `${chatId}:${messageId}`;
    const pending = pendingMessages.get(pendingKey);
    const fallbackMsg = { from: query.from };
    let webhookLabel = key || 'null';

    try {
        if (action !== 'send') {
            return await bot.answerCallbackQuery(query.id);
        }

        if (!pending) {
            logMessage({
                msg: fallbackMsg,
                msgType: 'UNKNOWN',
                payload: null,
                webhookName: key || 'null',
                status: false,
                errorMsg: 'Pending request not found (expired or bot restarted)'
            });
            try {
                await bot.editMessageText('❌', { chat_id: chatId, message_id: messageId });
            } catch (err) {
                console.error('[BOT][❌] Failed to mark expired callback:', err.message);
            }
            return await bot.answerCallbackQuery(query.id);
        }

        const authorId = pending.originalMsg?.from?.id;
        if (authorId === undefined || String(query.from?.id) !== String(authorId)) {
            return await bot.answerCallbackQuery(query.id, {
                text: 'Only the message author can choose'
            });
        }

        if (pending.sending) {
            return await bot.answerCallbackQuery(query.id);
        }

        const { webhooks, webhookNames, users } = getConfig();
        const allowedKeys = [...new Set(users[String(authorId)]?.length ? users[String(authorId)] : users['0'] || [])];
        if (!allowedKeys.includes(key)) {
            return await bot.answerCallbackQuery(query.id, {
                text: 'Webhook is not available'
            });
        }

        const webhookUrl = webhooks[key];
        const currentWebhookName = webhookNames[key] || key;
        webhookLabel = currentWebhookName;
        pending.sending = true;

        if (!webhookUrl) {
            logMessage({ msg: pending.originalMsg, msgType: pending.detectedType, payload: pending.payload, webhookName: key, status: false, errorMsg: 'Webhook not found during callback' });
            deletePendingMessage(pendingKey);
            await safeSendMessage(chatId, '❌');
            return await bot.answerCallbackQuery(query.id);
        }

        try {
            await sendToDiscord(webhookUrl, pending.payload, pending.options);
        } catch (err) {
            console.error('[BOT][❌] Error sending via button:', err.message);
            pending.sending = false;
            logMessage({ msg: pending.originalMsg, msgType: pending.detectedType, payload: pending.payload, webhookName: currentWebhookName, status: false, errorMsg: err.message });
            await safeSendMessage(chatId, '❌');
            return await bot.answerCallbackQuery(query.id);
        }

        logMessage({ msg: pending.originalMsg, msgType: pending.detectedType, payload: pending.payload, webhookName: currentWebhookName, status: true });
        deletePendingMessage(pendingKey);
        try {
            await bot.editMessageText('✅', { chat_id: chatId, message_id: messageId });
        } catch (err) {
            console.error('[BOT][❌] Failed to update callback message:', err.message);
        }
        return await bot.answerCallbackQuery(query.id);
    } catch (err) {
        console.error('[BOT][❌] Error handling callback query:', err.message);
        if (pending) pending.sending = false;
        const originalMsg = pending?.originalMsg || fallbackMsg;
        logMessage({
            msg: originalMsg,
            msgType: pending?.detectedType || 'UNKNOWN',
            payload: pending?.payload || null,
            webhookName: webhookLabel,
            status: false,
            errorMsg: err.message
        });
        await safeSendMessage(chatId, '❌');
        try {
            await bot.answerCallbackQuery(query.id);
        } catch (answerErr) {
            console.error('[BOT][❌] Failed to answer callback query:', answerErr.message);
        }
    }
}

async function startBot() {
    const token = getBotToken();

    if (!token) {
        console.log('[BOT][⚠️] BOT TOKEN NOT FOUND. Set it via Web UI to start the bot.');
        return null;
    }

    if (bot) {
        await bot.stopPolling();
        bot.removeAllListeners();
        bot = null;
        botInfo = null;
    }

    for (const pending of pendingMessages.values()) {
        if (pending.timeout) clearTimeout(pending.timeout);
    }
    pendingMessages.clear();

    activeToken = token;
    const instance = new TelegramBot(token, { polling: true });
    instance.on('message', handleMessage);
    instance.on('callback_query', handleCallbackQuery);

    try {
        botInfo = await instance.getMe();
    } catch (err) {
        console.error('[BOT][❌] Failed to fetch bot info:', err.message);
    }

    bot = instance;
    console.log(`[BOT][✅] Telegram bot started${botInfo?.username ? ` (@${botInfo.username})` : ''}`);
    return getBotStatus();
}

function getBotStatus() {
    return {
        running: Boolean(bot),
        username: botInfo?.username || null,
        firstName: botInfo?.first_name || null
    };
}

module.exports = { startBot, getBotStatus };
