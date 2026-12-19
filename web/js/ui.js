export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0';
        document.body.appendChild(container);
    }
    return container;
}

export function showToast(message, type = 'info') {
    const styles = {
        success: 'border-emerald-400/20 bg-[var(--surface)] text-emerald-100',
        error: 'border-rose-400/20 bg-[var(--surface)] text-rose-100',
        info: 'border-[#a4a3f2]/25 bg-[var(--surface)] text-[var(--soft)]'
    };

    const badges = {
        success: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
        error: 'border-rose-400/20 bg-rose-400/10 text-rose-300',
        info: 'border-[#a4a3f2]/25 bg-[#a4a3f2]/10 text-[#c7c9f7]'
    };

    const icons = {
        success: '✓',
        error: '✕',
        info: '•'
    };

    const toast = document.createElement('div');
    toast.className = `toast-enter pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-sm ${styles[type] || styles.info}`;
    toast.innerHTML = `
        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${badges[type] || badges.info}">
            ${icons[type] || icons.info}
        </span>
        <span class="min-w-0 flex-1 leading-snug">${escapeHtml(message)}</span>
    `;

    getToastContainer().appendChild(toast);

    setTimeout(() => {
        toast.classList.remove('toast-enter');
        toast.classList.add('toast-exit');
        toast.addEventListener('animationend', () => toast.remove(), { once: true });
    }, 3000);
}

export function confirmAction(title, description) {
    return new Promise((resolve) => {
        const dialog = document.createElement('dialog');
        dialog.className = 'm-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 text-[var(--soft)] shadow-2xl';
        dialog.innerHTML = `
            <h3 class="text-sm font-semibold text-white">${escapeHtml(title)}</h3>
            <p class="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">${escapeHtml(description)}</p>
            <div class="mt-5 flex justify-end gap-2">
                <button type="button" data-action="cancel" class="inline-flex h-9 items-center rounded-xl border border-[var(--line)] bg-[var(--surface-2)] px-3.5 text-xs font-medium text-[var(--soft)] transition hover:bg-white/[0.06] hover:text-white cursor-pointer">Cancel</button>
                <button type="button" data-action="confirm" class="inline-flex h-9 items-center rounded-xl border border-rose-400/25 bg-rose-400/15 px-3.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-400/25 hover:text-white cursor-pointer">Confirm</button>
            </div>
        `;

        const cleanup = (result) => {
            dialog.close();
            dialog.remove();
            resolve(result);
        };

        dialog.querySelector('[data-action="cancel"]').addEventListener('click', () => cleanup(false));
        dialog.querySelector('[data-action="confirm"]').addEventListener('click', () => cleanup(true));
        dialog.addEventListener('cancel', () => cleanup(false));
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) cleanup(false);
        });

        document.body.appendChild(dialog);
        dialog.showModal();
    });
}

export function renderBotStatusPill(botStatus) {
    const pill = document.getElementById('bot-status-pill');
    if (!pill) return;

    if (botStatus?.running) {
        const label = botStatus.username ? `@${botStatus.username}` : 'Bot Online';
        pill.innerHTML = `
            <span class="relative flex h-2 w-2 shrink-0">
                <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/50"></span>
                <span class="relative inline-flex h-2 w-2 rounded-full bg-emerald-400"></span>
            </span>
            <span class="min-w-0 truncate font-mono text-[#e1e7f8]">${escapeHtml(label)}</span>
        `;
    } else {
        pill.innerHTML = `
            <span class="h-2 w-2 shrink-0 rounded-full bg-amber-400"></span>
            <span class="min-w-0 truncate text-amber-200">Bot offline</span>
        `;
    }
}
