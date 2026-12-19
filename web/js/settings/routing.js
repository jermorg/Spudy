import { api } from '../api.js';
import { showToast } from '../ui.js';

const ROUTING_ITEMS = [
    { key: 'MESSAGE_TEXT', title: 'Text Messages' },
    { key: 'MESSAGE_PHOTO', title: 'Photos & Images' },
    { key: 'MESSAGE_VIDEO', title: 'Video Files' },
    { key: 'MESSAGE_GIF', title: 'GIF Animations' },
    { key: 'MESSAGE_VIDEO_NOTE', title: 'Video Notes' },
    { key: 'TIKTOK', title: 'TikTok Links (Cobalt)' },
    { key: 'INSTAGRAM', title: 'Instagram Links (Cobalt)' }
];

let indicatorTimeout = null;

function flashSaved() {
    const el = document.getElementById('routing-save-indicator');
    if (!el) return;
    el.classList.remove('opacity-0');
    clearTimeout(indicatorTimeout);
    indicatorTimeout = setTimeout(() => el.classList.add('opacity-0'), 1500);
}

export function renderRouting(settings = {}) {
    const grid = document.getElementById('routing-grid');
    if (!grid) return;

    grid.innerHTML = ROUTING_ITEMS.map(({ key, title }) => {
        const checked = settings[key] ? 'checked' : '';
        return `
      <label class="routing-item flex cursor-pointer select-none items-center justify-between gap-4 rounded-xl border border-[var(--line)] bg-white/[0.015] px-4 py-3.5 hover:border-[var(--line-strong)] hover:bg-white/[0.025]">
        <span class="min-w-0">
          <span class="block text-xs font-medium text-[var(--text)]">${title}</span>
          <span class="mt-0.5 block font-mono text-[10px] uppercase tracking-wider text-[var(--faint)]">${key}</span>
        </span>
        <span class="relative inline-flex shrink-0 items-center">
          <input id="routing-${key}" type="checkbox" data-routing-key="${key}" ${checked} class="peer sr-only">
          <span class="switch" aria-hidden="true"></span>
        </span>
      </label>
    `;
    }).join('');

    grid.querySelectorAll('input[data-routing-key]').forEach((checkbox) => {
        checkbox.addEventListener('change', async () => {
            const payload = {};
            grid.querySelectorAll('input[data-routing-key]').forEach((el) => {
                payload[el.dataset.routingKey.toLowerCase()] = el.checked;
            });

            checkbox.disabled = true;
            try {
                await api.updateSettings(payload);
                flashSaved();
            } catch (err) {
                checkbox.checked = !checkbox.checked;
                showToast(`Failed to save: ${err.message}`, 'error');
            } finally {
                checkbox.disabled = false;
            }
        });
    });
}
