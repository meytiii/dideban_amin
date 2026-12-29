(function () {
    'use strict';

    if (window.AdminActionButton) return;

    function prefersReducedMotion() {
        return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function ensureSpinner(button) {
        let spinner = button.querySelector('.btn-spinner');
        if (!spinner) {
            spinner = document.createElement('span');
            spinner.className = 'btn-spinner d-none';
            spinner.setAttribute('aria-hidden', 'true');
            button.appendChild(spinner);
        }
        return spinner;
    }

    function setLoading(button, loading, options = {}) {
        if (!button) return;
        const spinner = ensureSpinner(button);
        if (loading) {
            button.dataset.actionBusy = '1';
            button.classList.add('is-loading');
            button.setAttribute('aria-busy', 'true');
            button.disabled = true;
            spinner.classList.remove('d-none');
            if (options.text) {
                const textEl = button.querySelector('.btn-text');
                if (textEl) {
                    if (!button.dataset.actionText) button.dataset.actionText = textEl.textContent;
                    textEl.textContent = options.text;
                }
            }
        } else {
            delete button.dataset.actionBusy;
            button.classList.remove('is-loading');
            button.removeAttribute('aria-busy');
            button.disabled = false;
            spinner.classList.add('d-none');
            if (button.dataset.actionText) {
                const textEl = button.querySelector('.btn-text');
                if (textEl) textEl.textContent = button.dataset.actionText;
                delete button.dataset.actionText;
            }
        }
    }

    async function playDelete(button) {
        if (!button) return;
        button.classList.add('delete-anim', 'is-gulping');
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        await sleep(prefersReducedMotion() ? 0 : 420);
        button.classList.remove('is-gulping');
        button.classList.add('is-deleting');
        await sleep(prefersReducedMotion() ? 0 : 280);
    }

    function finishDelete(button) {
        if (!button) return;
        button.classList.remove('is-deleting');
        button.classList.add('is-deleted');
        button.removeAttribute('aria-busy');
    }

    function resetDelete(button) {
        if (!button) return;
        button.classList.remove('delete-anim', 'is-gulping', 'is-deleting', 'is-deleted');
        button.disabled = false;
        button.removeAttribute('aria-busy');
    }

    window.AdminActionButton = { setLoading, playDelete, finishDelete, resetDelete };
})();
