(function () {
    'use strict';

    if (window.AdminRefreshButton) return;

    const REFRESHING_MIN_MS = 1100;
    const UPDATED_MS = 1600;
    const LABELS = {
        refresh: 'بروزرسانی',
        refreshing: 'در حال بروزرسانی',
        updated: 'بروزرسانی شد'
    };
    const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
    const EASE_IN = 'cubic-bezier(0.55, 0, 1, 0.45)';

    const TEMPLATE = `
        <span class="refresh-btn-icon" aria-hidden="true">
            <svg class="refresh-btn-arrows" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path class="refresh-btn-arc" pathLength="1" d="M21 12a9 9 0 1 1-2.64-6.36L21 8"></path>
                <path class="refresh-btn-arrowhead" d="M21 3v5h-5"></path>
            </svg>
            <svg class="refresh-btn-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path class="refresh-btn-check-path" pathLength="1" d="M4.5 12.5l5 5L19.5 7"></path>
            </svg>
        </span>
        <span class="refresh-btn-label"><span class="refresh-btn-text">${LABELS.refresh}</span></span>
    `;

    function prefersReducedMotion() {
        return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function currentAngle(el) {
        try {
            const transform = getComputedStyle(el).transform;
            if (!transform || transform === 'none') return 0;
            const matrix = new DOMMatrixReadOnly(transform);
            let angle = Math.atan2(matrix.b, matrix.a) * 180 / Math.PI;
            if (angle < 0) angle += 360;
            return angle;
        } catch (_) {
            return 0;
        }
    }

    function mount(button, onRefresh) {
        if (!button || button.dataset.refreshMounted === '1') return;
        button.dataset.refreshMounted = '1';
        button.classList.add('refresh-btn');
        if (!button.getAttribute('type')) button.setAttribute('type', 'button');
        if (!button.getAttribute('aria-label')) button.setAttribute('aria-label', LABELS.refresh);
        button.innerHTML = TEMPLATE;

        const arrows = button.querySelector('.refresh-btn-arrows');
        const textEl = button.querySelector('.refresh-btn-text');
        let phase = 'idle';
        let animations = [];
        let timers = [];

        function stopAnimations() {
            animations.forEach(anim => {
                try { anim.cancel(); } catch (_) {}
            });
            animations = [];
        }

        function track(anim) {
            animations.push(anim);
            return anim;
        }

        function clearTimers() {
            timers.forEach(clearTimeout);
            timers = [];
        }

        function setText(text) {
            if (!textEl || textEl.textContent === text) return;
            const oldWidth = button.getBoundingClientRect().width;
            textEl.textContent = text;
            textEl.classList.remove('is-entering');
            void textEl.offsetWidth;
            textEl.classList.add('is-entering');
            if (!prefersReducedMotion()) {
                const newWidth = button.getBoundingClientRect().width;
                if (Math.abs(newWidth - oldWidth) > 1) {
                    button.animate(
                        [{ width: `${oldWidth}px` }, { width: `${newWidth}px` }],
                        { duration: 260, easing: EASE_OUT }
                    );
                }
            }
        }

        function startSpin() {
            if (!arrows || prefersReducedMotion()) return;
            stopAnimations();
            const wind = track(arrows.animate(
                [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-40deg)' }],
                { duration: 180, easing: EASE_OUT, fill: 'forwards' }
            ));
            wind.finished.then(() => {
                if (phase !== 'refreshing') return undefined;
                const spinUp = track(arrows.animate(
                    [{ transform: 'rotate(-40deg)' }, { transform: 'rotate(360deg)' }],
                    { duration: 500, easing: EASE_IN, fill: 'forwards' }
                ));
                return spinUp.finished.then(() => {
                    if (phase !== 'refreshing') return;
                    track(arrows.animate(
                        [{ transform: 'rotate(360deg)' }, { transform: 'rotate(720deg)' }],
                        { duration: 600, easing: 'linear', iterations: Infinity, fill: 'forwards' }
                    ));
                });
            }).catch(() => {});
        }

        function settleSpin() {
            if (!arrows || prefersReducedMotion()) return Promise.resolve();
            const angle = currentAngle(arrows);
            stopAnimations();
            const target = angle <= 180 ? 360 : 720;
            const settle = track(arrows.animate(
                [{ transform: `rotate(${angle}deg)` }, { transform: `rotate(${target}deg)` }],
                { duration: 650, easing: EASE_OUT, fill: 'forwards' }
            ));
            return settle.finished.catch(() => {});
        }

        function resetToIdle() {
            phase = 'idle';
            clearTimers();
            stopAnimations();
            if (arrows) arrows.style.transform = '';
            button.classList.remove('is-refreshing', 'is-settling', 'is-updated');
            button.removeAttribute('aria-busy');
            setText(LABELS.refresh);
        }

        async function handleClick() {
            if (button.disabled || phase !== 'idle' || typeof onRefresh !== 'function') return;
            phase = 'refreshing';
            clearTimers();
            button.classList.remove('is-updated');
            button.classList.add('is-refreshing');
            button.setAttribute('aria-busy', 'true');
            setText(LABELS.refreshing);
            const started = Date.now();
            startSpin();
            try {
                await onRefresh();
            } catch (_) {
                resetToIdle();
                return;
            }
            const wait = Math.max(0, REFRESHING_MIN_MS - (Date.now() - started));
            timers.push(setTimeout(async () => {
                if (phase !== 'refreshing') return;
                phase = 'settling';
                button.classList.remove('is-refreshing');
                button.classList.add('is-settling');
                await settleSpin();
                if (phase !== 'settling') return;
                stopAnimations();
                if (arrows) arrows.style.transform = '';
                phase = 'updated';
                button.classList.remove('is-settling');
                button.classList.add('is-updated');
                button.removeAttribute('aria-busy');
                setText(LABELS.updated);
                timers.push(setTimeout(() => {
                    if (phase !== 'updated') return;
                    resetToIdle();
                }, UPDATED_MS));
            }, wait));
        }

        button.addEventListener('click', handleClick);
    }

    window.AdminRefreshButton = { mount };
})();
