const axios = require('axios');
const { getCobaltUrl } = require('./db');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const COBALT_TIMEOUT = 15_000;
const DOWNLOAD_TIMEOUT = 30_000;
const MAX_DOWNLOAD_SIZE = 10 * 1024 * 1024;

function resolveCobaltUrl() {
    return getCobaltUrl() || process.env.COBALT_LOCAL_URL || null;
}

function tooLargeError() {
    const error = new Error('File too large (limit 10 MB)');
    error.code = 'FILE_TOO_LARGE';
    return error;
}

function isTooLargeResponse(err) {
    return /maxContentLength/i.test(err?.message || '');
}

async function downloadBuffer(url, options) {
    try {
        const response = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: DOWNLOAD_TIMEOUT,
            maxContentLength: MAX_DOWNLOAD_SIZE,
            maxBodyLength: MAX_DOWNLOAD_SIZE,
            ...options
        });
        const buffer = Buffer.from(response.data);
        if (buffer.length > MAX_DOWNLOAD_SIZE) throw tooLargeError();
        return buffer;
    } catch (err) {
        if (err.code === 'FILE_TOO_LARGE' || isTooLargeResponse(err)) throw tooLargeError();
        throw err;
    }
}

async function downloadAsBuffer(url) {
    if (!url.includes('umbrel.local')) {
        return downloadBuffer(url);
    }

    const cobaltUrl = resolveCobaltUrl();
    const targetUrl = new URL(url);
    const cobaltBase = new URL(cobaltUrl);

    return downloadBuffer(`${cobaltBase.origin}${targetUrl.pathname}${targetUrl.search}`, {
        headers: { Host: cobaltBase.hostname }
    });
}

async function downloadViaCobalt(url) {
    const cobaltUrl = resolveCobaltUrl();
    if (!cobaltUrl) {
        return { ok: false, error: 'Cobalt API URL is not configured' };
    }

    const retryDelays = [0, 0, 3000, 5000];
    let lastError = 'Cobalt download failed';

    for (let attempt = 0; attempt < retryDelays.length; attempt++) {
        if (retryDelays[attempt] > 0) {
            await sleep(retryDelays[attempt]);
        }

        try {
            const { data } = await axios.post(
                cobaltUrl,
                { localProcessing: 'preferred', url },
                {
                  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
                  validateStatus: (status) => status < 600,
                  timeout: COBALT_TIMEOUT
                }
            );

            if (data?.status === 'error' && data?.error?.code === 'error.api.fetch.fail') {
                lastError = `Cobalt could not fetch media (${data.error.code})`;
                if (attempt === retryDelays.length - 1) {
                    return { ok: false, error: lastError };
                }
                continue;
            }

            if (!['redirect', 'tunnel', 'picker'].includes(data?.status)) {
                const code = data?.error?.code ? ` (${data.error.code})` : '';
                const error = `Unexpected Cobalt status: ${data?.status || 'unknown'}${code}`;
                console.error('[COBALT][❌] Unexpected status:', data);
                return { ok: false, error };
            }

            if (data.status === 'redirect' || data.status === 'tunnel') {
                const videoBuffer = await downloadAsBuffer(data.url);
                return { ok: true, files: [{ attachment: videoBuffer, name: data.filename || 'video.mp4' }] };
            }

            const files = [];
            if (data.audio) {
                try {
                    const audioBuffer = await downloadAsBuffer(data.audio);
                    files.push({ attachment: audioBuffer, name: 'music_from_video.mp3' });
                } catch (err) {
                    console.error('[COBALT][❌] Audio download error:', err.message);
                }
            }

            if (Array.isArray(data.picker)) {
                data.picker
                    .filter((item) => item.type === 'photo')
                    .forEach((item, index) => {
                        files.push({
                            attachment: item.url,
                            name: `photo_${Date.now()}_${index}.jpeg`
                        });
                    });
            }

            if (files.length === 0) {
                return { ok: false, error: 'Cobalt returned no downloadable media' };
            }

            return { ok: true, files };
        } catch (err) {
            if (err.code === 'FILE_TOO_LARGE') {
                return { ok: false, error: err.message, tooLarge: true };
            }
            lastError = `Cobalt request failed: ${err.code || err.message}`;
            console.error(`[COBALT][❌] Attempt ${attempt + 1} error:`, err.message);
            if (attempt === retryDelays.length - 1) {
                return { ok: false, error: lastError };
            }
        }
    }

    return { ok: false, error: lastError };
}

module.exports = { downloadViaCobalt };
