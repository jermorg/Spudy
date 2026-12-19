const fs = require('fs');

const MAX_FILES_PER_MESSAGE = 10;

function buildPayload(payload, options, includeContent) {
    const body = {};

    if (includeContent) {
        if (payload.content !== undefined) body.content = payload.content;
        if (payload.embeds !== undefined) body.embeds = payload.embeds;
    }

    const username = options?.username ?? payload.username;
    if (username !== undefined) body.username = username;

    const avatar = options?.avatarURL
        ?? options?.avatar_url
        ?? payload.avatarURL
        ?? payload.avatar_url;
    if (avatar !== undefined) body.avatar_url = avatar;

    return body;
}

async function resolveAttachment(file, index) {
    const source = file?.attachment ?? file;
    let filename = file?.name;
    let buffer;

    if (Buffer.isBuffer(source)) {
        buffer = source;
    } else if (source instanceof Uint8Array) {
        buffer = Buffer.from(source);
    } else if (source instanceof ArrayBuffer) {
        buffer = Buffer.from(source);
    } else if (typeof source === 'string') {
        if (/^https?:\/\//i.test(source)) {
            const response = await fetch(source);
            if (!response.ok) {
                throw new Error(`Failed to download attachment: HTTP ${response.status}`);
            }
            buffer = Buffer.from(await response.arrayBuffer());
            if (!filename) {
                try {
                    const name = new URL(source).pathname.split('/').pop();
                    if (name) filename = decodeURIComponent(name);
                } catch {}
            }
        } else {
            buffer = await fs.promises.readFile(source);
            if (!filename) filename = source.split(/[\\/]/).pop();
        }
    } else if (source && typeof source.arrayBuffer === 'function') {
        buffer = Buffer.from(await source.arrayBuffer());
    } else {
        throw new Error('Unsupported attachment type');
    }

    return {
        buffer,
        filename: filename || `attachment-${index + 1}`
    };
}

async function postWebhook(webhookUrl, payloadJson, files) {
    const headers = {};
    let body;

    if (files.length) {
        const form = new FormData();
        form.append('payload_json', JSON.stringify(payloadJson));
        files.forEach((file, index) => {
            form.append(`files[${index}]`, new Blob([file.buffer]), file.filename);
        });
        body = form;
    } else {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(payloadJson);
    }

    let response;
    try {
        response = await fetch(webhookUrl, { method: 'POST', headers, body });
    } catch (err) {
        throw new Error(err.cause?.code || err.cause?.message || err.message);
    }

    if (!response.ok) {
        let message = `Discord webhook request failed with status ${response.status}`;
        try {
            const text = await response.text();
            if (text) {
                try {
                    const data = JSON.parse(text);
                    message = data?.message || `${message}: ${text}`;
                } catch {
                    message = `${message}: ${text}`;
                }
            }
        } catch {}
        throw new Error(message);
    }
}

async function sendToDiscord(webhookUrl, payload = {}, options = {}) {
    const files = Array.isArray(payload.files) ? payload.files : [];

    if (!files.length) {
        await postWebhook(webhookUrl, buildPayload(payload, options, true), []);
        return;
    }

    for (let i = 0; i < files.length; i += MAX_FILES_PER_MESSAGE) {
        const includeContent = i === 0;
        const chunk = files.slice(i, i + MAX_FILES_PER_MESSAGE);
        const resolved = [];
        for (let j = 0; j < chunk.length; j++) {
            resolved.push(await resolveAttachment(chunk[j], i + j));
        }
        await postWebhook(webhookUrl, buildPayload(payload, options, includeContent), resolved);
    }
}

module.exports = { sendToDiscord };