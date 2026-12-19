const axios = require('axios');
const { getCobaltUrl } = require('./db');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function resolveCobaltUrl() {
    return getCobaltUrl() || process.env.COBALT_LOCAL_URL || null;
}

async function downloadAsBuffer(url) {
    if (!url.includes('umbrel.local')) {
        const response = await axios.get(url, { responseType: 'arraybuffer' });
        return Buffer.from(response.data);
    }

    const cobaltUrl = resolveCobaltUrl();
    const targetUrl = new URL(url);
    const cobaltBase = new URL(cobaltUrl);

    const response = await axios.get(`${cobaltBase.origin}${targetUrl.pathname}${targetUrl.search}`, {
        responseType: 'arraybuffer',
        headers: { Host: cobaltBase.hostname }
    });

    return Buffer.from(response.data);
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
                  validateStatus: (status) => status < 600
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
