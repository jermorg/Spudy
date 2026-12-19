import { api } from '../api.js';
import { escapeHtml, showToast, confirmAction } from '../ui.js';

function closeDropdowns(except = null) {
    document.querySelectorAll('.table-webhook-dropdown').forEach((menu) => {
        if (menu === except) return;
        menu.classList.add('hidden');
        menu.previousElementSibling?.setAttribute('aria-expanded', 'false');
    });
}

export function renderUsers(users = {}, allWebhooks = {}, webhookNames = {}, onReload) {
    const tbody = document.getElementById('users-table-body');
    const select = document.getElementById('access-webhook-select');
    const webhookKeys = Object.keys(allWebhooks);

    if (select) {
        select.innerHTML = webhookKeys.length
            ? webhookKeys.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(webhookNames[k] || k)}</option>`).join('')
            : `<option value="">Create a webhook first</option>`;
    }

    if (!tbody) return;
    const normalizedUsers = { '0': [], ...users };

    const rows = ['0', ...Object.keys(normalizedUsers).filter((id) => id !== '0')].map((userId) => {
        const isGlobal = userId === '0';
        const assigned = normalizedUsers[userId] || [];
        const selectedNames = assigned.map((k) => webhookNames[k] || k);

        const checkboxes = webhookKeys.length
            ? webhookKeys
                .map((key) => {
                    const checked = assigned.includes(key) ? 'checked' : '';
                    const label = webhookNames[key] || key;
                    return `
              <label class="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-[11px] text-[var(--soft)] transition-colors hover:bg-white/[0.05]">
                <input type="checkbox" value="${escapeHtml(key)}" ${checked} class="h-3.5 w-3.5 shrink-0 cursor-pointer rounded">
                <span class="truncate">${escapeHtml(label)}</span>
              </label>
            `;
                })
                .join('')
            : `<div class="px-2.5 py-2 text-[11px] text-[var(--faint)]">No webhooks available</div>`;

        return `
      <tr data-user-id="${escapeHtml(userId)}" class="transition-colors max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-2 max-md:px-4 max-md:py-4 md:table-row ${isGlobal ? 'bg-[#8fc4f5]/[0.035] hover:bg-[#8fc4f5]/[0.06]' : 'hover:bg-white/[0.02]'}">
        <td class="whitespace-nowrap px-0 py-0 align-middle font-mono text-[11px] text-[var(--muted)] max-md:col-start-1 max-md:row-start-1 md:table-cell md:px-4 md:py-3.5">
          ${isGlobal
                ? `<span class="inline-flex items-center gap-1.5 rounded-full border border-[#8fc4f5]/20 bg-[#8fc4f5]/10 px-2.5 py-1 font-sans text-[10px] font-medium text-[#bfdcfa]">0 · Any user</span>`
                : escapeHtml(userId)}
        </td>
        <td class="relative px-0 py-0 max-md:col-span-2 max-md:row-start-2 md:table-cell md:px-4 md:py-3.5">
          <button type="button" aria-expanded="false" class="dropdown-trigger ${selectedNames.length ? '' : 'is-empty'} flex h-9 w-full items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-left text-[11px] transition-colors hover:border-[var(--line-strong)] cursor-pointer">
            <span class="truncate selected-text">${selectedNames.length ? escapeHtml(selectedNames.join(', ')) : 'Select webhooks...'}</span>
            <svg class="h-3.5 w-3.5 shrink-0 text-[var(--faint)]" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
            </svg>
          </button>
          <div class="table-webhook-dropdown absolute left-0 right-0 z-50 mt-1 hidden max-h-56 space-y-0.5 overflow-y-auto rounded-xl border border-[var(--line-strong)] bg-[var(--surface-2)] p-1.5 shadow-2xl md:left-4 md:right-4">
            ${checkboxes}
          </div>
        </td>
        <td class="whitespace-nowrap px-0 py-0 text-right max-md:col-start-2 max-md:row-start-1 md:table-cell md:px-4 md:py-3.5">
          ${isGlobal ? '' : `<button type="button" data-del-user="${escapeHtml(userId)}" class="rounded-lg px-2.5 py-1 text-[10px] font-medium text-[var(--muted)] transition hover:bg-rose-400/10 hover:text-rose-200 cursor-pointer">Delete</button>`}
        </td>
      </tr>
    `;
    });

    tbody.innerHTML = rows.join('');

    tbody.querySelectorAll('.dropdown-trigger').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const menu = btn.nextElementSibling;
            const willOpen = menu.classList.contains('hidden');
            closeDropdowns(menu);
            menu.classList.toggle('hidden', !willOpen);
            btn.setAttribute('aria-expanded', String(willOpen));
        });
    });

    tbody.querySelectorAll('.table-webhook-dropdown').forEach((menu) => {
        menu.addEventListener('click', (e) => e.stopPropagation());
    });

    tbody.querySelectorAll('.table-webhook-dropdown input[type="checkbox"]').forEach((checkbox) => {
        checkbox.addEventListener('change', async () => {
            const row = checkbox.closest('tr');
            const userId = row.dataset.userId;
            const webhookKey = checkbox.value;

            try {
                if (checkbox.checked) await api.addUserRule(userId, webhookKey);
                else await api.removeUserRule(userId, webhookKey);

                const activeLabels = [...row.querySelectorAll('.table-webhook-dropdown input:checked')].map((el) =>
                    el.nextElementSibling.textContent.trim()
                );
                const textSpan = row.querySelector('.selected-text');
                const triggerBtn = row.querySelector('.dropdown-trigger');
                textSpan.textContent = activeLabels.length ? activeLabels.join(', ') : 'Select webhooks...';
                triggerBtn.classList.toggle('is-empty', activeLabels.length === 0);
            } catch (err) {
                checkbox.checked = !checkbox.checked;
                showToast(err.message, 'error');
            }
        });
    });

    tbody.querySelectorAll('button[data-del-user]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const userId = btn.dataset.delUser;
            const ok = await confirmAction(`Remove user ${userId}?`, 'This user will fall back to the default (0) rule.');
            if (!ok) return;

            try {
                await api.deleteUser(userId);
                showToast(`User ${userId} removed`, 'success');
                await onReload();
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });
}

export function initUsersForm(onReload) {
    const form = document.getElementById('access-form');
    if (!form) return;

    document.addEventListener('click', () => closeDropdowns());

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const idInput = document.getElementById('access-tg-id');
        const select = document.getElementById('access-webhook-select');
        const userId = idInput.value.trim();
        const webhookKey = select.value;

        if (!userId) return;
        if (!webhookKey) {
            showToast('Create at least one webhook first', 'error');
            return;
        }

        try {
            await api.addUserRule(userId, webhookKey);
            idInput.value = '';
            showToast(`Rule added for ${userId}`, 'success');
            await onReload();
        } catch (err) {
            showToast(err.message, 'error');
        }
    });
}
