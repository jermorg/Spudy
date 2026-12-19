import { api } from './api.js';
import { escapeHtml, showToast, confirmAction, renderBotStatusPill } from './ui.js';

let allLogs = [];
let activeFilter = 'all';
let pollTimer = null;

function formatDate(value) {
    return value ? value.replace('T', ' ').split('.')[0] : '';
}

function renderEmptyState(title, description) {
    return `
        <tr>
            <td colspan="5" class="px-4 py-16 text-center">
                <div class="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.06] bg-white/[0.025] text-[var(--faint)]">
                    <svg class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 13.5h3.86a2.25 2.25 0 012.012 1.244l.256.512a2.25 2.25 0 002.013 1.244h3.218a2.25 2.25 0 002.013-1.244l.256-.512a2.25 2.25 0 012.013-1.244h3.859m-19.5.338V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 00-2.15-1.588H6.911a2.25 2.25 0 00-2.15 1.588L2.35 13.177a2.25 2.25 0 00-.1.661z" />
                    </svg>
                </div>
                <p class="text-xs font-medium text-[var(--soft)]">${title}</p>
                <p class="mt-1 text-[11px] text-[var(--faint)]">${description}</p>
            </td>
        </tr>
    `;
}

function renderTable() {
    const tbody = document.getElementById('logs-table-body');
    const count = document.getElementById('log-count');
    const filtered = allLogs.filter((log) => {
        if (activeFilter === 'success') return log.status === 1;
        if (activeFilter === 'error') return log.status === 0;
        return true;
    });

    if (count) {
        count.textContent = `${filtered.length} of ${allLogs.length} entries`;
    }

    if (!filtered.length) {
        tbody.innerHTML = allLogs.length
            ? renderEmptyState('Nothing matches this filter', 'Try selecting a different request status.')
            : renderEmptyState('No requests yet', 'Forwarded messages will appear here.');
        return;
    }

    tbody.innerHTML = filtered
        .map((log, idx) => {
            const ok = log.status === 1;
            const badge = ok
                ? `<span class="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/[0.08] px-2.5 py-1 text-[10px] font-medium text-emerald-300"><span class="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>Success</span>`
                : `<span class="inline-flex items-center gap-1.5 rounded-full border border-rose-400/20 bg-rose-400/[0.08] px-2.5 py-1 text-[10px] font-medium text-rose-300"><span class="h-1.5 w-1.5 rounded-full bg-rose-400"></span>Error</span>`;

            const errorNote = !ok && log.error_message
                ? `<div class="mt-1 max-w-md truncate text-[11px] text-rose-300/80" title="${escapeHtml(log.error_message)}">${escapeHtml(log.error_message)}</div>`
                : '';

            const displayName = log.username || 'User';
            const initial = String(displayName).trim().charAt(0).toUpperCase() || 'U';
            const dateStr = formatDate(log.created_at);

            return `
        <tr data-log-index="${idx}" class="cursor-pointer transition-colors hover:bg-white/[0.025]">
          <td class="px-4 py-3.5 align-middle">
            <div class="flex items-center gap-2.5">
              <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#a4a3f2]/10 text-[11px] font-semibold text-[#c7c9f7] ring-1 ring-white/[0.06]">
                ${escapeHtml(initial)}
              </div>
              <div class="min-w-0">
                <div class="truncate text-xs font-medium text-[var(--text)]">${escapeHtml(displayName)}</div>
                <div class="font-mono text-[10px] text-[var(--faint)]">${escapeHtml(log.telegram_id)}</div>
              </div>
            </div>
          </td>
          <td class="px-4 py-3.5">
            <span class="inline-flex max-w-full items-center truncate rounded-md border border-[#a4a3f2]/15 bg-[#a4a3f2]/[0.07] px-2 py-1 font-mono text-[11px] text-[#c1c4f5]">
              ${escapeHtml(log.webhook_name)}
            </span>
          </td>
          <td class="px-4 py-3.5">
            <div class="max-w-md truncate rounded-lg border border-[var(--line)] bg-[#0f1016]/80 px-2.5 py-1.5 font-mono text-[11px] ${ok ? 'text-[var(--soft)]' : 'text-rose-200'}">
              ${escapeHtml(log.payload_preview)}
            </div>
            ${errorNote}
          </td>
          <td class="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] text-[var(--faint)]">${escapeHtml(dateStr)}</td>
          <td class="whitespace-nowrap px-4 py-3.5 text-right">${badge}</td>
        </tr>
      `;
        })
        .join('');

    tbody.querySelectorAll('tr[data-log-index]').forEach((row) => {
        row.addEventListener('click', () => {
            const log = filtered[Number(row.dataset.logIndex)];
            if (log) openDetailModal(log);
        });
    });
}

