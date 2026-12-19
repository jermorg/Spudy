import { api } from '../api.js';
import { showToast, renderBotStatusPill } from '../ui.js';

const BADGE_BASE = 'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium';
const BADGE_OK = `${BADGE_BASE} border-emerald-400/20 bg-emerald-400/10 text-emerald-300`;
const BADGE_WARN = `${BADGE_BASE} border-amber-400/20 bg-amber-400/10 text-amber-200`;
const BADGE_ERR = `${BADGE_BASE} border-rose-400/20 bg-rose-400/10 text-rose-300`;
const BADGE_IDLE = `${BADGE_BASE} border-white/10 bg-white/[0.04] text-[var(--muted)]`;

export function renderCredentials(settings = {}, botStatus = {}) {
    const cobaltInput = document.getElementById('cobalt-url');
    const tokenBadge = document.getElementById('token-status-badge');

    if (cobaltInput && settings.COBALT_URL) {
        cobaltInput.value = settings.COBALT_URL;
    }

    if (tokenBadge) {
        if (botStatus?.running) {
            tokenBadge.className = `${BADGE_OK} font-mono`;
            tokenBadge.textContent = `Active: @${botStatus.username || 'bot'}`;
        } else {
            tokenBadge.className = BADGE_WARN;
            tokenBadge.textContent = 'Not connected';
        }
    }
}

export function initCredentials() {
    const tokenInput = document.getElementById('telegram-token');
    const toggleBtn = document.getElementById('toggle-token-btn');
    const eyeOpenIcon = document.getElementById('eye-open-icon');
    const eyeOffIcon = document.getElementById('eye-off-icon');
    const saveTokenBtn = document.getElementById('save-token-btn');

    const cobaltInput = document.getElementById('cobalt-url');
    const testCobaltBtn = document.getElementById('test-cobalt-btn');
    const saveCobaltBtn = document.getElementById('save-cobalt-btn');
    const cobaltBadge = document.getElementById('cobalt-status-badge');

    toggleBtn?.addEventListener('click', () => {
        const reveal = tokenInput.type === 'password';
        tokenInput.type = reveal ? 'text' : 'password';
        toggleBtn.setAttribute('aria-pressed', String(reveal));
        toggleBtn.setAttribute('aria-label', reveal ? 'Hide token' : 'Show token');
        eyeOpenIcon?.classList.toggle('hidden', reveal);
        eyeOffIcon?.classList.toggle('hidden', !reveal);
    });

    saveTokenBtn?.addEventListener('click', async () => {
        const token = tokenInput.value.trim();
        if (!token) {
            showToast('Enter a Telegram bot token first', 'error');
            return;
        }

        saveTokenBtn.disabled = true;
        saveTokenBtn.textContent = 'Verifying...';

        try {
            const res = await api.saveToken(token);
            tokenInput.value = '';
            renderBotStatusPill(res.bot);
            renderCredentials({}, res.bot);
            showToast(`Bot @${res.bot?.username || ''} started!`, 'success');
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            saveTokenBtn.disabled = false;
            saveTokenBtn.textContent = 'Save & Apply';
        }
    });

    testCobaltBtn?.addEventListener('click', async () => {
        const url = cobaltInput.value.trim();
        if (!url) {
            showToast('Enter Cobalt API URL first', 'error');
            return;
        }

        testCobaltBtn.disabled = true;
        testCobaltBtn.textContent = 'Testing...';
        cobaltBadge.className = BADGE_IDLE;
        cobaltBadge.textContent = 'Checking connection...';

        try {
            const res = await api.testCobalt(url);
            const ver = res.version ? `v${res.version} • ` : '';
            cobaltBadge.className = `${BADGE_OK} font-mono`;
            cobaltBadge.textContent = `Connected (${ver}${res.latency}ms)`;
            cobaltBadge.title = '';
            showToast('Cobalt API is reachable!', 'success');
        } catch (err) {
            cobaltBadge.className = `${BADGE_ERR} max-w-[240px] truncate`;
            cobaltBadge.textContent = err.message;
            cobaltBadge.title = err.message;
            showToast(err.message, 'error');
        } finally {
            testCobaltBtn.disabled = false;
            testCobaltBtn.textContent = 'Test';
        }
    });

    saveCobaltBtn?.addEventListener('click', async () => {
        const url = cobaltInput.value.trim();
        if (!url) {
            showToast('Enter Cobalt API URL first', 'error');
            return;
        }

        saveCobaltBtn.disabled = true;
        saveCobaltBtn.textContent = 'Saving...';

        try {
            await api.saveCobalt(url);
            showToast('Cobalt URL saved', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            saveCobaltBtn.disabled = false;
            saveCobaltBtn.textContent = 'Save';
        }
    });
}
