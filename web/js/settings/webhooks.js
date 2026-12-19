import { api } from '../api.js';
import { escapeHtml, showToast, confirmAction } from '../ui.js';

export function renderWebhooks(webhooks = {}, webhookNames = {}, onReload) {
    const tbody = document.getElementById('webhooks-table-body');
    if (!tbody) return;

    const keys = Object.keys(webhooks);
    if (!keys.length) {
        tbody.innerHTML = `<tr><td colspan="3" class="px-4 py-12 text-center text-xs text-[var(--faint)]">No webhooks added yet</td></tr>`;
        return;
    }

    tbody.innerHTML = keys
        .map((key) => {
            const name = webhookNames[key] || key;
            const url = webhooks[key];
            return `
        <tr class="transition-colors hover:bg-white/[0.02]">
          <td class="px-4 py-3.5 text-xs font-medium text-[var(--text)]">${escapeHtml(name)}</td>
          <td class="max-w-xs truncate px-4 py-3.5 font-mono text-[11px] text-[var(--faint)]" title="${escapeHtml(url)}">${escapeHtml(url)}</td>
          <td class="whitespace-nowrap px-4 py-3.5 text-right">
            <div class="inline-flex items-center gap-1.5">
              <button type="button" data-test-wh="${escapeHtml(key)}" class="rounded-lg border border-[#a4a3f2]/20 bg-[#a4a3f2]/[0.08] px-2.5 py-1 text-[10px] font-medium text-[#c7c9f7] transition hover:bg-[#a4a3f2]/15 hover:text-white disabled:cursor-wait disabled:opacity-60 cursor-pointer">Test</button>
              <button type="button" data-del-wh="${escapeHtml(key)}" data-wh-name="${escapeHtml(name)}" class="rounded-lg px-2.5 py-1 text-[10px] font-medium text-[var(--muted)] transition hover:bg-rose-400/10 hover:text-rose-200 cursor-pointer">Delete</button>
            </div>
          </td>
        </tr>
      `;
        })
        .join('');

    tbody.querySelectorAll('button[data-test-wh]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const key = btn.dataset.testWh;
            const prev = btn.textContent;
            btn.disabled = true;
            btn.textContent = 'Sending...';
            try {
                await api.testWebhook(key);
                showToast('Test message sent to Discord!', 'success');
            } catch (err) {
                showToast(`Webhook test failed: ${err.message}`, 'error');
            } finally {
                btn.disabled = false;
                btn.textContent = prev;
            }
        });
    });

    tbody.querySelectorAll('button[data-del-wh]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const key = btn.dataset.delWh;
            const name = btn.dataset.whName;
            const ok = await confirmAction(`Delete webhook "${name}"?`, 'Users assigned to this webhook will lose access to it.');
            if (!ok) return;

            try {
                await api.deleteWebhook(key);
                showToast('Webhook deleted', 'success');
                await onReload();
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });
}

export function initWebhooksForm(onReload) {
    const form = document.getElementById('webhook-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nameInput = document.getElementById('wh-name');
        const urlInput = document.getElementById('wh-url');
        const submitBtn = form.querySelector('button[type="submit"]');
        const name = nameInput.value.trim();
        const url = urlInput.value.trim();

        if (!name || !url) return;

        if (submitBtn) submitBtn.disabled = true;
        try {
            await api.addWebhook({ name, url });
            form.reset();
            showToast(`Webhook "${name}" added`, 'success');
            await onReload();
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    });
}