function openDetailModal(log) {
    const dialog = document.getElementById('log-detail-dialog');
    const content = document.getElementById('log-detail-content');

    const detailItem = (label, value, mono = false) => `
        <div class="rounded-xl border border-[var(--line)] bg-white/[0.02] px-3 py-2.5">
            <div class="mb-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--faint)]">${label}</div>
            <div class="truncate text-[11px] text-[var(--soft)] ${mono ? 'font-mono' : ''}">${escapeHtml(value || '—')}</div>
        </div>
    `;

    content.innerHTML = `
        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            ${detailItem('User', `${log.username || 'User'} (${log.telegram_id ?? '—'})`, true)}
            ${detailItem('Type', log.msg_type)}
            ${detailItem('Webhook', log.webhook_name, true)}
            ${detailItem('Date', formatDate(log.created_at), true)}
        </div>
        <div>
            <div class="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--faint)]">Payload</div>
            <pre class="whitespace-pre-wrap break-all rounded-xl border border-[var(--line)] bg-[#0f1016]/80 p-3 font-mono text-[11px] text-[var(--soft)]">${escapeHtml(log.payload_preview)}</pre>
        </div>
        ${log.error_message ? `
            <div>
                <div class="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-rose-300">Error message</div>
                <pre class="whitespace-pre-wrap break-words rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 font-mono text-[11px] text-rose-200">${escapeHtml(log.error_message)}</pre>
            </div>
        ` : ''}
    `;
    dialog.showModal();
}

async function fetchLogs(spin = false) {
    const icon = document.getElementById('refresh-icon');
    if (spin && icon) icon.classList.add('animate-spin');

    try {
        allLogs = await api.getLogs(50);
        renderTable();
    } catch (err) {
        showToast(`Failed to load logs: ${err.message}`, 'error');
    } finally {
        if (icon) setTimeout(() => icon.classList.remove('animate-spin'), 300);
    }
}

function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => fetchLogs(false), 5000);
}

function stopPolling() {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    api.getConfig().then((cfg) => renderBotStatusPill(cfg.bot)).catch(() => { });

    const filterButtons = document.querySelectorAll('.filter-btn');
    filterButtons.forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.classList.contains('is-active')));
    });

    await fetchLogs();
    startPolling();

    document.getElementById('refresh-logs-btn').addEventListener('click', () => fetchLogs(true));

    document.getElementById('auto-refresh-toggle').addEventListener('change', (e) => {
        if (e.target.checked) startPolling();
        else stopPolling();
    });

    document.getElementById('clear-logs-btn').addEventListener('click', async () => {
        const ok = await confirmAction('Clear request history?', 'All logged webhook requests will be permanently removed.');
        if (!ok) return;

        try {
            await api.clearLogs();
            allLogs = [];
            renderTable();
            showToast('History cleared', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    const detailDialog = document.getElementById('log-detail-dialog');
    detailDialog?.addEventListener('click', (e) => {
        if (e.target === detailDialog) detailDialog.close();
    });

    filterButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            activeFilter = btn.dataset.filter;
            filterButtons.forEach((b) => {
                const isActive = b === btn;
                b.classList.toggle('is-active', isActive);
                b.setAttribute('aria-pressed', String(isActive));
            });
            renderTable();
        });
    });
});
