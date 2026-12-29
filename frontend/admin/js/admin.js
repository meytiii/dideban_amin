window.addEventListener('error', (e) => {
    console.error('[GLOBAL ERROR]', e.error || e.message, e.filename, e.lineno);
});

window.addEventListener('unhandledrejection', (e) => {
    console.error('[UNHANDLED PROMISE]', e.reason);
});

function fetchWithTimeout(url, options = {}, ms = 20000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    return fetch(url, { ...options, signal: ctrl.signal })
        .catch(err => {
            if (url !== '/health' && typeof window.__checkAdminHostConnection === 'function') {
                window.__checkAdminHostConnection();
            }
            throw err;
        })
        .finally(() => clearTimeout(timer));
}

(function initAdminPreloader() {
    let dismissed = false;

    function dismissAdminPreloader() {
        if (dismissed) return;
        dismissed = true;
        const preloader = document.getElementById('appPreloader') || document.getElementById('adminPreloader');
        const skeleton = document.getElementById('pageSkeleton') || document.getElementById('adminSkeleton');
        if (preloader) {
            preloader.classList.add('fade-out');
            setTimeout(() => {
                if (preloader.parentNode) preloader.parentNode.removeChild(preloader);
            }, 450);
        }
        if (skeleton) skeleton.remove();
    }

    const waitForCriticalImages = () => {
        const imgs = Array.from(document.querySelectorAll('.admin-crest-img, img[loading="eager"]'));
        const pending = imgs.filter(img => !img.complete || img.naturalWidth === 0);
        if (pending.length === 0) return Promise.resolve();
        return Promise.all(pending.map(img => new Promise(res => {
            const finish = () => {
                img.removeEventListener('load', finish);
                img.removeEventListener('error', finish);
                res();
            };
            img.addEventListener('load', finish, { once: true });
            img.addEventListener('error', finish, { once: true });
        })));
    };

    const waitForFonts = () => {
        if (!document.fonts || !document.fonts.ready) return Promise.resolve();
        return document.fonts.ready.catch(() => {});
    };

    const waitForLoad = () => {
        if (document.readyState === 'complete') return Promise.resolve();
        return new Promise(res => {
            window.addEventListener('load', res, { once: true });
        });
    };

    window.markAdminReady = function () {
        Promise.all([waitForLoad(), waitForFonts(), waitForCriticalImages()]).then(dismissAdminPreloader).catch(dismissAdminPreloader);
    };

    function onReadyCheck() {
        if (window.__adminStartupComplete) window.markAdminReady();
    }

    if (document.readyState === 'complete') {
        onReadyCheck();
    } else {
        window.addEventListener('load', onReadyCheck);
        document.addEventListener('DOMContentLoaded', onReadyCheck);
    }

    setTimeout(() => {
        dismissAdminPreloader();
    }, 7000);
})();

function initLazyImageSkeletons() {
    document.querySelectorAll('.img-skeleton-wrapper img').forEach(img => {
        const wrap = img.closest('.img-skeleton-wrapper');
        if (img.complete && img.naturalWidth > 0) {
            wrap?.classList.add('is-loaded');
            img.classList.add('is-loaded');
        } else {
            const onFinish = () => {
                wrap?.classList.add('is-loaded');
                img.classList.add('is-loaded');
            };
            img.addEventListener('load', onFinish, { once: true });
            img.addEventListener('error', onFinish, { once: true });
        }
    });
}

function getCsrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)herasat_csrf=([^;]+)/);
    if (match && match[1]) {
        const val = decodeURIComponent(match[1]);
        sessionStorage.setItem('herasat_csrf', val);
        return val;
    }
    return sessionStorage.getItem('herasat_csrf') || '';
}

let _activeErrorModal = false;
function showGlobalErrorModal(title, message, options = {}) {
    if (_activeErrorModal) return Promise.resolve();
    _activeErrorModal = true;
    const variant = options.variant || 'danger';
    const iconType = options.iconType || 'shield-alert';
    const confirmText = options.confirmText || 'متوجه شدم';
    if (typeof window.showConfirmDialog !== 'function') {
        if (typeof showToast === 'function') {
            showToast(message || title, 5000, 'error');
        }
        _activeErrorModal = false;
        return Promise.resolve();
    }
    return window.showConfirmDialog({
        title: title || 'خطا در ارتباط یا دسترسی',
        description: message || 'متأسفانه در پردازش درخواست شما خطایی رخ داده است.',
        singleButton: true,
        confirmText: confirmText,
        variant: variant,
        iconType: iconType
    }).finally(() => {
        _activeErrorModal = false;
        if (typeof options.onClose === 'function') {
            options.onClose();
        }
    });
}
window.showGlobalErrorModal = showGlobalErrorModal;

let isAuthFailureHandled = false;
window.isAuthFailureHandled = false;
window.isKickoutHandled = false;

const _authSyncChannel = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('herasat_admin_auth') : null;
function broadcastAuthEvent(type, data = {}) {
    if (_authSyncChannel) {
        _authSyncChannel.postMessage({ type, ...data, timestamp: Date.now() });
    }
    try {
        localStorage.setItem('herasat_auth_sync', JSON.stringify({ type, ...data, timestamp: Date.now() }));
    } catch (_) {}
}

function handleAuthFailure(code, message, details = {}) {
    if (typeof window.handleAuthFailure === 'function' && window.handleAuthFailure !== handleAuthFailure) {
        window.handleAuthFailure(code, message, details);
    }
}
window.handleAuthFailure = handleAuthFailure;

async function downloadAdminFile(url, fallbackFilename) {
    try {
        const res = await adminFetch(url);
        if (!res.ok) return;
        const disp = res.headers.get('content-disposition') || '';
        let filename = fallbackFilename || 'download';
        const match = disp.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
        if (match && match[1]) filename = decodeURIComponent(match[1]);
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (_) {}
}
window.downloadAdminFile = downloadAdminFile;

function adminFetch(url, options = {}) {
    const opts = { credentials: 'same-origin', ...options };
    opts.headers = { ...(opts.headers || {}) };
    const csrf = getCsrfToken();
    if (csrf && opts.method && opts.method.toUpperCase() !== 'GET') {
        opts.headers['X-CSRF-Token'] = csrf;
    }
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return fetchWithTimeout(url, opts, 20000).then(async res => {
        const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const rtt = Math.max(0, t1 - t0);
        const serverHdr = res.headers && (res.headers.get('x-server-time') || res.headers.get('date'));
        if (serverHdr && typeof window.__syncServerTime === 'function') {
            window.__syncServerTime(serverHdr, rtt);
        }
        const newCsrf = res.headers && res.headers.get('x-csrf-token');
        if (newCsrf) {
            sessionStorage.setItem('herasat_csrf', newCsrf);
        }

        let errData = null;
        if (!res.ok) {
            try {
                const clone = res.clone();
                errData = await clone.json();
            } catch (_) {}
        }

        if (res.status === 401) {
            if (!opts.skipGlobalError) {
                const code = errData && errData.error;
                if (code === 'session_missing' || code === 'session_expired' || code === 'session_invalid' || code === 'session_terminated' || code === 'concurrent_login') {
                    handleAuthFailure(code, errData && errData.message, { reason: errData && errData.reason });
                }
            }
            return res;
        }

        if (res.status === 403 && opts.method && opts.method.toUpperCase() !== 'GET') {
            const code = errData && errData.error;
            if (code === 'csrf_missing' || code === 'csrf_invalid') {
                if (!opts._retried) {
                    opts._retried = true;
                    try {
                        const meRes = await fetchWithTimeout('/api/admin/me', { credentials: 'same-origin' }, 10000);
                        if (meRes.ok) {
                            const meData = await meRes.json();
                            const refreshedCsrf = meData.csrf_token || getCsrfToken();
                            if (refreshedCsrf) {
                                sessionStorage.setItem('herasat_csrf', refreshedCsrf);
                                opts.headers['X-CSRF-Token'] = refreshedCsrf;
                                return adminFetch(url, opts);
                            }
                        } else if (meRes.status === 401) {
                            const meData = await meRes.json().catch(() => null);
                            if (!opts.skipGlobalError) {
                                const meCode = (meData && meData.error) || 'session_invalid';
                                handleAuthFailure(meCode, meData && meData.message, { reason: meData && meData.reason });
                            }
                            return meRes;
                        }
                    } catch (_) {}
                    if (!opts.skipGlobalError) {
                        handleAuthFailure('csrf_invalid', errData && errData.message);
                    }
                    return res;
                } else {
                    if (!opts.skipGlobalError) {
                        handleAuthFailure('csrf_invalid', errData && errData.message);
                    }
                    return res;
                }
            } else if (code === 'origin_invalid') {
                if (!opts.skipGlobalError) {
                    handleAuthFailure('origin_invalid', errData && errData.message);
                }
                return res;
            } else if (code === 'ip_not_allowed') {
                if (!opts.skipGlobalError) {
                    handleAuthFailure('ip_not_allowed', errData && errData.message);
                }
                return res;
            }
        }

        if (!res.ok && !opts.silentError && !opts.skipGlobalError) {
            if (res.status === 403) {
                if (errData && errData.error === '2fa_setup_required') {
                    showGlobalErrorModal('الزام فعال‌سازی احراز هویت دومرحله‌ای', errData.message || 'فعال‌سازی احراز هویت دومرحله‌ای جهت دسترسی به کارتابل و اطلاعات گزارش‌ها الزامی است.', {
                        variant: 'warning',
                        iconType: 'shield-alert',
                        confirmText: 'فعال‌سازی احراز هویت',
                        onClose: () => {
                            const modal2FA = document.getElementById('modal-2fa-management');
                            const btnStart = document.getElementById('btn-start-setup-2fa');
                            if (modal2FA) modal2FA.style.display = 'flex';
                            if (typeof reset2FAModalViews === 'function') reset2FAModalViews();
                            if (typeof refresh2FAStatus === 'function') refresh2FAStatus();
                            if (btnStart) btnStart.click();
                        }
                    });
                } else if (errData && errData.error === 'password_change_required') {
                    const modalForcePwd = document.getElementById('modal-force-change-password');
                    if (modalForcePwd) modalForcePwd.style.display = 'flex';
                } else if (errData && errData.error === 'ip_not_allowed') {
                    handleAuthFailure('ip_not_allowed', errData.message);
                } else {
                    let errorMsg = errData && (errData.message || errData.error);
                    if (!errorMsg) {
                        try {
                            const clone = res.clone();
                            const txt = await clone.text();
                            if (txt && !txt.startsWith('<')) errorMsg = txt;
                        } catch (_) {}
                    }
                    showGlobalErrorModal('دسترسی غیرمجاز (خطای ۴۰۳)', errorMsg || 'شما مجوز لازم برای دسترسی به این بخش یا مشاهده این اطلاعات را ندارید.', {
                        variant: 'danger',
                        iconType: 'shield-alert',
                        confirmText: 'متوجه شدم'
                    });
                }
            } else if (res.status === 429) {
                const msg = (errData && (errData.message || errData.error)) || 'تعداد درخواست‌های ارسالی شما بیش از حد مجاز است. لطفاً چند لحظه تأمل نموده و مجدداً تلاش فرمایید.';
                showGlobalErrorModal('محدودیت تعداد درخواست (خطای ۴۲۹)', msg, { variant: 'warning', iconType: 'shield-alert' });
            } else if (res.status >= 500) {
                const msg = (errData && (errData.message || errData.error)) || `خطای داخلی سرور رخ داده است (کد ${res.status}). لطفاً در صورت تکرار، وضعیت سرور را بررسی فرمایید.`;
                showGlobalErrorModal(`خطای سرور (${res.status})`, msg, { variant: 'danger', iconType: 'shield-alert' });
            }
        }
        return res;
    }).catch(err => {
        if (!opts.silentError && !opts.skipGlobalError && err && err.name !== 'AbortError') {
            showGlobalErrorModal('خطای برقراری ارتباط با سرور', 'امکان برقراری ارتباط با سرور سامانه وجود ندارد. لطفاً اتصال شبکه یا وضعیت سرور را بررسی فرمایید.', {
                variant: 'danger',
                iconType: 'shield-alert'
            });
        }
        throw err;
    });
}

let serverBaseMs = 0;
let perfBase = 0;
let serverTimeOffsetMs = 0;
let hasServerTimeSync = false;
let serverTimeZone = 'Asia/Tehran';

window.__syncServerTime = function (serverTimeInput, rttMs = 0, tz) {
    if (!serverTimeInput) return;
    try {
        let serverMs = 0;
        if (typeof serverTimeInput === 'number') {
            serverMs = serverTimeInput;
        } else if (typeof serverTimeInput === 'string') {
            const parsed = new Date(serverTimeInput).getTime();
            if (!isNaN(parsed) && parsed > 0) {
                serverMs = parsed;
            }
        }
        if (serverMs > 0) {
            const halfRtt = (typeof rttMs === 'number' && !isNaN(rttMs) && rttMs >= 0) ? Math.min(Math.round(rttMs / 2), 5000) : 0;
            const adjustedServerMs = serverMs + halfRtt;
            const nowPerf = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;

            serverBaseMs = adjustedServerMs;
            perfBase = nowPerf;
            serverTimeOffsetMs = adjustedServerMs - Date.now();
            hasServerTimeSync = true;
            if (tz && typeof tz === 'string') {
                serverTimeZone = tz;
            }
            if (typeof window.__onServerTimeUpdated === 'function') {
                window.__onServerTimeUpdated();
            }
        }
    } catch (_) { }
};

function getServerNow() {
    if (hasServerTimeSync && serverBaseMs > 0 && typeof performance !== 'undefined' && performance.now) {
        return new Date(serverBaseMs + (performance.now() - perfBase));
    }
    return new Date(Date.now() + serverTimeOffsetMs);
}
window.getServerNow = getServerNow;

async function fetchServerTime() {
    try {
        const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const res = await fetch('/api/server-time', {
            method: 'GET',
            cache: 'no-store',
            credentials: 'same-origin'
        });
        const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (res.ok) {
            const data = await res.json();
            if (data && (data.server_time_unix_ms || data.server_time)) {
                window.__syncServerTime(data.server_time_unix_ms || data.server_time, Math.max(0, t1 - t0), data.timezone);
            }
        }
    } catch (_) { }
}
window.fetchServerTime = fetchServerTime;
fetchServerTime();
setInterval(fetchServerTime, 60000);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        fetchServerTime();
    }
});

const getScrollBehavior = () => (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

function promoteTemporarily(el, props = 'transform, opacity', durationMs = 300) {
    if (!el || !el.style) return;
    el.style.willChange = props;
    setTimeout(() => {
        if (el && el.style) {
            el.style.willChange = 'auto';
        }
    }, durationMs);
}

const runWhenIdle = (typeof window !== 'undefined' && window.requestIdleCallback)
    ? (cb) => window.requestIdleCallback(cb, { timeout: 1500 })
    : (cb) => setTimeout(cb, 100);

function initAppTooltips() {
    let tooltipEl = null;
    let activeTarget = null;
    let showTimer = null;
    let hideTimer = null;

    function getOrCreateTooltip() {
        if (!tooltipEl) {
            tooltipEl = document.createElement('div');
            tooltipEl.className = 'app-tooltip';
            tooltipEl.setAttribute('role', 'tooltip');
            tooltipEl.innerHTML = '<span class="app-tooltip-text"></span><div class="app-tooltip-arrow"></div>';
            document.body.appendChild(tooltipEl);
        }
        return tooltipEl;
    }

    function convertTitles(root) {
        if (!root || !root.querySelectorAll) return;
        root.querySelectorAll('[title]').forEach(el => {
            const t = el.getAttribute('title');
            if (t && t.trim()) {
                el.setAttribute('data-tooltip', t.trim());
                el.removeAttribute('title');
            }
        });
    }
    window.convertTitles = convertTitles;

    function isMobileOrTouch() {
        if (window.innerWidth <= 768) return true;
        try {
            if (window.matchMedia && (window.matchMedia('(hover: none)').matches || window.matchMedia('(pointer: coarse)').matches)) {
                return true;
            }
        } catch (e) { }
        return false;
    }

    function positionTooltip(el) {
        if (isMobileOrTouch()) return;
        const text = el.getAttribute('data-tooltip');
        if (!text || !text.trim()) return;

        const tip = getOrCreateTooltip();
        tip.querySelector('.app-tooltip-text').textContent = text;

        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        tip.style.left = '-9999px';
        tip.style.top = '-9999px';
        tip.style.visibility = 'hidden';
        tip.style.display = 'block';

        const tipWidth = tip.offsetWidth;
        const tipHeight = tip.offsetHeight;

        const side = rect.top < (tipHeight + 14) ? 'bottom' : 'top';
        tip.setAttribute('data-side', side);

        let left = rect.left + (rect.width / 2) - (tipWidth / 2);
        left = Math.max(12, Math.min(window.innerWidth - tipWidth - 12, left));

        let top = side === 'top' ? (rect.top - tipHeight - 6) : (rect.bottom + 6);

        const arrow = tip.querySelector('.app-tooltip-arrow');
        if (arrow) {
            const arrowLeft = rect.left + (rect.width / 2) - left - 3;
            arrow.style.left = `${Math.max(8, Math.min(tipWidth - 14, arrowLeft))}px`;
        }

        tip.style.left = `${Math.round(left)}px`;
        tip.style.top = `${Math.round(top)}px`;
        tip.style.visibility = 'visible';

        requestAnimationFrame(() => {
            if (activeTarget === el && !isMobileOrTouch()) {
                tip.classList.add('show');
            }
        });
    }

    function show(el) {
        if (isMobileOrTouch()) return;
        if (activeTarget === el) return;
        activeTarget = el;
        clearTimeout(showTimer);
        clearTimeout(hideTimer);

        showTimer = setTimeout(() => {
            if (isMobileOrTouch()) {
                hide(el);
                return;
            }
            if (activeTarget === el) {
                positionTooltip(el);
            }
        }, 80);
    }

    function hide(el) {
        if (activeTarget !== el && el !== null) return;
        clearTimeout(showTimer);
        activeTarget = null;
        if (tooltipEl) {
            tooltipEl.classList.remove('show');
            hideTimer = setTimeout(() => {
                if (!activeTarget && tooltipEl) {
                    tooltipEl.style.display = 'none';
                    tooltipEl.style.visibility = 'hidden';
                }
            }, 160);
        }
    }

    const start = () => {
        convertTitles(document.body);
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }

    document.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch' || e.pointerType === 'pen') return;
        if (isMobileOrTouch()) return;
        const target = e.target.closest('[data-tooltip], [title]');
        if (target) {
            if (target.hasAttribute('title')) {
                const t = target.getAttribute('title');
                target.setAttribute('data-tooltip', t);
                target.removeAttribute('title');
            }
            show(target);
        }
    }, { passive: true });

    document.addEventListener('pointerout', (e) => {
        const target = e.target.closest('[data-tooltip]');
        if (target) {
            if (e.relatedTarget && target.contains(e.relatedTarget)) {
                return;
            }
            hide(target);
        }
    }, { passive: true });

    document.addEventListener('focusin', (e) => {
        if (isMobileOrTouch()) return;
        const target = e.target.closest('[data-tooltip], [title]');
        if (target) {
            if (target.hasAttribute('title')) {
                const t = target.getAttribute('title');
                target.setAttribute('data-tooltip', t);
                target.removeAttribute('title');
            }
            show(target);
        }
    }, { passive: true });

    document.addEventListener('focusout', (e) => {
        const target = e.target.closest('[data-tooltip]');
        if (target) hide(target);
    }, { passive: true });

    document.addEventListener('input', (e) => {
        if (activeTarget && (activeTarget === e.target || activeTarget.contains(e.target))) {
            hide(activeTarget);
        }
    }, { passive: true });

    document.addEventListener('touchstart', () => {
        if (activeTarget) hide(activeTarget);
        if (tooltipEl) {
            tooltipEl.classList.remove('show');
            tooltipEl.style.display = 'none';
            tooltipEl.style.visibility = 'hidden';
        }
    }, { passive: true });

    window.addEventListener('resize', () => {
        if (isMobileOrTouch()) {
            if (activeTarget) hide(activeTarget);
            if (tooltipEl) {
                tooltipEl.classList.remove('show');
                tooltipEl.style.display = 'none';
                tooltipEl.style.visibility = 'hidden';
            }
        }
    }, { passive: true });

    window.addEventListener('scroll', () => {
        if (activeTarget) hide(activeTarget);
    }, { passive: true });
}

try { runWhenIdle(initAppTooltips); } catch (e) { console.error('Tooltips init failed:', e); }

document.addEventListener('DOMContentLoaded', () => {
    initLazyImageSkeletons();

    const toPersianNum = (n) => String(n).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);

    function initServerSlidingClock() {
        const clockContainer = document.getElementById('serverSlidingClock');
        if (!clockContainer) return;

        const serverDateDayEl = document.getElementById('serverDateDay');
        const serverDateFullEl = document.getElementById('serverDateFull');

        const digitH1 = clockContainer.querySelector('[data-unit="h1"]');
        const digitH2 = clockContainer.querySelector('[data-unit="h2"]');
        const digitM1 = clockContainer.querySelector('[data-unit="m1"]');
        const digitM2 = clockContainer.querySelector('[data-unit="m2"]');
        const digitS1 = clockContainer.querySelector('[data-unit="s1"]');
        const digitS2 = clockContainer.querySelector('[data-unit="s2"]');

        const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
        const toFa = (n) => FA_DIGITS[n] || '۰';

        function updateDigit(container, newChar) {
            if (!container) return;
            const currentEl = container.querySelector('.digit-item:not(.slide-out)');
            if (!currentEl) {
                container.innerHTML = `<span class="digit-item">${newChar}</span>`;
                return;
            }
            if (currentEl.textContent === newChar) return;

            const oldSlides = container.querySelectorAll('.slide-out');
            oldSlides.forEach(el => el.remove());

            const nextEl = document.createElement('span');
            nextEl.className = 'digit-item slide-in-prep';
            nextEl.textContent = newChar;
            container.appendChild(nextEl);

            void nextEl.offsetWidth;

            nextEl.classList.remove('slide-in-prep');
            nextEl.classList.add('slide-in-active');
            currentEl.classList.add('slide-out');

            setTimeout(() => {
                if (currentEl.parentNode) currentEl.remove();
                nextEl.classList.remove('slide-in-active');
            }, 400);
        }

        let lastDayKey = '';

        const tehranTimeFormatter = new Intl.DateTimeFormat('en-US', {
            timeZone: 'Asia/Tehran',
            hour12: false,
            hourCycle: 'h23',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });

        const persianDateFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
            timeZone: 'Asia/Tehran',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            weekday: 'long'
        });

        function updateDate(now) {
            try {
                const parts = persianDateFormatter.formatToParts(now);
                let weekday = '';
                let day = '';
                let month = '';
                let year = '';
                parts.forEach(p => {
                    if (p.type === 'weekday') weekday = p.value;
                    if (p.type === 'day') day = p.value;
                    if (p.type === 'month') month = p.value;
                    if (p.type === 'year') year = p.value;
                });
                const dayKey = `${year}-${month}-${day}`;
                if (dayKey === lastDayKey) return;
                lastDayKey = dayKey;

                if (serverDateDayEl) serverDateDayEl.textContent = weekday ? `${weekday}،` : '';
                if (serverDateFullEl) serverDateFullEl.textContent = `${day} ${month} ${year}`;
            } catch (_) {
                if (serverDateFullEl) serverDateFullEl.textContent = now.toLocaleDateString('fa-IR');
            }
        }

        function tick() {
            const now = getServerNow();
            updateDate(now);

            let h = '00', m = '00', s = '00';
            try {
                const parts = tehranTimeFormatter.formatToParts(now);
                for (let i = 0; i < parts.length; i++) {
                    const p = parts[i];
                    if (p.type === 'hour') h = p.value;
                    else if (p.type === 'minute') m = p.value;
                    else if (p.type === 'second') s = p.value;
                }
            } catch (_) {
                h = String(now.getHours()).padStart(2, '0');
                m = String(now.getMinutes()).padStart(2, '0');
                s = String(now.getSeconds()).padStart(2, '0');
            }

            if (h.length === 1) h = '0' + h;
            if (m.length === 1) m = '0' + m;
            if (s.length === 1) s = '0' + s;

            updateDigit(digitH1, toFa(parseInt(h[0], 10)));
            updateDigit(digitH2, toFa(parseInt(h[1], 10)));
            updateDigit(digitM1, toFa(parseInt(m[0], 10)));
            updateDigit(digitM2, toFa(parseInt(m[1], 10)));
            updateDigit(digitS1, toFa(parseInt(s[0], 10)));
            updateDigit(digitS2, toFa(parseInt(s[1], 10)));
        }

        window.__onServerTimeUpdated = function () {
            tick();
        };

        tick();
        fetchServerTime().then(() => tick());
        setInterval(tick, 1000);
    }

    try {
        initServerSlidingClock();
    } catch (_) { }

    const toastContainer = document.getElementById('toast-container');
    const TOAST_ICONS = {
        success: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/></svg>',
        error: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg>',
        destructive: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg>',
        warning: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg>',
        info: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
        default: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>'
    };

    const TOAST_TITLES = {
        success: 'عملیات موفق',
        error: 'خطا در سامانه',
        destructive: 'خطا در سامانه',
        warning: 'هشدار',
        info: 'اطلاعیه سامانه',
        default: 'پیام سیستم'
    };

    function showToast(param1, param2 = 2800, param3 = '') {
        if (!toastContainer) return;
        let title = '';
        let description = '';
        let type = 'info';
        let duration = 2800;
        let action = null;

        if (typeof param1 === 'object' && param1 !== null) {
            title = param1.title || '';
            description = param1.description || param1.message || '';
            type = param1.type || param1.variant || 'info';
            duration = typeof param1.duration === 'number' ? param1.duration : 2800;
            action = param1.action || null;
        } else {
            description = String(param1 || '');
            if (typeof param2 === 'string') {
                type = param2 || 'info';
                duration = typeof param3 === 'number' ? param3 : 2800;
            } else if (typeof param2 === 'number') {
                duration = param2;
                type = typeof param3 === 'string' && param3 ? param3 : 'info';
            }
        }

        if (type === 'error') type = 'destructive';
        if (!type) type = 'info';
        if (!title) {
            title = TOAST_TITLES[type] || TOAST_TITLES.default;
        }

        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.setAttribute('role', 'alert');
        toast.setAttribute('aria-live', 'assertive');

        const iconSvg = TOAST_ICONS[type] || TOAST_ICONS.info;

        toast.innerHTML = `
            <span class="toast-icon" aria-hidden="true">${iconSvg}</span>
            <div class="toast-content">
                <h5 class="toast-title"></h5>
                <div class="toast-description"></div>
            </div>
            <button type="button" class="toast-close" aria-label="بستن">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
        `;
        toast.querySelector('.toast-title').textContent = title;
        toast.querySelector('.toast-description').textContent = description;
        if (action && action.label && typeof action.onClick === 'function') {
            const actionBtn = document.createElement('button');
            actionBtn.type = 'button';
            actionBtn.className = 'toast-action-btn';
            actionBtn.textContent = action.label;
            actionBtn.addEventListener('click', () => {
                action.onClick();
                dismissToast(toast);
            });
            toast.querySelector('.toast-content').appendChild(actionBtn);
        }
        toast.querySelector('.toast-close').addEventListener('click', () => dismissToast(toast));
        toastContainer.appendChild(toast);
        if (duration > 0) {
            setTimeout(() => dismissToast(toast), duration);
        }
        return toast;
    }

    function dismissToast(toast) {
        if (!toast || !toast.parentNode) return;
        toast.classList.add('toast-exit');
        setTimeout(() => {
            if (toast && toast.parentNode) toast.parentNode.removeChild(toast);
        }, 260);
    }

    window.showToast = showToast;
    window.showIconAlert = showToast;

    document.addEventListener('invalid', function (e) {
        e.preventDefault();
    }, true);

    function getElementPersianLabel(element, formEl) {
        if (!element) return 'فیلد';
        if (element.id) {
            const label = (formEl || document).querySelector(`label[for="${element.id}"]`);
            if (label) {
                const text = label.textContent.replace('*', '').replace('(اختیاری)', '').replace(':', '').trim();
                if (text) return text;
            }
        }
        const parentLabel = element.closest('label');
        if (parentLabel) {
            const text = parentLabel.textContent.replace('*', '').replace('(اختیاری)', '').replace(':', '').trim();
            if (text) return text;
        }
        const ariaLabel = element.getAttribute('aria-label');
        if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();
        const placeholder = element.getAttribute('placeholder');
        if (placeholder && placeholder.trim()) {
            return placeholder.replace('مثال:', '').replace('...', '').trim();
        }
        return 'مورد نظر';
    }

    function highlightAndFocusInvalidField(field, message, formEl) {
        if (!field) return;
        const target = field.closest('.password-wrapper') || field.closest('.form-group') || field;
        target.classList.add('input-error', 'input-error-shake');
        setTimeout(() => target.classList.remove('input-error-shake'), 450);
        field.focus();
        if (typeof field.scrollIntoView === 'function') {
            field.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        const clearHandler = function () {
            target.classList.remove('input-error');
            field.removeEventListener('input', clearHandler);
            field.removeEventListener('change', clearHandler);
        };
        field.addEventListener('input', clearHandler);
        field.addEventListener('change', clearHandler);
        showToast({
            title: 'تکمیل فیلدهای الزامی',
            description: message,
            type: 'destructive'
        });
    }

    document.addEventListener('submit', function (e) {
        const formEl = e.target;
        if (!formEl || typeof formEl.querySelectorAll !== 'function') return;

        const inputs = Array.from(formEl.querySelectorAll('input, select, textarea'));
        for (const input of inputs) {
            if (input.disabled || input.type === 'hidden' || input.type === 'button' || input.type === 'submit') continue;

            let isInvalid = false;
            let errorMsg = '';

            if (input.hasAttribute('required')) {
                if (input.type === 'checkbox' || input.type === 'radio') {
                    if (!input.checked) {
                        const name = input.name;
                        const groupChecked = name ? formEl.querySelector(`input[name="${name}"]:checked`) : null;
                        if (!groupChecked) {
                            isInvalid = true;
                            errorMsg = `لطفاً گزینه الزامی «${getElementPersianLabel(input, formEl)}» را انتخاب فرمایید.`;
                        }
                    }
                } else if (!input.value || !input.value.trim()) {
                    isInvalid = true;
                    errorMsg = `لطفاً فیلد «${getElementPersianLabel(input, formEl)}» را تکمیل فرمایید.`;
                }
            }

            if (!isInvalid && input.value && input.minLength > 0 && input.value.trim().length < input.minLength) {
                isInvalid = true;
                const minVal = typeof toPersianNum === 'function' ? toPersianNum(input.minLength) : input.minLength;
                errorMsg = `حداقل ${minVal} کاراکتر برای فیلد «${getElementPersianLabel(input, formEl)}» الزامی است.`;
            }

            if (!isInvalid && input.value && input.pattern) {
                try {
                    const regex = new RegExp(`^(?:${input.pattern})$`);
                    if (!regex.test(input.value.trim())) {
                        isInvalid = true;
                        errorMsg = `فرمت وارد شده برای فیلد «${getElementPersianLabel(input, formEl)}» معتبر نمی‌باشد.`;
                    }
                } catch (_) { }
            }

            if (isInvalid) {
                e.preventDefault();
                e.stopImmediatePropagation();
                highlightAndFocusInvalidField(input, errorMsg, formEl);
                return;
            }
        }
    }, true);

    document.querySelectorAll('input, select, textarea').forEach(element => {
        const clearHandler = function () {
            const target = element.closest('.password-wrapper') || element.closest('.form-group') || element;
            target.classList.remove('input-error');
        };
        element.addEventListener('input', clearHandler);
        element.addEventListener('change', clearHandler);
    });

    const showConfirmDialog = window.showConfirmDialog || function () { return Promise.resolve(true); };

    const loginForm = document.getElementById('loginForm');
    const loginSection = document.getElementById('login-section');
    const dashboardSection = document.getElementById('dashboard-section');
    const loginMessage = document.getElementById('loginMessage');
    const reportsBody = document.getElementById('reportsBody');

    const reportsInboxSection = document.getElementById('reports-inbox-section');
    const listSection = document.getElementById('reports-list-section');
    const detailSection = document.getElementById('report-detail-section');
    const filterContainer = document.getElementById('reportsFilterContainer') || document.querySelector('.filter-container');
    const bulkActionsToolbar = document.getElementById('bulkActionsToolbar');
    const advancedSection = document.getElementById('advanced-section');
    const analyticsSection = document.getElementById('analytics-section');
    const tabBtnReports = document.getElementById('tab-btn-reports');
    const tabBtnAnalytics = document.getElementById('tab-btn-analytics');
    const tabBtnAdvanced = document.getElementById('tab-btn-advanced');
    const backBtn = document.getElementById('backToListBtn');

    let currentAdmin = null;

    if (loginSection) loginSection.style.display = 'flex';
    if (dashboardSection) dashboardSection.style.display = 'none';
    if (reportsInboxSection) reportsInboxSection.style.display = 'block';
    if (detailSection) detailSection.style.display = 'none';
    if (listSection) listSection.style.display = 'block';
    if (filterContainer) filterContainer.style.display = '';
    if (advancedSection) advancedSection.style.display = 'none';
    if (analyticsSection) analyticsSection.style.display = 'none';

    const SESSION_DURATION = 15 * 60;
    let remainingSeconds = SESSION_DURATION;

    let _sseConnection = null;
    let _refreshDebounceTimer = null;
    let timerInterval = null;
    let reportPollingInterval = null;
    let notifPollingInterval = null;

    let offlineBanner = null;
    let offlineRestoreTimer = null;
    let hostRecoveryTimer = null;
    let isCheckingHost = false;
    let isHostReachable = true;

    function showOfflineBanner() {
        isHostReachable = false;
        if (offlineRestoreTimer) {
            clearTimeout(offlineRestoreTimer);
            offlineRestoreTimer = null;
        }
        if (offlineBanner) {
            if (!offlineBanner.classList.contains('online-restored')) return;
            offlineBanner.className = 'offline-banner';
        } else {
            offlineBanner = document.createElement('div');
            offlineBanner.className = 'offline-banner';
            document.body.prepend(offlineBanner);
        }
        offlineBanner.innerHTML = `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 2 20 20"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 13a10 10 0 0 1 5.24-2.78"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>
            <span>ارتباط با سرور قطع شده است. لطفاً اتصال اینترنت خود را بررسی کنید.</span>
        `;
        forceLogoutOnConnectionDrop();
        startRecoveryPolling();
    }

    function hideOfflineBanner() {
        if (!offlineBanner) return;
        isHostReachable = true;
        stopRecoveryPolling();
        offlineBanner.className = 'offline-banner online-restored';
        offlineBanner.innerHTML = `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.86a10 10 0 0 1 14 0"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/></svg>
            <span>ارتباط با سرور برقرار شد.</span>
        `;
        if (typeof loadAdminCaptcha === 'function') {
            loadAdminCaptcha();
        }
        if (offlineRestoreTimer) clearTimeout(offlineRestoreTimer);
        offlineRestoreTimer = setTimeout(() => {
            if (offlineBanner && offlineBanner.classList.contains('online-restored')) {
                offlineBanner.remove();
                offlineBanner = null;
            }
            offlineRestoreTimer = null;
        }, 3000);
    }

    async function pingHost(timeoutMs = 4000) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const res = await fetch('/health', {
                method: 'GET',
                cache: 'no-store',
                signal: ctrl.signal
            });
            return res.status >= 200 && res.status < 500;
        } catch {
            return false;
        } finally {
            clearTimeout(timer);
        }
    }

    async function checkHostConnection() {
        if (isCheckingHost) return isHostReachable;
        if (!navigator.onLine) {
            showOfflineBanner();
            return false;
        }
        isCheckingHost = true;
        try {
            const reachable = await pingHost(4000);
            if (reachable) {
                if (offlineBanner && !offlineBanner.classList.contains('online-restored')) {
                    hideOfflineBanner();
                }
            } else {
                showOfflineBanner();
            }
            return reachable;
        } finally {
            isCheckingHost = false;
        }
    }

    function startRecoveryPolling() {
        if (hostRecoveryTimer) return;
        hostRecoveryTimer = setInterval(() => {
            if (document.visibilityState === 'visible') {
                checkHostConnection();
            }
        }, 5000);
    }

    function stopRecoveryPolling() {
        if (hostRecoveryTimer) {
            clearInterval(hostRecoveryTimer);
            hostRecoveryTimer = null;
        }
    }

    function forceLogoutOnConnectionDrop() {
        const isDashboardActive = dashboardSection && dashboardSection.style.display !== 'none' && !dashboardSection.classList.contains('d-none');
        if (isDashboardActive || currentAdmin !== null) {
            try {
                const csrfTok = getCsrfToken();
                fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin', headers: csrfTok ? { 'X-CSRF-Token': csrfTok } : {} }).catch(() => {});
            } catch (_) {}
            sessionStorage.removeItem('herasat_csrf');
            sessionStorage.removeItem('2fa_prompt_shown');
            currentAdmin = null;
            allReports = [];
            if (reportsBody) reportsBody.innerHTML = '';
            if (_sseConnection) {
                _sseConnection.close();
                _sseConnection = null;
            }
            if (timerInterval) {
                clearInterval(timerInterval);
                timerInterval = null;
            }
            if (typeof stopBackgroundPolling === 'function') {
                stopBackgroundPolling();
            }
            if (reportPollingInterval) {
                clearInterval(reportPollingInterval);
                reportPollingInterval = null;
            }
            if (notifPollingInterval) {
                clearInterval(notifPollingInterval);
                notifPollingInterval = null;
            }
            document.querySelectorAll('.admin-modal-overlay').forEach(m => m.style.display = 'none');
            if (typeof cancelMFAStep === 'function') {
                cancelMFAStep();
            }
            if (dashboardSection) {
                dashboardSection.style.display = 'none';
                dashboardSection.classList.add('d-none');
            }
            if (loginSection) {
                loginSection.style.display = 'flex';
                loginSection.classList.remove('d-none');
            }
            if (loginMessage) {
                loginMessage.textContent = 'به دلیل قطع ارتباط با سرور و جهت حفظ امنیت، نشست کاری شما پایان یافت. لطفاً پس از اتصال مجدد، دوباره وارد شوید.';
                loginMessage.style.display = 'block';
            }
            if (typeof loadAdminCaptcha === 'function') {
                loadAdminCaptcha();
            }
        } else {
            if (typeof cancelMFAStep === 'function') {
                const mfaStep = document.getElementById('mfaStepContainer');
                if (mfaStep && mfaStep.style.display !== 'none') {
                    cancelMFAStep();
                }
            }
        }
    }

    window.forceLogoutOnConnectionDrop = forceLogoutOnConnectionDrop;
    window.__checkAdminHostConnection = checkHostConnection;

    window.addEventListener('offline', () => {
        showOfflineBanner();
    });

    window.addEventListener('online', () => {
        checkHostConnection();
    });

    setInterval(() => {
        if (document.visibilityState === 'visible' && !offlineBanner) {
            checkHostConnection();
        }
    }, 45000);

    if (!navigator.onLine) {
        showOfflineBanner();
    }

    const countdownEl = document.getElementById('sessionCountdown');
    const timerBoxEl = document.getElementById('sessionTimerBox') || document.querySelector('.session-timer-box');
    const btnRenewSession = document.getElementById('btnRenewSession');

    const sessionWarningModal = document.getElementById('sessionWarningModal');
    const warningCountdownText = document.getElementById('warningCountdownText');
    const btnExtendSessionWarning = document.getElementById('btnExtendSessionWarning');
    const btnLogoutSessionWarning = document.getElementById('btnLogoutSessionWarning');

    function updateTimerDisplay() {
        if (!countdownEl) return;
        const minutes = Math.floor(remainingSeconds / 60);
        const seconds = remainingSeconds % 60;
        countdownEl.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

        const statusDot = document.querySelector('.status-indicator-dot');
        const statusText = document.getElementById('sessionStatusText');

        if (remainingSeconds <= 120) {
            timerBoxEl?.classList.add('warning');
            if (statusDot) statusDot.className = 'status-indicator-dot danger';
            if (statusText) statusText.textContent = 'وضعیت: در شرف انقضا!';
        } else if (remainingSeconds <= 300) {
            timerBoxEl?.classList.remove('warning');
            if (statusDot) statusDot.className = 'status-indicator-dot warning';
            if (statusText) statusText.textContent = 'وضعیت: نیاز به تمدید';
        } else {
            timerBoxEl?.classList.remove('warning');
            if (statusDot) statusDot.className = 'status-indicator-dot';
            if (statusText) statusText.textContent = 'وضعیت: فعال و امن';
        }
    }

    function resetSessionTimer() {
        remainingSeconds = SESSION_DURATION;
        if (sessionWarningModal) sessionWarningModal.style.display = 'none';
        updateTimerDisplay();
    }

    async function renewSessionInteractive(e) {
        if (e) e.stopPropagation();
        const icon = btnRenewSession?.querySelector('svg');
        if (icon) icon.classList.add('spinning');

        try {
            await fetchReports();
            if (sessionWarningModal) sessionWarningModal.style.display = 'none';
            showToast('اعتبار نشست با موفقیت به ۱۵ دقیقه تمدید شد', 2500, 'success');
        } catch (err) {
            showToast('خطا در تمدید نشست. ارتباط با سرور برقرار نشد.', 3500, 'error');
        } finally {
            setTimeout(() => {
                if (icon) icon.classList.remove('spinning');
            }, 500);
        }
    }

    if (btnRenewSession) {
        btnRenewSession.addEventListener('click', renewSessionInteractive);
    }
    if (btnExtendSessionWarning) {
        btnExtendSessionWarning.addEventListener('click', renewSessionInteractive);
    }
    if (btnLogoutSessionWarning) {
        btnLogoutSessionWarning.addEventListener('click', async () => {
            try {
                await adminFetch('/api/admin/logout', { method: 'POST' });
            } catch (e) { }
            document.cookie = 'herasat_admin_session=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
            location.reload();
        });
    }

    if (timerBoxEl) {
        timerBoxEl.addEventListener('click', (e) => {
            if (e.target.closest('#btnRenewSession')) return;
            renewSessionInteractive(e);
        });
        timerBoxEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                renewSessionInteractive(e);
            }
        });
    }

    function handleTimerTick() {
        remainingSeconds--;
        updateTimerDisplay();

        if (remainingSeconds <= 60 && remainingSeconds > 0) {
            if (sessionWarningModal && sessionWarningModal.style.display !== 'flex') {
                sessionWarningModal.style.display = 'flex';
            }
            if (warningCountdownText) warningCountdownText.textContent = `${toPersianNum(remainingSeconds)} ثانیه`;
        } else if (remainingSeconds > 60) {
            if (sessionWarningModal) sessionWarningModal.style.display = 'none';
        }

        if (remainingSeconds <= 0) {
            clearInterval(timerInterval);
            timerInterval = null;
            if (sessionWarningModal) sessionWarningModal.style.display = 'none';
            handleAuthFailure('session_expired', 'نشست کاری شما به دلیل عدم فعالیت به پایان رسید. لطفاً مجدداً وارد شوید.', { reason: 'idle' });
        }
    }

    let lastUserActivityReset = Date.now();
    function onUserInteraction() {
        const now = Date.now();
        if (now - lastUserActivityReset > 25000) {
            lastUserActivityReset = now;
            if (dashboardSection && dashboardSection.style.display !== 'none' && !dashboardSection.classList.contains('d-none') && currentAdmin) {
                resetSessionTimer();
            }
        }
    }
    ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach(evt => {
        window.addEventListener(evt, onUserInteraction, { passive: true });
    });

    function resumeSessionTimer() {
        clearInterval(timerInterval);
        if (remainingSeconds > 0) {
            timerInterval = setInterval(handleTimerTick, 1000);
        }
    }

    function startSessionTimer() {
        clearInterval(timerInterval);
        resetSessionTimer();
        timerInterval = setInterval(handleTimerTick, 1000);
    }

    const adminCaptchaImg = document.getElementById('admin-captcha-img');
    const adminCaptchaId = document.getElementById('admin_captcha_id');
    const adminCaptchaAnswer = document.getElementById('admin_captcha_answer');
    const adminCaptchaRefresh = document.getElementById('admin-captcha-refresh');

    async function loadAdminCaptcha() {
        if (adminCaptchaImg) adminCaptchaImg.classList.add('skeleton-shimmer');
        try {
            const res = await adminFetch('/api/captcha');
            if (res.ok) {
                const data = await res.json();
                if (adminCaptchaImg) {
                    adminCaptchaImg.src = data.image_base64;
                    adminCaptchaImg.onload = () => adminCaptchaImg.classList.remove('skeleton-shimmer');
                }
                if (adminCaptchaId) adminCaptchaId.value = data.captcha_id;
                if (adminCaptchaAnswer) adminCaptchaAnswer.value = '';
            } else {
                if (adminCaptchaImg) adminCaptchaImg.classList.remove('skeleton-shimmer');
            }
        } catch (err) {
            console.error('Failed to load CAPTCHA');
            if (adminCaptchaImg) adminCaptchaImg.classList.remove('skeleton-shimmer');
        }
    }

    if (adminCaptchaRefresh) {
        adminCaptchaRefresh.addEventListener('click', loadAdminCaptcha);
    }

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-refresh, .btn-captcha-refresh');
        if (btn) {
            btn.classList.remove('is-spinning');
            void btn.offsetWidth;
            btn.classList.add('is-spinning');
            btn.addEventListener('animationend', () => {
                btn.classList.remove('is-spinning');
            }, { once: true });
        }
    });
    loadAdminCaptcha();

    const togglePasswordBtn = document.getElementById('togglePasswordBtn');
    const passwordInput = document.getElementById('password');
    const eyeShow = document.getElementById('eye-icon-show');
    const eyeHide = document.getElementById('eye-icon-hide');
    if (togglePasswordBtn && passwordInput) {
        togglePasswordBtn.addEventListener('click', () => {
            const isPassword = passwordInput.type === 'password';
            passwordInput.type = isPassword ? 'text' : 'password';
            if (eyeShow && eyeHide) {
                eyeShow.classList.toggle('d-none', isPassword);
                eyeHide.classList.toggle('d-none', !isPassword);
            }
        });
    }

    function initLoginSlider() {
        const sliderCol = document.getElementById('loginSliderCol');
        if (!sliderCol) return;
        const slides = sliderCol.querySelectorAll('.admin-slider-slide');
        const dots = sliderCol.querySelectorAll('.admin-slider-dot');
        if (!slides.length) return;

        let currentIndex = 0;
        let slideTimer = null;

        function goToSlide(index) {
            if (index < 0 || index >= slides.length) return;
            slides[currentIndex]?.classList.remove('active');
            dots[currentIndex]?.classList.remove('active');
            currentIndex = index;
            slides[currentIndex]?.classList.add('active');
            dots[currentIndex]?.classList.add('active');
        }

        function nextSlide() {
            const nextIdx = (currentIndex + 1) % slides.length;
            goToSlide(nextIdx);
        }

        function startTimer() {
            stopTimer();
            slideTimer = setInterval(() => {
                if (document.hidden) return;
                if (!loginSection || loginSection.style.display === 'none' || loginSection.classList.contains('d-none')) {
                    stopTimer();
                    return;
                }
                nextSlide();
            }, 4500);
        }

        function stopTimer() {
            if (slideTimer) {
                clearInterval(slideTimer);
                slideTimer = null;
            }
        }

        dots.forEach((dot, idx) => {
            dot.addEventListener('click', () => {
                goToSlide(idx);
                startTimer();
            });
        });

        sliderCol.addEventListener('mouseenter', stopTimer, { passive: true });
        sliderCol.addEventListener('mouseleave', () => {
            if (loginSection && loginSection.style.display !== 'none' && !loginSection.classList.contains('d-none')) {
                startTimer();
            }
        }, { passive: true });

        startTimer();
    }
    initLoginSlider();

    (async () => {
        try {
            const hasSession = await checkAdminProfile();
            if (hasSession) {
                if (loginSection) {
                    loginSection.classList.add('d-none');
                    loginSection.style.display = 'none';
                }
                if (dashboardSection) {
                    dashboardSection.classList.remove('d-none');
                    dashboardSection.style.display = 'block';
                }
                startSessionTimer();
                startBackgroundPolling();
                switchMainTab('reports');
                runWhenIdle(fetchNotifications);
            }
        } catch (e) {
            console.error(e);
        } finally {
            window.__adminStartupComplete = true;
            if (document.readyState === 'complete') {
                if (typeof window.markAdminReady === 'function') window.markAdminReady();
            } else {
                window.addEventListener('load', () => {
                    if (typeof window.markAdminReady === 'function') window.markAdminReady();
                });
            }
        }
    })();

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!navigator.onLine || !isHostReachable) {
            showOfflineBanner();
            if (loginMessage) {
                loginMessage.textContent = 'ارتباط با سرور قطع شده است. لطفاً اتصال اینترنت خود را بررسی کنید.';
                loginMessage.style.display = 'block';
            }
            return;
        }

        const loginBtn = document.getElementById('loginBtn');
        const btnText = loginBtn?.querySelector('.btn-text');
        const btnSpinner = loginBtn?.querySelector('.btn-spinner');

        if (loginBtn) loginBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال احراز هویت...';
        if (btnSpinner) btnSpinner.classList.remove('d-none');
        if (loginMessage) loginMessage.style.display = 'none';

        const payload = {
            username: loginForm.username.value,
            password: loginForm.password.value,
            captcha_id: adminCaptchaId.value,
            captcha_answer: adminCaptchaAnswer.value
        };

        try {
            const response = await adminFetch('/api/admin/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                skipGlobalError: true
            });

            if (response.ok) {
                const data = await response.clone().json().catch(() => null);
                if (data && data.status === 'mfa_required') {
                    showMFAStep(data.mfa_token);
                    return;
                }
                if (data && data.csrf_token) {
                    sessionStorage.setItem('herasat_csrf', data.csrf_token);
                }
                sessionStorage.removeItem('2fa_prompt_shown');

                const profileEstablished = await checkAdminProfile(true);
                if (profileEstablished) {
                    isAuthFailureHandled = false;
                    window.isKickoutHandled = false;
                    if (loginSection) {
                        loginSection.classList.add('d-none');
                        loginSection.style.display = 'none';
                    }
                    if (dashboardSection) {
                        dashboardSection.classList.remove('d-none');
                        dashboardSection.style.display = 'block';
                    }
                    startSessionTimer();
                    startBackgroundPolling();
                    switchMainTab('reports');
                    runWhenIdle(fetchNotifications);
                } else {
                    try {
                        const csrfTok = getCsrfToken();
                        fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin', headers: csrfTok ? { 'X-CSRF-Token': csrfTok } : {} }).catch(() => {});
                    } catch (_) {}
                    sessionStorage.removeItem('herasat_csrf');
                    currentAdmin = null;
                    if (typeof window.showConfirmDialog === 'function') {
                        window.showConfirmDialog({
                            title: 'برقراری نشست کاری ناموفق بود',
                            description: 'احراز هویت با موفقیت انجام شد اما برقراری نشست کاری با سرور امکان‌پذیر نشد. لطفاً ارتباط شبکه و تنظیمات کوکی مرورگر را بررسی نموده و مجدداً تلاش فرمایید.',
                            singleButton: true,
                            confirmText: 'تلاش مجدد',
                            variant: 'warning',
                            iconType: 'shield-alert'
                        });
                    } else if (loginMessage) {
                        loginMessage.textContent = 'احراز هویت انجام شد اما نشست کاری برقرار نگردید.';
                        loginMessage.style.display = 'block';
                    }
                    loadAdminCaptcha();
                }
            } else if (response.status === 409) {
                const confData = await response.clone().json().catch(() => null);
                if (confData && confData.status === 'session_active_conflict') {
                    showTakeoverConfirmationModal(payload, confData.active_session, confData.takeover_token);
                    return;
                }
                const errData = await response.clone().json().catch(() => null);
                loginMessage.textContent = (errData && errData.message) || 'خطا در احراز هویت.';
                loginMessage.style.display = 'block';
                loadAdminCaptcha();
            } else if (response.status === 429) {
                const coolData = await response.clone().json().catch(() => null);
                if (coolData && coolData.error === 'takeover_cooldown') {
                    startTakeoverCooldownTimer(coolData.retry_after_seconds || 60, coolData.message);
                    return;
                }
                const errData = await response.clone().json().catch(() => null);
                loginMessage.textContent = (errData && errData.message) || 'درخواست‌های بیش از حد مجاز. لطفاً کمی بعد تلاش کنید.';
                loginMessage.style.display = 'block';
                loadAdminCaptcha();
            } else {
                const errData = await response.clone().json().catch(() => null);
                let fallback = 'نام کاربری یا رمز عبور اشتباه است.';
                if (response.status >= 500) {
                    fallback = 'خطای داخلی سرور رخ داده است. لطفاً چند لحظه دیگر تلاش فرمایید.';
                } else if (response.status === 403) {
                    fallback = 'حساب کاربری شما غیرفعال شده یا دسترسی مجاز نمی‌باشد.';
                } else if (response.status === 429) {
                    fallback = 'درخواست‌های بیش از حد مجاز. لطفاً کمی بعد تلاش کنید.';
                }
                loginMessage.textContent = (errData && errData.message) || fallback;
                loginMessage.style.display = 'block';
                loadAdminCaptcha();
            }
        } catch (error) {
            loginMessage.textContent = 'خطای ارتباط با سرور.';
            loginMessage.style.display = 'block';
            loadAdminCaptcha();
        } finally {
            if (loginBtn) loginBtn.disabled = false;
            if (btnText) btnText.textContent = 'ورود به سیستم';
            if (btnSpinner) btnSpinner.classList.add('d-none');
        }
    });

    let mfaCountdownInterval = null;
    let mfaOtpController = null;

    function createOtpController(container, hiddenInput, formEl, autoSubmit = true) {
        if (!container || !hiddenInput) return null;

        const cells = Array.from(container.querySelectorAll('.otp-cell'));

        function syncValue() {
            const val = cells.map(c => toAsciiDigits(c.value.trim())).join('');
            hiddenInput.value = val;
            cells.forEach(c => c.classList.toggle('has-value', c.value.trim().length > 0));
            return val;
        }

        function clearAll() {
            cells.forEach(c => {
                c.value = '';
                c.classList.remove('has-value');
            });
            hiddenInput.value = '';
            container.classList.remove('is-error', 'is-success');
        }

        function showError() {
            container.classList.remove('is-success');
            container.classList.add('is-error');
            setTimeout(() => {
                container.classList.remove('is-error');
                clearAll();
                if (cells[0]) {
                    cells[0].focus();
                    cells[0].select();
                }
            }, 600);
        }

        function showSuccess() {
            container.classList.remove('is-error');
            container.classList.add('is-success');
        }

        cells.forEach((cell, idx) => {
            cell.addEventListener('input', () => {
                container.classList.remove('is-error');
                const raw = toAsciiDigits(cell.value);
                const digits = raw.replace(/[^0-9]/g, '');

                if (digits.length === 0) {
                    cell.value = '';
                    syncValue();
                    return;
                }

                if (digits.length === 1) {
                    cell.value = digits;
                    const val = syncValue();
                    if (idx < cells.length - 1) {
                        cells[idx + 1].focus();
                        cells[idx + 1].select();
                    } else if (val.length === 6 && autoSubmit && formEl) {
                        formEl.requestSubmit ? formEl.requestSubmit() : formEl.dispatchEvent(new Event('submit', { cancelable: true }));
                    }
                    return;
                }

                let cursor = idx;
                for (let i = 0; i < digits.length && cursor < cells.length; i++) {
                    cells[cursor].value = digits[i];
                    cursor++;
                }
                const val = syncValue();
                if (cursor < cells.length) {
                    cells[cursor].focus();
                    cells[cursor].select();
                } else {
                    cells[cells.length - 1].focus();
                    cells[cells.length - 1].select();
                    if (val.length === 6 && autoSubmit && formEl) {
                        formEl.requestSubmit ? formEl.requestSubmit() : formEl.dispatchEvent(new Event('submit', { cancelable: true }));
                    }
                }
            });

            cell.addEventListener('keydown', (e) => {
                container.classList.remove('is-error');
                if (e.key === 'Backspace') {
                    if (cell.value) {
                        cell.value = '';
                        syncValue();
                        e.preventDefault();
                    } else if (idx > 0) {
                        cells[idx - 1].value = '';
                        cells[idx - 1].focus();
                        cells[idx - 1].select();
                        syncValue();
                        e.preventDefault();
                    }
                } else if (e.key === 'Delete') {
                    cell.value = '';
                    syncValue();
                    e.preventDefault();
                } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    if (idx > 0) {
                        cells[idx - 1].focus();
                        cells[idx - 1].select();
                    }
                } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    if (idx < cells.length - 1) {
                        cells[idx + 1].focus();
                        cells[idx + 1].select();
                    }
                } else if (e.key === 'Home') {
                    e.preventDefault();
                    cells[0].focus();
                    cells[0].select();
                } else if (e.key === 'End') {
                    e.preventDefault();
                    cells[cells.length - 1].focus();
                    cells[cells.length - 1].select();
                } else if (e.key === 'Enter') {
                    if (formEl) {
                        e.preventDefault();
                        formEl.requestSubmit ? formEl.requestSubmit() : formEl.dispatchEvent(new Event('submit', { cancelable: true }));
                    }
                }
            });

            cell.addEventListener('paste', (e) => {
                e.preventDefault();
                container.classList.remove('is-error');
                const text = (e.clipboardData || window.clipboardData).getData('text');
                const digits = toAsciiDigits(text).replace(/[^0-9]/g, '').slice(0, 6);
                if (!digits) return;

                const startIdx = digits.length === 6 ? 0 : idx;
                let cursor = startIdx;
                for (let i = 0; i < digits.length && cursor < cells.length; i++) {
                    cells[cursor].value = digits[i];
                    cursor++;
                }
                const val = syncValue();
                if (cursor < cells.length) {
                    cells[cursor].focus();
                    cells[cursor].select();
                } else {
                    cells[cells.length - 1].focus();
                    cells[cells.length - 1].select();
                    if (val.length === 6 && autoSubmit && formEl) {
                        formEl.requestSubmit ? formEl.requestSubmit() : formEl.dispatchEvent(new Event('submit', { cancelable: true }));
                    }
                }
            });

            cell.addEventListener('focus', () => {
                cell.select();
            });
        });

        return {
            clear: clearAll,
            showError,
            showSuccess,
            focus: () => {
                const firstEmpty = cells.find(c => !c.value.trim());
                if (firstEmpty) {
                    firstEmpty.focus();
                    firstEmpty.select();
                } else {
                    cells[0].focus();
                    cells[0].select();
                }
            }
        };
    }

    function initMfaOtpInput() {
        return createOtpController(
            document.getElementById('mfaOtpContainer'),
            document.getElementById('mfa_totp_code'),
            document.getElementById('mfaForm'),
            true
        );
    }

    function showMFAStep(token) {
        const mfaStep = document.getElementById('mfaStepContainer');
        const mfaPendingToken = document.getElementById('mfa_pending_token');
        const mfaMsg = document.getElementById('mfaMessage');
        const countdownEl = document.getElementById('mfaCountdownText');

        if (loginForm) loginForm.style.display = 'none';
        if (loginMessage) loginMessage.style.display = 'none';
        if (mfaStep) mfaStep.style.display = 'block';
        if (mfaPendingToken) mfaPendingToken.value = token;

        if (!mfaOtpController) {
            mfaOtpController = initMfaOtpInput();
        }
        if (mfaOtpController) {
            mfaOtpController.clear();
            setTimeout(() => mfaOtpController.focus(), 80);
        }

        if (mfaMsg) mfaMsg.style.display = 'none';

        let secondsRemaining = 180;
        if (mfaCountdownInterval) clearInterval(mfaCountdownInterval);
        mfaCountdownInterval = setInterval(() => {
            secondsRemaining--;
            if (secondsRemaining <= 0) {
                clearInterval(mfaCountdownInterval);
                if (mfaMsg) {
                    mfaMsg.textContent = 'زمان اعتبار کد منقضی شد. لطفاً مجدداً وارد شوید.';
                    mfaMsg.className = 'response-box error';
                    mfaMsg.style.display = 'block';
                }
                setTimeout(cancelMFAStep, 2000);
            } else if (countdownEl) {
                const m = Math.floor(secondsRemaining / 60);
                const s = secondsRemaining % 60;
                countdownEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
            }
        }, 1000);
    }

    function cancelMFAStep() {
        if (mfaCountdownInterval) clearInterval(mfaCountdownInterval);
        const mfaStep = document.getElementById('mfaStepContainer');
        if (mfaStep) mfaStep.style.display = 'none';
        if (loginForm) loginForm.style.display = 'block';
        if (mfaOtpController) mfaOtpController.clear();
        loadAdminCaptcha();
    }

    const btnCancelMFA = document.getElementById('btnCancelMFA');
    if (btnCancelMFA) {
        btnCancelMFA.addEventListener('click', cancelMFAStep);
    }

    const mfaForm = document.getElementById('mfaForm');
    if (mfaForm) {
        mfaForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            if (!navigator.onLine || !isHostReachable) {
                showOfflineBanner();
                const mfaMsg = document.getElementById('mfaMessage');
                if (mfaMsg) {
                    mfaMsg.textContent = 'ارتباط با سرور قطع شده است. لطفاً اتصال اینترنت خود را بررسی کنید.';
                    mfaMsg.className = 'response-box error';
                    mfaMsg.style.display = 'block';
                }
                return;
            }

            const mfaPendingToken = document.getElementById('mfa_pending_token');
            const mfaTotpCode = document.getElementById('mfa_totp_code');
            const mfaMsg = document.getElementById('mfaMessage');
            const mfaSubmitBtn = document.getElementById('mfaSubmitBtn');

            const token = mfaPendingToken ? mfaPendingToken.value : '';
            const code = mfaTotpCode ? mfaTotpCode.value.trim() : '';

            if (code.length !== 6) {
                if (mfaMsg) {
                    mfaMsg.textContent = 'لطفاً کد ۶ رقمی امنیتی را به صورت کامل وارد نمایید.';
                    mfaMsg.className = 'response-box error';
                    mfaMsg.style.display = 'block';
                }
                if (mfaOtpController) mfaOtpController.showError();
                return;
            }

            window.AdminActionButton?.setLoading(mfaSubmitBtn, true);
            if (mfaMsg) mfaMsg.style.display = 'none';

            try {
                const res = await adminFetch('/api/admin/login/verify-mfa', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mfa_token: token, totp_code: code }),
                    skipGlobalError: true
                });

                if (res.ok) {
                    if (mfaOtpController) mfaOtpController.showSuccess();
                    const data = await res.json();
                    if (data && data.csrf_token) {
                        sessionStorage.setItem('herasat_csrf', data.csrf_token);
                    }
                    if (mfaCountdownInterval) clearInterval(mfaCountdownInterval);

                    const profileEstablished = await checkAdminProfile(true);
                    if (profileEstablished) {
                        isAuthFailureHandled = false;
                        window.isKickoutHandled = false;
                        const mfaStep = document.getElementById('mfaStepContainer');
                        if (mfaStep) mfaStep.style.display = 'none';
                        if (loginSection) {
                            loginSection.classList.add('d-none');
                            loginSection.style.display = 'none';
                        }
                        if (dashboardSection) {
                            dashboardSection.classList.remove('d-none');
                            dashboardSection.style.display = 'block';
                        }
                        startSessionTimer();
                        startBackgroundPolling();
                        switchMainTab('reports');
                        runWhenIdle(fetchNotifications);
                    } else {
                        try {
                            const csrfTok = getCsrfToken();
                            fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin', headers: csrfTok ? { 'X-CSRF-Token': csrfTok } : {} }).catch(() => {});
                        } catch (_) {}
                        sessionStorage.removeItem('herasat_csrf');
                        currentAdmin = null;
                        if (mfaOtpController) mfaOtpController.showError();
                        if (mfaMsg) {
                            mfaMsg.textContent = 'احراز هویت انجام شد اما برقراری نشست کاری ناموفق بود.';
                            mfaMsg.className = 'response-box error';
                            mfaMsg.style.display = 'block';
                        }
                    }
                } else if (res.status === 429) {
                    const coolData = await res.clone().json().catch(() => null);
                    if (mfaOtpController) mfaOtpController.showError();
                    if (mfaMsg) {
                        mfaMsg.textContent = coolData?.message || 'نشست به‌تازگی منتقل شده است. لطفاً کمی بعد تلاش کنید.';
                        mfaMsg.className = 'response-box error';
                        mfaMsg.style.display = 'block';
                    }
                } else {
                    const errData = await res.clone().json().catch(() => null);
                    let fallback = 'کد امنیتی اشتباه است یا منقضی شده است.';
                    if (res.status >= 500) {
                        fallback = 'خطای داخلی سرور رخ داده است. لطفاً چند لحظه دیگر تلاش فرمایید.';
                    } else if (res.status === 403) {
                        fallback = 'حساب کاربری شما غیرفعال شده یا دسترسی مجاز نمی‌باشد.';
                    }
                    if (mfaOtpController) mfaOtpController.showError();
                    if (mfaMsg) {
                        mfaMsg.textContent = (errData && errData.message) || fallback;
                        mfaMsg.className = 'response-box error';
                        mfaMsg.style.display = 'block';
                    }
                }
            } catch (err) {
                if (mfaOtpController) mfaOtpController.showError();
                if (mfaMsg) {
                    mfaMsg.textContent = 'خطای ارتباط با سرور.';
                    mfaMsg.className = 'response-box error';
                    mfaMsg.style.display = 'block';
                }
            } finally {
                window.AdminActionButton?.setLoading(mfaSubmitBtn, false);
            }
        });
    }

    const btnOpen2FAModal = document.getElementById('btnOpen2FAModal');
    const modal2FA = document.getElementById('modal-2fa-management');
    const btnClose2FAModal = document.getElementById('btn-close-2fa-modal');
    const btnStartSetup2FA = document.getElementById('btn-start-setup-2fa');
    const btnStartDisable2FA = document.getElementById('btn-start-disable-2fa');
    const setupSection2FA = document.getElementById('2fa-setup-section');
    const disableSection2FA = document.getElementById('2fa-disable-section');
    const initialActions2FA = document.getElementById('2fa-initial-actions');
    const formEnable2FA = document.getElementById('form-enable-2fa');
    const formDisable2FA = document.getElementById('form-disable-2fa');
    const btnCancelSetup2FA = document.getElementById('btn-cancel-setup-2fa');
    const btnCancelDisable2FA = document.getElementById('btn-cancel-disable-2fa');

    let currentAdmin2FAEnabled = false;
    let enable2faOtpController = null;
    let disable2faOtpController = null;

    function init2FAModalOtpControllers() {
        if (!enable2faOtpController) {
            enable2faOtpController = createOtpController(
                document.getElementById('enable2faOtpContainer'),
                document.getElementById('enable_2fa_code'),
                formEnable2FA,
                false
            );
        }
        if (!disable2faOtpController) {
            disable2faOtpController = createOtpController(
                document.getElementById('disable2faOtpContainer'),
                document.getElementById('disable_2fa_code'),
                formDisable2FA,
                false
            );
        }
    }

    if (btnOpen2FAModal) {
        btnOpen2FAModal.addEventListener('click', async () => {
            init2FAModalOtpControllers();
            if (modal2FA) modal2FA.style.display = 'flex';
            reset2FAModalViews();
            await refresh2FAStatus();
        });
    }

    function reset2FAModalViews() {
        if (setupSection2FA) setupSection2FA.style.display = 'none';
        if (disableSection2FA) disableSection2FA.style.display = 'none';
        if (initialActions2FA) initialActions2FA.style.display = 'flex';
        const enableMsg = document.getElementById('enable-2fa-status');
        if (enableMsg) enableMsg.style.display = 'none';
        const disableMsg = document.getElementById('disable-2fa-status');
        if (disableMsg) disableMsg.style.display = 'none';
        const epwd = document.getElementById('enable_2fa_pwd');
        if (epwd) epwd.value = '';
        const ecode = document.getElementById('enable_2fa_code');
        if (ecode) ecode.value = '';
        const dpwd = document.getElementById('disable_2fa_pwd');
        if (dpwd) dpwd.value = '';
        const dcode = document.getElementById('disable_2fa_code');
        if (dcode) dcode.value = '';
        if (enable2faOtpController) enable2faOtpController.clear();
        if (disable2faOtpController) disable2faOtpController.clear();
        if (typeof resetPasswordWrappers === 'function') resetPasswordWrappers(modal2FA);
    }

    async function refresh2FAStatus() {
        try {
            const res = await adminFetch('/api/admin/me');
            if (res.ok) {
                const data = await res.json();
                currentAdmin2FAEnabled = !!data.totp_enabled;
                const activeBanner = document.getElementById('2fa-active-banner');
                const inactiveBanner = document.getElementById('2fa-inactive-banner');
                if (currentAdmin2FAEnabled) {
                    if (activeBanner) activeBanner.style.display = 'block';
                    if (inactiveBanner) inactiveBanner.style.display = 'none';
                    if (btnStartSetup2FA) btnStartSetup2FA.style.display = 'none';
                    if (btnStartDisable2FA) btnStartDisable2FA.style.display = 'inline-flex';
                } else {
                    if (activeBanner) activeBanner.style.display = 'none';
                    if (inactiveBanner) inactiveBanner.style.display = 'block';
                    if (btnStartSetup2FA) btnStartSetup2FA.style.display = 'inline-flex';
                    if (btnStartDisable2FA) btnStartDisable2FA.style.display = 'none';
                }
            }
        } catch (_) { }
    }

    if (btnClose2FAModal) {
        btnClose2FAModal.addEventListener('click', () => {
            if (modal2FA) modal2FA.style.display = 'none';
        });
    }
    if (btnCancelSetup2FA) {
        btnCancelSetup2FA.addEventListener('click', reset2FAModalViews);
    }
    if (btnCancelDisable2FA) {
        btnCancelDisable2FA.addEventListener('click', reset2FAModalViews);
    }

    if (btnStartSetup2FA) {
        btnStartSetup2FA.addEventListener('click', async () => {
            try {
                const res = await adminFetch('/api/admin/2fa/setup', { method: 'POST' });
                if (res.ok) {
                    const data = await res.json();
                    const secretDisplay = document.getElementById('2fa-secret-display');
                    const hiddenSecret = document.getElementById('enable_2fa_secret');
                    if (secretDisplay && data.secret) {
                        const spaced = data.secret.match(/.{1,4}/g)?.join(' ') || data.secret;
                        secretDisplay.textContent = spaced;
                    }
                    if (hiddenSecret) hiddenSecret.value = data.secret;
                    init2FAModalOtpControllers();
                    if (enable2faOtpController) enable2faOtpController.clear();
                    if (setupSection2FA) setupSection2FA.style.display = 'block';
                    if (initialActions2FA) initialActions2FA.style.display = 'none';
                    setTimeout(() => {
                        const pwdInput = document.getElementById('enable_2fa_pwd');
                        if (pwdInput && !pwdInput.value) {
                            pwdInput.focus();
                        } else if (enable2faOtpController) {
                            enable2faOtpController.focus();
                        }
                    }, 120);
                } else {
                    showToast('خطا در ایجاد کلید احراز هویت دومرحله‌ای', 3000, 'error');
                }
            } catch (_) {
                showToast('خطای ارتباط با سرور', 3000, 'error');
            }
        });
    }

    function toAsciiDigits(str) {
        if (!str) return '';
        return String(str)
            .replace(/[۰-۹]/g, d => String.fromCharCode(d.charCodeAt(0) - 1728))
            .replace(/[٠-٩]/g, d => String.fromCharCode(d.charCodeAt(0) - 1584))
            .replace(/[^0-9]/g, '');
    }

    const mfaCodeInput = document.getElementById('enable_2fa_code');
    if (mfaCodeInput) {
        mfaCodeInput.addEventListener('input', () => {
            mfaCodeInput.value = toAsciiDigits(mfaCodeInput.value);
        });
    }

    const mfaLoginCodeInput = document.getElementById('mfa_totp_code');
    if (mfaLoginCodeInput) {
        mfaLoginCodeInput.addEventListener('input', () => {
            mfaLoginCodeInput.value = toAsciiDigits(mfaLoginCodeInput.value);
        });
    }

    const btnCopy2FASecret = document.getElementById('btn-copy-2fa-secret');
    if (btnCopy2FASecret) {
        btnCopy2FASecret.addEventListener('click', () => {
            const secret = document.getElementById('enable_2fa_secret')?.value || document.getElementById('2fa-secret-display')?.textContent;
            if (secret && secret !== '...') {
                navigator.clipboard.writeText(secret).then(() => {
                    const textSpan = document.getElementById('copy-secret-text');
                    if (textSpan) {
                        const original = textSpan.textContent;
                        textSpan.textContent = 'کپی شد!';
                        setTimeout(() => { textSpan.textContent = original; }, 2000);
                    }
                    showToast('کلید امنیتی با موفقیت کپی شد', 2000, 'success');
                }).catch(() => {
                    showToast('امکان کپی خودکار فراهم نشد. لطفاً متن را دستی کپی کنید.', 3000, 'warning');
                });
            }
        });
    }

    function triggerPasswordError(pwdInput) {
        if (!pwdInput) return;
        const wrapper = pwdInput.closest('.password-wrapper') || pwdInput;
        pwdInput.classList.add('input-error');
        wrapper.classList.add('input-error', 'input-error-shake');
        setTimeout(() => wrapper.classList.remove('input-error-shake'), 450);
        pwdInput.focus();
        if (typeof pwdInput.select === 'function') pwdInput.select();
    }

    ['enable_2fa_pwd', 'disable_2fa_pwd'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => {
                el.classList.remove('input-error');
                el.closest('.password-wrapper')?.classList.remove('input-error');
                const statusEl = el.closest('form')?.querySelector('.response-box');
                if (statusEl) statusEl.style.display = 'none';
            });
        }
    });

    if (formEnable2FA) {
        formEnable2FA.addEventListener('submit', async (e) => {
            e.preventDefault();
            const secret = document.getElementById('enable_2fa_secret').value;
            const rawCode = document.getElementById('enable_2fa_code').value;
            const code = toAsciiDigits(rawCode);
            const pwdInput = document.getElementById('enable_2fa_pwd');
            const pwd = pwdInput ? pwdInput.value : '';
            const statusEl = document.getElementById('enable-2fa-status');
            const enableBtn = document.getElementById('btn-submit-enable-2fa');

            if (!pwd || !pwd.trim()) {
                triggerPasswordError(pwdInput);
                if (statusEl) {
                    statusEl.textContent = 'لطفاً کلمه عبور جاری حساب کاربری را وارد نمایید.';
                    statusEl.className = 'response-box error';
                    statusEl.style.display = 'block';
                }
                return;
            }

            if (!code || code.length < 6) {
                if (enable2faOtpController) enable2faOtpController.showError();
                if (statusEl) {
                    statusEl.textContent = 'لطفاً کد ۶ رقمی نرم‌افزار را به طور کامل وارد نمایید.';
                    statusEl.className = 'response-box error';
                    statusEl.style.display = 'block';
                }
                return;
            }

            window.AdminActionButton?.setLoading(enableBtn, true);
            try {
                const res = await adminFetch('/api/admin/2fa/enable', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password: pwd, secret, totp_code: code })
                });
                if (res.ok) {
                    if (enable2faOtpController) enable2faOtpController.showSuccess();
                    if (currentAdmin) currentAdmin.totp_enabled = true;
                    showToast('احراز هویت دومرحله‌ای با موفقیت فعال شد', 4000, 'success');
                    reset2FAModalViews();
                    await refresh2FAStatus();
                } else {
                    const err = (await res.text()).trim();
                    const isPwdErr = err.includes('کلمه عبور') || err.includes('رمز عبور') || (res.status === 401 && !err.includes('منقضی') && !err.includes('Unauthorized'));
                    if (isPwdErr) {
                        triggerPasswordError(pwdInput);
                    } else {
                        if (enable2faOtpController) enable2faOtpController.showError();
                    }
                    if (statusEl) {
                        if (err === 'Unauthorized' || (res.status === 401 && !isPwdErr)) {
                            statusEl.textContent = 'نشست کاری شما منقضی شده است. در حال انتقال به صفحه ورود...';
                            setTimeout(() => location.reload(), 1500);
                        } else {
                            statusEl.textContent = err || (isPwdErr ? 'کلمه عبور جاری اشتباه است.' : 'کد امنیتی تأیید نشد.');
                        }
                        statusEl.className = 'response-box error';
                        statusEl.style.display = 'block';
                    }
                }
            } catch (_) {
                if (statusEl) {
                    statusEl.textContent = 'خطای ارتباط با سرور.';
                    statusEl.className = 'response-box error';
                    statusEl.style.display = 'block';
                }
            } finally {
                window.AdminActionButton?.setLoading(enableBtn, false);
            }
        });
    }

    if (btnStartDisable2FA) {
        btnStartDisable2FA.addEventListener('click', () => {
            init2FAModalOtpControllers();
            if (disable2faOtpController) disable2faOtpController.clear();
            if (disableSection2FA) disableSection2FA.style.display = 'block';
            if (initialActions2FA) initialActions2FA.style.display = 'none';
            setTimeout(() => {
                const pwdInput = document.getElementById('disable_2fa_pwd');
                if (pwdInput && !pwdInput.value) {
                    pwdInput.focus();
                } else if (disable2faOtpController) {
                    disable2faOtpController.focus();
                }
            }, 120);
        });
    }

    if (formDisable2FA) {
        formDisable2FA.addEventListener('submit', async (e) => {
            e.preventDefault();
            const pwdInput = document.getElementById('disable_2fa_pwd');
            const pwd = pwdInput ? pwdInput.value : '';
            const code = document.getElementById('disable_2fa_code').value.trim();
            const statusEl = document.getElementById('disable-2fa-status');
            const disableBtn = document.getElementById('btn-submit-disable-2fa');

            if (!pwd || !pwd.trim()) {
                triggerPasswordError(pwdInput);
                if (statusEl) {
                    statusEl.textContent = 'لطفاً کلمه عبور جاری را وارد نمایید.';
                    statusEl.className = 'response-box error';
                    statusEl.style.display = 'block';
                }
                return;
            }

            if (!code || code.length < 6) {
                if (disable2faOtpController) disable2faOtpController.showError();
                if (statusEl) {
                    statusEl.textContent = 'لطفاً کد ۶ رقمی نرم‌افزار را به طور کامل وارد نمایید.';
                    statusEl.className = 'response-box error';
                    statusEl.style.display = 'block';
                }
                return;
            }

            window.AdminActionButton?.setLoading(disableBtn, true);
            try {
                const res = await adminFetch('/api/admin/2fa/disable', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password: pwd, totp_code: code })
                });
                if (res.ok) {
                    if (disable2faOtpController) disable2faOtpController.showSuccess();
                    if (currentAdmin) currentAdmin.totp_enabled = false;
                    showToast('احراز هویت دومرحله‌ای غیرفعال شد', 4000, 'info');
                    reset2FAModalViews();
                    await refresh2FAStatus();
                } else {
                    const err = (await res.text()).trim();
                    const isPwdErr = err.includes('کلمه عبور') || err.includes('رمز عبور') || (res.status === 401 && !err.includes('منقضی') && !err.includes('Unauthorized'));
                    if (isPwdErr) {
                        triggerPasswordError(pwdInput);
                    } else {
                        if (disable2faOtpController) disable2faOtpController.showError();
                    }
                    if (statusEl) {
                        if (err === 'Unauthorized' || (res.status === 401 && !isPwdErr)) {
                            statusEl.textContent = 'نشست کاری شما منقضی شده است. در حال انتقال به صفحه ورود...';
                            setTimeout(() => location.reload(), 1500);
                        } else {
                            statusEl.textContent = err || (isPwdErr ? 'کلمه عبور جاری اشتباه است.' : 'اطلاعات وارد شده صحیح نمی‌باشد.');
                        }
                        statusEl.className = 'response-box error';
                        statusEl.style.display = 'block';
                    }
                }
            } catch (_) {
                if (statusEl) {
                    statusEl.textContent = 'خطای ارتباط با سرور.';
                    statusEl.className = 'response-box error';
                    statusEl.style.display = 'block';
                }
            } finally {
                window.AdminActionButton?.setLoading(disableBtn, false);
            }
        });
    }

    let allReports = [];
    let filteredReports = [];
    const pendingReportDeletions = new Set();
    let currentPage = 1;
    const itemsPerPage = 25;
    const selectedReportIds = new Set();
    let currentViewingIndex = -1;
    let previousUnreadCount = -1;

    const searchTracking = document.getElementById('search-tracking');
    const filterType = document.getElementById('filter-type');
    const filterPriority = document.getElementById('filter-priority');
    const filterReportType = document.getElementById('filter-report-type');
    const filterMonth = document.getElementById('filter-month');
    const filterReadStatus = document.getElementById('filter-read-status');
    const clearFiltersBtn = document.getElementById('clearFiltersBtn');
    const btnExportCSV = document.getElementById('btnExportCSV');

    let currentSortDateDirection = 'desc';

    const CATEGORICAL_CONFIG = {
        priority: {
            selectId: 'filter-priority',
            defaultTitle: 'اولویت',
            prefix: 'اولویت: ',
            cycle: ['all', 'normal', 'urgent', 'critical'],
            labels: {
                normal: 'عادی',
                urgent: 'فوری',
                critical: 'آنی'
            }
        },
        category: {
            selectId: 'filter-type',
            defaultTitle: 'موضوع',
            prefix: 'موضوع: ',
            cycle: ['all', 'تخلفات مالی', 'مسائل امنیتی', 'تخلفات اداری', 'تخلفات آموزشی', 'پرسنلی', 'دانش آموزی', 'مدارس غیردولتی', 'آموزش مجازی', 'فضای مجازی', 'سایر'],
            labels: {
                'تخلفات مالی': 'مالی',
                'مسائل امنیتی': 'امنیتی',
                'تخلفات اداری': 'اداری',
                'تخلفات آموزشی': 'آموزشی',
                'پرسنلی': 'پرسنلی',
                'دانش آموزی': 'دانش‌آموزی',
                'مدارس غیردولتی': 'غیردولتی',
                'آموزش مجازی': 'مجازی',
                'فضای مجازی': 'فضای مجازی',
                'سایر': 'سایر',
                'مالی': 'مالی',
                'امنیتی': 'امنیتی'
            }
        },
        type: {
            selectId: 'filter-report-type',
            defaultTitle: 'نوع گزارش',
            prefix: 'نوع: ',
            cycle: ['all', 'anonymous', 'identified'],
            labels: {
                anonymous: 'ناشناس',
                identified: 'با هویت'
            }
        },
        status: {
            selectId: 'filter-read-status',
            defaultTitle: 'وضعیت بررسی',
            prefix: 'وضعیت: ',
            cycle: ['all', 'unread', 'read', 'responded', 'new_message', 'regional_response'],
            labels: {
                unread: 'در نوبت بررسی',
                read: 'بررسی شده',
                responded: 'دارای پاسخ',
                new_message: 'پیام جدید',
                regional_response: 'پاسخ حراست'
            }
        }
    };

    const ADMIN_FILTER_DESCRIPTIONS = {
        'filter-type': {
            'all': 'نمایش کلیه موضوعات و دسته‌بندی‌های اداری',
            'تخلفات مالی': 'رشوه، اختلاس، فاکتورسازی و سوءاستفاده مالی',
            'مسائل امنیتی': 'حفاظت اسناد، سرقت، تهدید و مسائل امنیتی',
            'تخلفات اداری': 'تخلفات آیین‌نامه‌ای، عدم پاسخگویی و اداری',
            'تخلفات آموزشی': 'بی‌عدالتی نمرات، تخلف آزمون و تقلب',
            'پرسنلی': 'مسائل پرسنلی، غیبت غیرموجه و رفتار سازمانی',
            'دانش آموزی': 'سوءرفتار، تنبیه بدنی و شکایات دانش‌آموزی',
            'مدارس غیردولتی': 'شهریه غیرمجاز و تخلفات مراکز غیردولتی',
            'آموزش مجازی': 'سامانه‌های آموزشی شاد و بسترهای آنلاین',
            'فضای مجازی': 'کانال‌ها، گروه‌ها و تخلفات در فضای مجازی',
            'سایر': 'سایر موضوعات و گزارش‌های متفرقه'
        },
        'filter-read-status': {
            'all': 'نمایش همه وضعیت‌های بررسی کارتابل',
            'new_message': 'گزارش‌های دارای پیام جدید از سمت کاربر',
            'regional_response': 'پاسخ حراست ارسالی توسط ناحیه یا منطقه',
            'unread': 'در نوبت بررسی اولیه (گزارش‌های ثبت‌شده جدید)',
            'read': 'بررسی‌شده و پرونده فعال در جریان اقدام',
            'responded': 'پاسخ نهایی ثبت و به کاربر ابلاغ شده'
        },
        'filter-priority': {
            'all': 'نمایش همه اولویت‌های زمانی رسیدگی',
            'normal': 'فرآیند استاندارد و نوبت عادی بررسی',
            'urgent': 'رسیدگی سریع و دارای اولویت زمانی',
            'critical': 'اقدام فوری و بسیار حیاتی حراستی'
        },
        'filter-report-type': {
            'all': 'نمایش گزارش‌های ناشناس و هویت‌دار',
            'anonymous': 'ثبت‌شده به‌صورت ناشناس و بدون مشخصات',
            'identified': 'دارای نام و مشخصات فردی گزارش‌دهنده'
        },
        'detail-priority-select': {
            'normal': 'فرآیند استاندارد و نوبت عادی رسیدگی',
            'urgent': 'رسیدگی سریع با اولویت زمانی بالا',
            'critical': 'اقدام فوری، اضطراری و بسیار ویژه حراست'
        },
        'audit-filter-action': {
            'all': 'نمایش کلیه اقدامات ثبت‌شده در سامانه',
            'LOGIN': 'ورود کاربر اداری به پنل کاربری',
            'LOGOUT': 'خروج رسمی کاربر اداری از سیستم',
            'VIEW_REPORT_DETAILS': 'مشاهده پرونده و جزییات گزارش',
            'RESPOND_REPORT': 'ثبت یا ویرایش پاسخ گزارش',
            'TOGGLE_READ_STATUS': 'تغییر وضعیت خوانده‌شده پرونده',
            'CREATE_ADMIN_USER': 'تعریف و ثبت کاربر جدید اداری',
            'TOGGLE_USER_ACTIVE': 'فعال یا مسدودسازی حساب کاربری',
            'RESET_PASSWORD_USER': 'تغییر رمز عبور توسط مدیر ارشد',
            'DELETE_ADMIN_USER': 'حذف کامل حساب کاربر اداری',
            'CHANGE_OWN_PASSWORD': 'تغییر رمز عبور شخصی کاربر',
            'REVOKE_SESSION': 'ابطال نشست امنیتی دستگاه',
            'REVOKE_OTHER_SESSIONS': 'ابطال کلیه نشست‌های فعال دیگر'
        },
        'audit-filter-user': {
            'all': 'همه کاربران ثبت‌کننده لاگ در سامانه'
        },
        'new_role': {
            'edare_kol': 'دسترسی به پرونده‌های ارجاع‌شده اداره کل و پاسخ مستقیم به مراجعین',
            'raees_herasat': 'رئیس اداره حراست با دسترسی کامل به کلیه گزارش‌ها و ارجاع پرونده‌ها',
            'navahi_manategh': 'دسترسی استعلام و ارسال پاسخ حراست منطقه',
            'superuser': 'مدیر ارشد با دسترسی کامل به کلیه بخش‌ها و کاربران'
        },
        'edit_role': {
            'edare_kol': 'دسترسی به پرونده‌های ارجاع‌شده اداره کل و پاسخ مستقیم به مراجعین',
            'raees_herasat': 'رئیس اداره حراست با دسترسی کامل به کلیه گزارش‌ها و ارجاع پرونده‌ها',
            'navahi_manategh': 'دسترسی استعلام و ارسال پاسخ حراست منطقه',
            'superuser': 'مدیر ارشد با دسترسی کامل به کلیه بخش‌ها و کاربران'
        }
    };

    const adminCustomSelectControllers = new Map();

    function syncAllAdminCustomSelects() {
        adminCustomSelectControllers.forEach(ctrl => {
            if (ctrl && typeof ctrl.sync === 'function') {
                ctrl.sync();
            }
        });
    }

    function initAdminCustomSelect(selectId, descriptions = {}) {
        const nativeSelect = document.getElementById(selectId);
        if (!nativeSelect) return null;

        const parentGroup = nativeSelect.closest('.filter-group') || nativeSelect.closest('.form-group') || nativeSelect.closest('.detail-priority-wrapper') || nativeSelect.parentElement;
        if (!parentGroup) return null;

        nativeSelect.classList.add('native-select-hidden');
        nativeSelect.setAttribute('tabindex', '-1');
        nativeSelect.setAttribute('aria-hidden', 'true');

        const existingCustom = parentGroup.querySelector(`.admin-custom-dropdown[data-target="${selectId}"]`);
        if (existingCustom) existingCustom.remove();

        const dropdown = document.createElement('div');
        dropdown.className = 'admin-custom-dropdown';
        dropdown.setAttribute('data-target', selectId);
        if (selectId === 'detail-priority-select') {
            dropdown.classList.add('dropdown-detail-priority');
        } else if (selectId.startsWith('audit-filter-')) {
            dropdown.classList.add('dropdown-audit-control');
        } else if (selectId === 'new_role' || selectId === 'edit_role') {
            dropdown.classList.add('dropdown-modal-control');
        }

        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'custom-dropdown-trigger';
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');

        const triggerContent = document.createElement('div');
        triggerContent.className = 'trigger-content';

        const triggerLabel = document.createElement('span');
        triggerLabel.className = 'trigger-label';

        triggerContent.appendChild(triggerLabel);

        const triggerChevron = document.createElement('span');
        triggerChevron.className = 'trigger-chevron';
        triggerChevron.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>';

        trigger.appendChild(triggerContent);
        trigger.appendChild(triggerChevron);

        const menu = document.createElement('div');
        menu.className = 'custom-dropdown-menu';
        menu.setAttribute('role', 'listbox');

        const options = Array.from(nativeSelect.options);
        options.forEach(opt => {
            const item = document.createElement('div');
            item.className = 'dropdown-item';
            item.setAttribute('role', 'option');
            item.setAttribute('tabindex', '-1');
            item.setAttribute('data-value', opt.value);

            const contentSide = document.createElement('div');
            contentSide.className = 'item-content-side';

            const itemLabel = document.createElement('span');
            itemLabel.className = 'item-label';
            itemLabel.textContent = opt.textContent;

            const descText = descriptions[opt.value] || '';
            const itemDesc = document.createElement('span');
            itemDesc.className = 'item-description';
            itemDesc.textContent = descText;

            contentSide.appendChild(itemLabel);
            if (descText) {
                contentSide.appendChild(itemDesc);
            }

            const checkIndicator = document.createElement('span');
            checkIndicator.className = 'item-check-indicator';
            checkIndicator.setAttribute('aria-hidden', 'true');
            checkIndicator.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';

            item.appendChild(contentSide);
            item.appendChild(checkIndicator);

            item.addEventListener('click', (e) => {
                e.stopPropagation();
                if (nativeSelect.value !== opt.value) {
                    nativeSelect.value = opt.value;
                    nativeSelect.dispatchEvent(new Event('change', { bubbles: true }));
                }
                syncState();
                closeMenu();
                trigger.focus();
            });

            item.addEventListener('keydown', (e) => {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const next = item.nextElementSibling;
                    if (next && next.classList.contains('dropdown-item')) next.focus();
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const prev = item.previousElementSibling;
                    if (prev && prev.classList.contains('dropdown-item')) {
                        prev.focus();
                    } else {
                        trigger.focus();
                    }
                } else if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    item.click();
                }
            });

            menu.appendChild(item);
        });

        dropdown.appendChild(trigger);
        dropdown.appendChild(menu);
        parentGroup.appendChild(dropdown);

        function openMenu() {
            document.querySelectorAll('.admin-custom-dropdown.open').forEach(d => {
                if (d !== dropdown) {
                    d.classList.remove('open');
                    const t = d.querySelector('.custom-dropdown-trigger');
                    if (t) t.setAttribute('aria-expanded', 'false');
                    const pg = d.closest('.filter-group') || d.closest('.form-group') || d.closest('.detail-priority-wrapper') || d.parentElement;
                    if (pg) pg.classList.remove('has-open-dropdown');
                }
            });
            const fc = dropdown.closest('.filter-container') || dropdown.closest('.adv-audit-filters-grid') || dropdown.closest('.admin-modal-box');
            if (fc) fc.classList.add('has-open-dropdown');
            parentGroup.classList.add('has-open-dropdown');
            dropdown.classList.add('open');
            trigger.setAttribute('aria-expanded', 'true');
        }

        function closeMenu() {
            dropdown.classList.remove('open');
            trigger.setAttribute('aria-expanded', 'false');
            parentGroup.classList.remove('has-open-dropdown');
            const fc = dropdown.closest('.filter-container') || dropdown.closest('.adv-audit-filters-grid') || dropdown.closest('.admin-modal-box');
            if (fc && !fc.querySelector('.admin-custom-dropdown.open')) {
                fc.classList.remove('has-open-dropdown');
            }
        }

        function toggleMenu() {
            if (dropdown.classList.contains('open')) {
                closeMenu();
            } else {
                openMenu();
            }
        }

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleMenu();
        });

        trigger.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!dropdown.classList.contains('open')) {
                    openMenu();
                }
                const firstSelected = menu.querySelector('.dropdown-item.selected') || menu.querySelector('.dropdown-item');
                if (firstSelected) firstSelected.focus();
            }
        });

        function syncState() {
            const currentVal = nativeSelect.value;
            const currentOpt = nativeSelect.selectedOptions[0] || options.find(o => o.value === currentVal) || options[0];
            if (currentOpt) {
                triggerLabel.textContent = currentOpt.textContent;
                trigger.setAttribute('title', currentOpt.textContent);
            }

            if (currentVal && currentVal !== 'all' && currentVal !== 'normal' && currentVal !== 'edare_kol' && currentVal !== 'true') {
                dropdown.classList.add('has-filter');
            } else {
                dropdown.classList.remove('has-filter');
            }

            const items = menu.querySelectorAll('.dropdown-item');
            items.forEach(it => {
                if (it.getAttribute('data-value') === currentVal) {
                    it.classList.add('selected');
                    it.setAttribute('aria-selected', 'true');
                } else {
                    it.classList.remove('selected');
                    it.setAttribute('aria-selected', 'false');
                }
            });
        }

        syncState();

        nativeSelect.addEventListener('change', syncState);
        nativeSelect.addEventListener('sync-custom', syncState);

        const controller = {
            dropdown,
            trigger,
            menu,
            sync: syncState,
            close: closeMenu
        };

        adminCustomSelectControllers.set(selectId, controller);
        return controller;
    }

    function initRadioGroupBase(containerEl, onChange) {
        if (!containerEl) return null;
        const activeIndicator = containerEl.querySelector('.radio-active-indicator');
        const hoverIndicator = containerEl.querySelector('.radio-hover-indicator');
        const items = Array.from(containerEl.querySelectorAll('.radio-item-base'));
        const hiddenValInput = containerEl.querySelector('input[type="hidden"]');
        let currentValue = null;

        function getRelativeRect(el) {
            const cRect = containerEl.getBoundingClientRect();
            const iRect = el.getBoundingClientRect();
            if (iRect.width === 0 && iRect.height === 0) return null;
            return {
                left: iRect.left - cRect.left,
                top: iRect.top - cRect.top,
                width: iRect.width,
                height: iRect.height
            };
        }

        function updateActiveIndicator() {
            if (!activeIndicator) return;
            const activeItem = items.find(i => i.getAttribute('data-value') === currentValue);
            if (!activeItem) {
                activeIndicator.style.opacity = '0';
                return;
            }
            const rect = getRelativeRect(activeItem);
            if (!rect) return;
            activeIndicator.style.width = `${rect.width}px`;
            activeIndicator.style.height = `${rect.height}px`;
            activeIndicator.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
            activeIndicator.style.opacity = '1';
        }

        function updateHoverIndicator(targetItem) {
            if (!hoverIndicator) return;
            if (!targetItem) {
                hoverIndicator.style.opacity = '0';
                return;
            }
            const rect = getRelativeRect(targetItem);
            if (!rect) return;
            hoverIndicator.style.width = `${rect.width}px`;
            hoverIndicator.style.height = `${rect.height}px`;
            hoverIndicator.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
            hoverIndicator.style.opacity = '1';
        }

        function setValue(val, emitChange = false) {
            currentValue = String(val);
            if (hiddenValInput) hiddenValInput.value = currentValue;
            items.forEach(item => {
                const isSelected = item.getAttribute('data-value') === currentValue;
                item.setAttribute('aria-checked', isSelected ? 'true' : 'false');
                item.tabIndex = isSelected ? 0 : -1;
            });
            requestAnimationFrame(updateActiveIndicator);
            if (emitChange && typeof onChange === 'function') {
                onChange(currentValue);
            }
        }

        items.forEach((item, idx) => {
            item.addEventListener('mouseenter', () => {
                updateHoverIndicator(item);
            });

            item.addEventListener('mousedown', (e) => {
                e.preventDefault();
                item.focus();
            });

            item.addEventListener('click', (e) => {
                e.preventDefault();
                const val = item.getAttribute('data-value');
                setValue(val, true);
            });

            item.addEventListener('keydown', (e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setValue(item.getAttribute('data-value'), true);
                } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    const next = (idx + 1) % items.length;
                    items[next].focus();
                    setValue(items[next].getAttribute('data-value'), true);
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    const prev = (idx - 1 + items.length) % items.length;
                    items[prev].focus();
                    setValue(items[prev].getAttribute('data-value'), true);
                }
            });
        });

        containerEl.addEventListener('mouseleave', () => {
            updateHoverIndicator(null);
        });

        window.addEventListener('resize', () => {
            updateActiveIndicator();
        });

        const activeInitially = items.find(i => i.getAttribute('aria-checked') === 'true') || items[0];
        if (activeInitially) {
            setValue(activeInitially.getAttribute('data-value'), false);
        }

        return {
            setValue,
            getValue: () => currentValue,
            refresh: () => {
                updateActiveIndicator();
                setTimeout(updateActiveIndicator, 50);
                setTimeout(updateActiveIndicator, 150);
            }
        };
    }

    function initAdminCustomFilters() {
        ['filter-type', 'filter-read-status', 'filter-priority', 'filter-report-type', 'detail-priority-select', 'audit-filter-action', 'audit-filter-user', 'new_role', 'edit_role'].forEach(id => {
            if (document.getElementById(id)) {
                initAdminCustomSelect(id, ADMIN_FILTER_DESCRIPTIONS[id]);
            }
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.admin-custom-dropdown')) {
                document.querySelectorAll('.admin-custom-dropdown.open').forEach(d => {
                    d.classList.remove('open');
                    const t = d.querySelector('.custom-dropdown-trigger');
                    if (t) t.setAttribute('aria-expanded', 'false');
                    const pg = d.closest('.filter-group') || d.closest('.form-group') || d.closest('.detail-priority-wrapper') || d.parentElement;
                    if (pg) pg.classList.remove('has-open-dropdown');
                });
                document.querySelectorAll('.has-open-dropdown').forEach(el => {
                    if (!el.querySelector('.admin-custom-dropdown.open')) {
                        el.classList.remove('has-open-dropdown');
                    }
                });
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const openDropdown = document.querySelector('.admin-custom-dropdown.open');
                if (openDropdown) {
                    openDropdown.classList.remove('open');
                    const t = openDropdown.querySelector('.custom-dropdown-trigger');
                    if (t) {
                        t.setAttribute('aria-expanded', 'false');
                        t.focus();
                    }
                    document.querySelectorAll('.has-open-dropdown').forEach(el => {
                        el.classList.remove('has-open-dropdown');
                    });
                }
            }
        });
    }

    function updateTableHeadersFromFilters() {
        Object.entries(CATEGORICAL_CONFIG).forEach(([colKey, conf]) => {
            const th = document.getElementById(`th-${colKey}`);
            if (!th) return;
            const selectEl = document.getElementById(conf.selectId);
            const val = (selectEl && selectEl.value) ? selectEl.value : 'all';
            const titleEl = th.querySelector('.th-title');
            const iconEl = th.querySelector('.th-sort-icon');

            if (!val || val === 'all') {
                if (titleEl) titleEl.textContent = conf.defaultTitle;
                if (iconEl) iconEl.innerHTML = '';
                th.classList.remove('is-filtered');
            } else {
                const label = conf.labels[val] || val;
                if (titleEl) titleEl.textContent = `${conf.prefix}${label}`;
                if (iconEl) {
                    iconEl.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="th-chevron-icon"><polyline points="6 9 12 15 18 9"/></svg>';
                }
                th.classList.add('is-filtered');
            }
        });

        const dateTh = document.getElementById('th-date');
        if (dateTh) {
            const dateIcon = dateTh.querySelector('.th-sort-icon');
            if (dateIcon) {
                if (currentSortDateDirection === 'asc') {
                    dateIcon.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="th-chevron-icon"><polyline points="18 15 12 9 6 15"/></svg>';
                    dateTh.classList.add('is-sorted');
                    dateTh.setAttribute('data-tooltip', 'مرتب‌سازی: قدیمی‌ترین به جدیدترین (کلیک جهت تغییر به جدیدترین)');
                } else {
                    dateIcon.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="th-chevron-icon"><polyline points="6 9 12 15 18 9"/></svg>';
                    dateTh.classList.add('is-sorted');
                    dateTh.setAttribute('data-tooltip', 'مرتب‌سازی: جدیدترین به قدیمی‌ترین (کلیک جهت تغییر به قدیمی‌ترین)');
                }
            }
        }
        syncAllAdminCustomSelects();
    }

    function initTableHeadersInteractions() {
        Object.entries(CATEGORICAL_CONFIG).forEach(([colKey, conf]) => {
            const th = document.getElementById(`th-${colKey}`);
            if (!th) return;

            const handleCycle = () => {
                const selectEl = document.getElementById(conf.selectId);
                if (!selectEl) return;
                const currentVal = selectEl.value || 'all';
                const cycle = conf.cycle;
                let idx = cycle.indexOf(currentVal);
                if (idx === -1) {
                    if (currentVal === 'مالی') idx = cycle.indexOf('تخلفات مالی');
                    else if (currentVal === 'امنیتی') idx = cycle.indexOf('مسائل امنیتی');
                    else idx = 0;
                }
                const nextVal = cycle[(idx + 1) % cycle.length];
                selectEl.value = nextVal;
                applyFilters(true);
                updateTableHeadersFromFilters();
            };

            th.addEventListener('click', handleCycle);
            th.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCycle();
                }
            });
        });

        const dateTh = document.getElementById('th-date');
        if (dateTh) {
            const handleDateSort = () => {
                currentSortDateDirection = currentSortDateDirection === 'desc' ? 'asc' : 'desc';
                applyFilters(true);
                updateTableHeadersFromFilters();
            };
            dateTh.addEventListener('click', handleDateSort);
            dateTh.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleDateSort();
                }
            });
        }
    }

    function debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }

    function initActionSearchBar() {
        const wrapper = document.getElementById('actionSearchWrapper');
        const input = document.getElementById('search-tracking');
        const dropdown = document.getElementById('actionSearchDropdown');
        const list = document.getElementById('actionSearchList');
        const titleEl = document.getElementById('actionSearchDropdownTitle');
        const countEl = document.getElementById('actionSearchCount');
        const iconSearch = document.getElementById('actionIconSearch');
        const iconSend = document.getElementById('actionIconSend');
        const iconBox = document.getElementById('searchIconBox');
        const kbdBadge = document.getElementById('searchKbdBadge');
        const toggleBtn = document.getElementById('expandableSearchToggle');
        const clearBtn = document.getElementById('expandableSearchClear');
        const iconSearchToggle = toggleBtn ? toggleBtn.querySelector('.icon-search') : null;
        const iconCloseToggle = toggleBtn ? toggleBtn.querySelector('.icon-close') : null;

        if (!wrapper || !input || !dropdown || !list) return;

        let activeIndex = -1;
        let currentItems = [];

        function openSearch() {
            wrapper.classList.add('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.add('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.remove('d-none');
            if (toggleBtn) {
                toggleBtn.setAttribute('aria-label', 'بستن جستجو');
                toggleBtn.setAttribute('data-tooltip', 'بستن جستجو (Esc)');
            }
            if (input.value.trim().length > 0 && clearBtn) {
                clearBtn.classList.remove('d-none');
            }
            setTimeout(() => {
                input.focus();
            }, 60);
        }

        function closeSearch(clearValue = true) {
            if (clearValue && input.value) {
                input.value = '';
                if (typeof applyFilters === 'function') {
                    applyFilters(true);
                }
            }
            wrapper.classList.remove('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.remove('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.add('d-none');
            if (toggleBtn) {
                toggleBtn.setAttribute('aria-label', 'جستجو');
                toggleBtn.setAttribute('data-tooltip', 'جستجو در گزارش‌ها (Ctrl+K)');
            }
            if (clearBtn) clearBtn.classList.add('d-none');
            if (kbdBadge) kbdBadge.style.opacity = '1';
            closeDropdown();
            input.blur();
        }

        if (toggleBtn) {
            toggleBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (wrapper.classList.contains('is-open')) {
                    if (input.value.trim().length > 0) {
                        closeSearch(true);
                    } else {
                        closeSearch(false);
                    }
                } else {
                    openSearch();
                    openDropdown();
                }
            });
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                input.value = '';
                clearBtn.classList.add('d-none');
                if (kbdBadge) kbdBadge.style.opacity = '1';
                input.focus();
                computeAndRender();
                if (typeof applyFilters === 'function') {
                    applyFilters(true);
                }
            });
        }

        const defaultActions = [
            {
                id: 'act-unread',
                title: 'گزارش‌های بررسی‌نشده',
                desc: 'فیلتر موارد جدید و نیازمند بررسی در کارتابل',
                tag: 'کارتابل',
                short: 'Ctrl+1',
                iconBoxClass: 'action-icon-amber',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg>',
                run: () => {
                    if (filterReadStatus) filterReadStatus.value = 'unread';
                    applyFilters(true);
                    updateTableHeadersFromFilters();
                }
            },
            {
                id: 'act-critical',
                title: 'اولویت آنی و فوری',
                desc: 'فیلتر موارد بسیار مهم با فوریت بالا',
                tag: 'اولویت',
                short: 'Ctrl+2',
                iconBoxClass: 'action-icon-rose',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>',
                run: () => {
                    if (filterPriority) filterPriority.value = 'critical';
                    applyFilters(true);
                    updateTableHeadersFromFilters();
                }
            },
            {
                id: 'act-export',
                title: 'دریافت خروجی اکسل و CSV',
                desc: 'دانلود پرونده گزارش‌های کارتابل جاری',
                tag: 'عملیات',
                short: 'Ctrl+E',
                iconBoxClass: 'action-icon-emerald',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>',
                run: () => {
                    if (btnExportCSV) btnExportCSV.click();
                }
            },
            {
                id: 'act-analytics',
                title: 'آمار و تحلیل داده‌ها',
                desc: 'مشاهده شاخص‌ها و تحلیل فراوانی گزارش‌ها',
                tag: 'ناوبری',
                short: 'Ctrl+A',
                iconBoxClass: 'action-icon-blue',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>',
                run: () => {
                    document.getElementById('tab-btn-analytics')?.click();
                }
            },
            {
                id: 'act-2fa',
                title: 'احراز هویت دومرحله‌ای (۲FA)',
                desc: 'مدیریت و پیکربندی امنیت ورود دو عاملی',
                tag: 'امنیت',
                short: 'Ctrl+S',
                iconBoxClass: 'action-icon-cyan',
                iconSvg: '<svg viewBox="0 0 31.694 31.694" width="16" height="16" fill="currentColor"><path d="M23.112,9.35c-4.473,2.742-7.697,6.205-9.006,7.744l-3.361-2.633c-0.089-0.064-1.934,1.574-1.885,1.625l6.121,6.223 c0.045,0.051,0.107,0.074,0.174,0.074c0.012,0,0.031,0,0.047-0.004c0.08-0.018,0.148-0.072,0.178-0.152 c0.986-2.521,4.242-7.799,8.4-11.627c0.074-0.07,0.1-0.18,0.059-0.275C23.838,10.324,23.174,9.312,23.112,9.35z"/><path d="M27.126,3.842c-9.268,0-10.836-3.518-10.85-3.551C16.208,0.119,16.04,0.004,15.85,0c0,0-0.004,0-0.008,0 c-0.184,0-0.354,0.115-0.428,0.283C15.403,0.32,13.801,3.842,4.568,3.842c-0.258,0-0.462,0.209-0.462,0.461v15.764 c0,6.453,11.084,11.383,11.553,11.59c0.062,0.027,0.121,0.037,0.188,0.037c0.061,0,0.127-0.01,0.186-0.037 c0.473-0.207,11.555-5.137,11.555-11.59V4.303C27.586,4.051,27.381,3.842,27.126,3.842z M25.038,19.15 c0,5.049-8.678,8.912-9.047,9.072c-0.045,0.023-0.098,0.031-0.145,0.031c-0.051,0-0.098-0.008-0.146-0.031 c-0.365-0.16-9.046-4.023-9.046-9.072V6.811c0-0.199,0.161-0.363,0.362-0.363c7.229,0,8.482-2.756,8.494-2.783 c0.057-0.133,0.189-0.223,0.334-0.223c0.002,0,0.006,0,0.006,0c0.148,0.002,0.279,0.092,0.332,0.229 c0.012,0.025,1.24,2.777,8.494,2.777c0.201,0,0.361,0.164,0.361,0.363L25.038,19.15L25.038,19.15z"/></svg>',
                run: () => {
                    document.getElementById('btnOpen2FAModal')?.click();
                }
            },
            {
                id: 'act-shortcuts',
                title: 'راهنمای کلیدهای میانبر',
                desc: 'مشاهده کلیدهای دسترسی سریع کیبورد',
                tag: 'راهنما',
                short: '?',
                iconBoxClass: 'action-icon-purple',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
                run: () => {
                    openShortcutsModal();
                }
            },
            {
                id: 'act-clear',
                title: 'بازنشانی فیلترها',
                desc: 'حذف تمامی فیلترها و نمایش کلیه گزارش‌ها',
                tag: 'بازنشانی',
                short: 'ESC',
                iconBoxClass: 'action-icon-blue',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>',
                run: () => {
                    if (clearFiltersBtn) clearFiltersBtn.click();
                }
            }
        ];

        function normalizeQuery(str) {
            if (!str) return '';
            const fa2en = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
            const ar2en = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
            return String(str).replace(/[۰-۹]/g, c => fa2en[c]).replace(/[٠-٩]/g, c => ar2en[c]).toLowerCase().trim();
        }

        function renderItems(items, title) {
            currentItems = items;
            activeIndex = -1;
            list.innerHTML = '';
            if (titleEl) titleEl.textContent = title;
            if (countEl) countEl.textContent = toPersianDigits(items.length);

            if (items.length === 0) {
                const emptyDiv = document.createElement('div');
                emptyDiv.className = 'action-search-empty';
                emptyDiv.innerHTML = '<svg class="action-empty-icon" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg><span>موردی برای نمایش یافت نشد</span>';
                list.appendChild(emptyDiv);
                return;
            }

            items.forEach((item, idx) => {
                const row = document.createElement('div');
                row.className = 'action-search-item';
                row.setAttribute('role', 'option');
                row.setAttribute('id', `action-item-${idx}`);
                row.dataset.index = String(idx);

                const mainCol = document.createElement('div');
                mainCol.className = 'action-search-item-main';

                const iconBox = document.createElement('span');
                iconBox.className = `action-item-icon-box ${item.iconBoxClass || 'action-icon-blue'}`;
                iconBox.innerHTML = item.iconSvg || '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle></svg>';

                const texts = document.createElement('div');
                texts.className = 'action-item-texts';

                const title = document.createElement('span');
                title.className = 'action-item-title';
                title.textContent = item.title;

                const desc = document.createElement('span');
                desc.className = 'action-item-desc';
                desc.textContent = item.desc;

                texts.appendChild(title);
                texts.appendChild(desc);
                mainCol.appendChild(iconBox);
                mainCol.appendChild(texts);

                const meta = document.createElement('div');
                meta.className = 'action-item-meta';

                if (item.short) {
                    const kbd = document.createElement('kbd');
                    kbd.className = 'action-kbd-shortcut';
                    kbd.textContent = item.short;
                    meta.appendChild(kbd);
                }

                if (item.tag) {
                    const tag = document.createElement('span');
                    tag.className = 'action-end-tag';
                    tag.textContent = item.tag;
                    meta.appendChild(tag);
                }

                row.appendChild(mainCol);
                row.appendChild(meta);

                row.addEventListener('click', (e) => {
                    e.stopPropagation();
                    executeItem(item);
                });

                list.appendChild(row);
            });
        }

        function updateSelection() {
            const rows = list.querySelectorAll('.action-search-item');
            rows.forEach((r, idx) => {
                if (idx === activeIndex) {
                    r.classList.add('is-selected');
                    r.scrollIntoView({ block: 'nearest' });
                    input.setAttribute('aria-activedescendant', r.id);
                } else {
                    r.classList.remove('is-selected');
                }
            });
            if (activeIndex === -1) {
                input.removeAttribute('aria-activedescendant');
            }
        }

        function executeItem(item) {
            closeDropdown();
            if (typeof item.run === 'function') {
                item.run();
            }
        }

        function openDropdown() {
            dropdown.style.display = 'block';
            input.setAttribute('aria-expanded', 'true');
            computeAndRender();
        }

        function closeDropdown() {
            dropdown.style.display = 'none';
            input.setAttribute('aria-expanded', 'false');
            activeIndex = -1;
            updateSelection();
        }

        function computeAndRender() {
            const rawVal = input.value || '';
            const q = normalizeQuery(rawVal);

            if (rawVal.trim().length > 0) {
                if (iconSearch) iconSearch.classList.add('d-none');
                if (iconSend) iconSend.classList.remove('d-none');
                if (iconBox) iconBox.classList.add('is-active');
                if (kbdBadge) kbdBadge.style.opacity = '0';
                if (clearBtn) clearBtn.classList.remove('d-none');
            } else {
                if (iconSearch) iconSearch.classList.remove('d-none');
                if (iconSend) iconSend.classList.add('d-none');
                if (iconBox) iconBox.classList.remove('is-active');
                if (kbdBadge) kbdBadge.style.opacity = '1';
                if (clearBtn) clearBtn.classList.add('d-none');
            }

            if (!q) {
                renderItems(defaultActions, 'دستورات و پیشنهادات سریع');
                return;
            }

            const matchedActions = defaultActions.filter(act => {
                const normTitle = normalizeQuery(act.title);
                const normDesc = normalizeQuery(act.desc);
                return normTitle.includes(q) || normDesc.includes(q);
            });

            const matchedReports = [];
            if (Array.isArray(allReports)) {
                for (let i = 0; i < allReports.length; i++) {
                    const r = allReports[i];
                    if (!r) continue;
                    const rTracking = normalizeQuery(r.tracking_code || r.id || '');
                    const rSubject = normalizeQuery(r.subject || '');
                    const rType = normalizeQuery(r.type || r.category || '');
                    const rMsg = normalizeQuery(r.message_text || '');

                    if (rTracking.includes(q) || rSubject.includes(q) || rType.includes(q) || rMsg.includes(q)) {
                        const priClass = r.priority === 'critical' ? 'action-icon-rose' : (r.priority === 'urgent' ? 'action-icon-amber' : 'action-icon-blue');
                        const priTag = r.priority === 'critical' ? 'آنی' : (r.priority === 'urgent' ? 'فوری' : 'عادی');
                        matchedReports.push({
                            id: `rep-${r.id}`,
                            title: `کد پیگیری: ${toPersianDigits(r.tracking_code || r.id)}`,
                            desc: `${r.subject || 'بدون موضوع'} · ${r.type || 'گزارش'}`,
                            tag: priTag,
                            short: 'نمایش',
                            iconBoxClass: priClass,
                            iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>',
                            run: () => {
                                viewReport(r.id);
                            }
                        });
                        if (matchedReports.length >= 6) break;
                    }
                }
            }

            const combined = [...matchedActions, ...matchedReports];
            renderItems(combined, `یافته‌ها برای «${rawVal.trim()}»`);
        }

        input.addEventListener('focus', () => {
            if (!wrapper.classList.contains('is-open')) openSearch();
            openDropdown();
        });

        input.addEventListener('click', () => {
            if (!wrapper.classList.contains('is-open')) openSearch();
            if (dropdown.style.display === 'none') openDropdown();
        });

        input.addEventListener('input', () => {
            computeAndRender();
        });

        input.addEventListener('keydown', (e) => {
            if (dropdown.style.display !== 'none' && currentItems.length > 0) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    activeIndex = (activeIndex + 1) % currentItems.length;
                    updateSelection();
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    activeIndex = (activeIndex - 1 + currentItems.length) % currentItems.length;
                    updateSelection();
                    return;
                }
                if (e.key === 'Enter') {
                    if (activeIndex >= 0 && activeIndex < currentItems.length) {
                        e.preventDefault();
                        executeItem(currentItems[activeIndex]);
                        return;
                    }
                    closeDropdown();
                    return;
                }
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                closeDropdown();
                if (input.value.trim() !== '') {
                    input.value = '';
                    if (typeof applyFilters === 'function') applyFilters(true);
                }
                closeSearch(false);
            }
        });

        document.addEventListener('click', (e) => {
            if (!wrapper.contains(e.target)) {
                closeDropdown();
                if (wrapper.classList.contains('is-open') && input.value.trim() === '') {
                    closeSearch(false);
                }
            }
        });

        if (input.value.trim().length > 0) {
            wrapper.classList.add('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.add('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.remove('d-none');
            if (clearBtn) clearBtn.classList.remove('d-none');
            if (kbdBadge) kbdBadge.style.opacity = '0';
        }
    }

    if (searchTracking) {
        searchTracking.addEventListener('input', debounce(() => {
            requestAnimationFrame(() => applyFilters(true));
        }, 300));
    }
    if (filterType) filterType.addEventListener('change', () => { applyFilters(true); updateTableHeadersFromFilters(); });
    if (filterPriority) filterPriority.addEventListener('change', () => { applyFilters(true); updateTableHeadersFromFilters(); });
    if (filterReportType) filterReportType.addEventListener('change', () => { applyFilters(true); updateTableHeadersFromFilters(); });
    if (filterMonth) filterMonth.addEventListener('change', () => { applyFilters(true); updateTableHeadersFromFilters(); });
    if (filterReadStatus) filterReadStatus.addEventListener('change', () => { applyFilters(true); updateTableHeadersFromFilters(); });

    initAdminCustomFilters();
    initTableHeadersInteractions();
    updateTableHeadersFromFilters();
    initActionSearchBar();
    const PWD_COMMON_PATTERNS = /^(?:password|passw0rd|qwerty|letmein|welcome|admin|iloveyou|monkey|dragon|abc123|111111|123123|123456)/i;
    const PWD_RUN_PATTERNS = /(.)\1{3,}/;
    const PWD_RUN_UP_PATTERNS = /(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|defg|qwer|wert|erty|asdf)/i;
    const PWD_SYMBOL_PATTERN = /[!-/:-@[-`{-~]/;
    const PWD_STRENGTH_LABELS = ['تعیین نشده', 'بسیار ضعیف', 'ضعیف', 'خوب', 'بسیار قوی و امن'];

    function evaluatePasswordStrength(val) {
        if (!val || val.length === 0) {
            return {
                score: 0,
                tone: 'none',
                label: PWD_STRENGTH_LABELS[0],
                guessable: false,
                rules: { length: false, case: false, digit: false, symbol: false }
            };
        }

        const rules = {
            length: val.length >= 12,
            case: /[a-z]/.test(val) && /[A-Z]/.test(val),
            digit: /\d/.test(val),
            symbol: PWD_SYMBOL_PATTERN.test(val)
        };

        const passed = (rules.length ? 1 : 0) + (rules.case ? 1 : 0) + (rules.digit ? 1 : 0) + (rules.symbol ? 1 : 0);
        const guessable = PWD_COMMON_PATTERNS.test(val) || PWD_RUN_PATTERNS.test(val) || PWD_RUN_UP_PATTERNS.test(val);

        let score = guessable ? 1 : Math.min(4, Math.max(1, passed));
        let tone = 'none';
        if (score === 1) tone = 'danger';
        else if (score === 2) tone = 'caution';
        else if (score === 3) tone = 'good';
        else if (score === 4) tone = 'safe';

        return {
            score,
            tone,
            label: PWD_STRENGTH_LABELS[score],
            guessable,
            rules
        };
    }

    function updatePasswordStrengthWidget(widgetEl, val) {
        if (!widgetEl) return;
        const res = evaluatePasswordStrength(val);

        widgetEl.classList.remove('tone-none', 'tone-danger', 'tone-caution', 'tone-good', 'tone-safe');
        widgetEl.classList.add(`tone-${res.tone}`);

        const bars = widgetEl.querySelectorAll('.pwd-meter-fill');
        bars.forEach((bar, idx) => {
            bar.style.transform = idx < res.score ? 'scaleX(1)' : 'scaleX(0)';
        });

        const meterContainer = widgetEl.querySelector('.pwd-meter-bars');
        if (meterContainer) {
            meterContainer.setAttribute('aria-valuenow', String(res.score));
            meterContainer.setAttribute('aria-valuetext', res.label);
        }

        const labelEl = widgetEl.querySelector('.pwd-meter-label');
        if (labelEl) {
            labelEl.textContent = val.length === 0 ? 'الزامات امنیتی کلمه عبور' : res.label;
        }

        const warningEl = widgetEl.querySelector('.pwd-meter-warning');
        if (warningEl) {
            warningEl.classList.toggle('d-none', !res.guessable);
        }

        const ruleItems = widgetEl.querySelectorAll('.pwd-rule-item');
        ruleItems.forEach(item => {
            const ruleName = item.getAttribute('data-rule');
            const isMet = Boolean(res.rules[ruleName]);
            item.classList.toggle('met', isMet);
        });
    }

    function initPasswordStrengthIndicators() {
        const widgets = document.querySelectorAll('.pwd-strength-widget');
        widgets.forEach(widget => {
            const targetId = widget.getAttribute('data-target');
            if (!targetId) return;
            const input = document.getElementById(targetId);
            if (!input) return;

            input.addEventListener('input', () => {
                updatePasswordStrengthWidget(widget, input.value);
            });

            updatePasswordStrengthWidget(widget, input.value || '');
        });
    }

    function resetPasswordStrengthWidgets(container) {
        const scope = container || document;
        scope.querySelectorAll('.pwd-strength-widget').forEach(widget => {
            const targetId = widget.getAttribute('data-target');
            const input = targetId ? document.getElementById(targetId) : null;
            updatePasswordStrengthWidget(widget, input ? input.value : '');
        });
    }

    initPasswordStrengthIndicators();

    function mountRefreshButton(id, loader, errorMessage = 'خطا در بروزرسانی اطلاعات. ارتباط با سرور برقرار نشد.') {
        const button = document.getElementById(id);
        if (!button || !window.AdminRefreshButton) return;
        window.AdminRefreshButton.mount(button, async () => {
            try {
                const ok = await loader();
                if (ok === false) throw new Error('refresh failed');
            } catch (err) {
                if (errorMessage && currentAdmin) showToast(errorMessage, 3200, 'error');
                throw err;
            }
        });
    }

    mountRefreshButton('refreshReportsBtn', async () => {
        const ok = await fetchReports(true);
        if (ok === false) return false;
        showToast('لیست گزارش‌ها بروزرسانی شد', 2500, 'success');
        return true;
    });

    if (clearFiltersBtn) {
        clearFiltersBtn.addEventListener('click', () => {
            if (searchTracking) {
                searchTracking.value = '';
                const clearBtn = document.getElementById('expandableSearchClear');
                if (clearBtn) clearBtn.classList.add('d-none');
                const actionWrap = document.getElementById('actionSearchWrapper');
                if (actionWrap) {
                    actionWrap.classList.remove('is-open');
                    const toggleBtn = document.getElementById('expandableSearchToggle');
                    const iconS = toggleBtn ? toggleBtn.querySelector('.icon-search') : null;
                    const iconC = toggleBtn ? toggleBtn.querySelector('.icon-close') : null;
                    if (iconS) iconS.classList.remove('d-none');
                    if (iconC) iconC.classList.add('d-none');
                    if (toggleBtn) {
                        toggleBtn.setAttribute('aria-label', 'جستجو');
                        toggleBtn.setAttribute('data-tooltip', 'جستجو در گزارش‌ها (Ctrl+K)');
                    }
                }
            }
            if (filterType) filterType.value = 'all';
            if (filterPriority) filterPriority.value = 'all';
            if (filterReportType) filterReportType.value = 'all';
            if (filterMonth) filterMonth.value = 'all';
            if (filterReadStatus) filterReadStatus.value = 'all';
            currentSortDateDirection = 'desc';
            updateTableHeadersFromFilters();
            if (typeof window.resetShamsiDateRangePicker === 'function') {
                window.resetShamsiDateRangePicker();
            } else {
                applyFilters(true);
            }
        });
    }

    let activeShamsiDateRange = null;

    function toPersianDigits(n) {
        const f = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
        return String(n).replace(/[0-9]/g, w => f[+w]);
    }

    function padZero(n) {
        return n < 10 ? '۰' + toPersianDigits(n) : toPersianDigits(n);
    }

    function jalaliToGregorian(jy, jm, jd) {
        jy += 1595;
        let days = -355668 + (365 * jy) + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
        let gy = 400 * Math.floor(days / 146097);
        days %= 146097;
        if (days > 36524) {
            gy += 100 * Math.floor(--days / 36524);
            days %= 36524;
            if (days >= 365) days++;
        }
        gy += 4 * Math.floor(days / 1461);
        days %= 1461;
        if (days > 365) {
            gy += Math.floor((days - 1) / 365);
            days = (days - 1) % 365;
        }
        const salA = [0, 31, ((gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        let gm = 0;
        while (gm < 13 && days >= salA[gm]) {
            days -= salA[gm];
            gm++;
        }
        return { gy, gm, gd: days + 1 };
    }

    function gregorianToJalali(gy, gm, gd) {
        const gD_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
        let gy2 = (gm > 2) ? (gy + 1) : gy;
        let days = 355666 + (365 * gy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + gD_m[gm - 1];
        let jy = -1595 + (33 * Math.floor(days / 12053));
        days %= 12053;
        jy += 4 * Math.floor(days / 1461);
        days %= 1461;
        if (days > 365) {
            jy += Math.floor((days - 1) / 365);
            days = (days - 1) % 365;
        }
        let jm = (days < 186) ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
        let jd = 1 + ((days < 186) ? (days % 31) : ((days - 186) % 30));
        return { jy, jm, jd };
    }

    function getJalaliMonthDays(jy, jm) {
        if (jm <= 6) return 31;
        if (jm <= 11) return 30;
        const g = jalaliToGregorian(jy, 12, 30);
        const j = gregorianToJalali(g.gy, g.gm, g.gd);
        return (j.jm === 12 && j.jd === 30) ? 30 : 29;
    }

    function getJalaliDayStartMs(jy, jm, jd) {
        const g = jalaliToGregorian(jy, jm, jd);
        return new Date(g.gy, g.gm - 1, g.gd, 0, 0, 0, 0).getTime();
    }

    function getJalaliDayEndMs(jy, jm, jd) {
        const g = jalaliToGregorian(jy, jm, jd);
        return new Date(g.gy, g.gm - 1, g.gd, 23, 59, 59, 999).getTime();
    }

    function createShamsiDateRangePicker(options) {
        const trigger = document.getElementById(options.triggerId);
        const popover = document.getElementById(options.popoverId);
        const wrapper = document.getElementById(options.wrapperId);
        const filterContainer = options.filterContainerId ? document.getElementById(options.filterContainerId) : (trigger ? trigger.closest('.filter-container') : null);
        const textSpan = document.getElementById(options.textSpanId);
        const clearBtn = document.getElementById(options.clearBtnId);
        const prevBtn = document.getElementById(options.prevBtnId);
        const nextBtn = document.getElementById(options.nextBtnId);
        const titleEl = document.getElementById(options.titleElId);
        const gridEl = document.getElementById(options.gridElId);
        const resetBtn = document.getElementById(options.resetBtnId);
        const confirmBtn = document.getElementById(options.confirmBtnId);
        const presetChips = wrapper ? wrapper.querySelectorAll('.preset-chip') : [];

        if (!trigger || !popover || !gridEl) return null;

        const JALALI_MONTH_NAMES = [
            'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
            'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'
        ];

        const todayDate = getServerNow();
        const computedTodayKey = getJalaliDateKeyFromDate(todayDate);
        const fallbackTodayJ = gregorianToJalali(todayDate.getFullYear(), todayDate.getMonth() + 1, todayDate.getDate());
        const todayJy = computedTodayKey ? Math.floor(computedTodayKey / 10000) : fallbackTodayJ.jy;
        const todayJm = computedTodayKey ? Math.floor((computedTodayKey % 10000) / 100) : fallbackTodayJ.jm;
        const todayJd = computedTodayKey ? (computedTodayKey % 100) : fallbackTodayJ.jd;
        const todayKey = (todayJy * 10000) + (todayJm * 100) + todayJd;
        const todayJ = { jy: todayJy, jm: todayJm, jd: todayJd, key: todayKey };

        let currentViewJy = todayJ.jy;
        let currentViewJm = todayJ.jm;
        let pickingState = false;
        let tempStart = null;
        let tempEnd = null;
        let hoveredDay = null;

        function renderCalendar() {
            if (!titleEl || !gridEl) return;
            titleEl.textContent = JALALI_MONTH_NAMES[currentViewJm - 1] + ' ' + toPersianDigits(currentViewJy);
            gridEl.innerHTML = '';

            const daysInMonth = getJalaliMonthDays(currentViewJy, currentViewJm);
            const firstDayG = jalaliToGregorian(currentViewJy, currentViewJm, 1);
            const firstDayObj = new Date(firstDayG.gy, firstDayG.gm - 1, firstDayG.gd);
            const startWeekday = (firstDayObj.getDay() + 1) % 7;

            const prevMonth = currentViewJm === 1 ? 12 : currentViewJm - 1;
            const prevYear = currentViewJm === 1 ? currentViewJy - 1 : currentViewJy;
            const prevMonthDays = getJalaliMonthDays(prevYear, prevMonth);

            for (let i = startWeekday - 1; i >= 0; i--) {
                const dayNum = prevMonthDays - i;
                const cell = document.createElement('div');
                cell.className = 'cal-day-cell outside';
                cell.textContent = toPersianDigits(dayNum);
                cell.addEventListener('click', (e) => {
                    e.stopPropagation();
                    currentViewJm = prevMonth;
                    currentViewJy = prevYear;
                    renderCalendar();
                });
                gridEl.appendChild(cell);
            }

            const startKey = tempStart ? tempStart.key : null;
            let endKey = tempEnd ? tempEnd.key : null;
            if (pickingState && tempStart && hoveredDay) {
                endKey = hoveredDay.key >= tempStart.key ? hoveredDay.key : null;
            }

            let rangeMinKey = null;
            let rangeMaxKey = null;
            if (startKey && endKey) {
                rangeMinKey = Math.min(startKey, endKey);
                rangeMaxKey = Math.max(startKey, endKey);
            } else if (startKey) {
                rangeMinKey = startKey;
                rangeMaxKey = tempStart.key;
            }

            for (let d = 1; d <= daysInMonth; d++) {
                const cell = document.createElement('div');
                cell.className = 'cal-day-cell';
                cell.textContent = toPersianDigits(d);

                const cellKey = (currentViewJy * 10000) + (currentViewJm * 100) + d;

                if (cellKey === todayJ.key) {
                    cell.classList.add('today');
                }

                if (rangeMinKey !== null && rangeMaxKey !== null) {
                    if (cellKey === rangeMinKey && cellKey === rangeMaxKey) {
                        cell.classList.add('range-single');
                    } else if (cellKey === rangeMinKey) {
                        cell.classList.add('range-start');
                    } else if (cellKey === rangeMaxKey) {
                        cell.classList.add('range-end');
                    } else if (cellKey > rangeMinKey && cellKey < rangeMaxKey) {
                        cell.classList.add('range-middle');
                    }
                }

                cell.addEventListener('mouseenter', () => {
                    if (pickingState && tempStart) {
                        hoveredDay = {
                            jy: currentViewJy,
                            jm: currentViewJm,
                            jd: d,
                            key: cellKey
                        };
                        renderCalendarHighlights();
                    }
                });

                cell.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (!pickingState || !tempStart) {
                        tempStart = {
                            jy: currentViewJy,
                            jm: currentViewJm,
                            jd: d,
                            key: cellKey
                        };
                        tempEnd = null;
                        pickingState = true;
                        hoveredDay = null;
                        if (textSpan) {
                            textSpan.textContent = toPersianDigits(tempStart.jy) + '/' + padZero(tempStart.jm) + '/' + padZero(tempStart.jd) + ' تا ...';
                            textSpan.classList.add('has-range');
                        }
                        if (clearBtn) clearBtn.style.display = 'inline-flex';
                        renderCalendar();
                    } else {
                        const secondDay = {
                            jy: currentViewJy,
                            jm: currentViewJm,
                            jd: d,
                            key: cellKey
                        };
                        if (secondDay.key < tempStart.key) {
                            showToast('تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد', 3000, 'warning');
                            return;
                        }
                        tempEnd = secondDay;
                        pickingState = false;
                        hoveredDay = null;
                        commitDateRange();
                    }
                });

                cell.addEventListener('dblclick', (e) => {
                    e.stopPropagation();
                    const clickedDay = {
                        jy: currentViewJy,
                        jm: currentViewJm,
                        jd: d,
                        key: cellKey
                    };
                    if (pickingState && tempStart) {
                        if (clickedDay.key < tempStart.key) {
                            showToast('تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد', 3000, 'warning');
                            return;
                        }
                        tempEnd = clickedDay;
                    } else {
                        tempStart = clickedDay;
                        tempEnd = clickedDay;
                    }
                    pickingState = false;
                    hoveredDay = null;
                    commitDateRange();
                    closePopover();
                });

                gridEl.appendChild(cell);
            }

            const totalRendered = startWeekday + daysInMonth;
            const remaining = (7 - (totalRendered % 7)) % 7;
            const nextMonth = currentViewJm === 12 ? 1 : currentViewJm + 1;
            const nextYear = currentViewJm === 12 ? currentViewJy + 1 : currentViewJy;

            for (let i = 1; i <= remaining; i++) {
                const cell = document.createElement('div');
                cell.className = 'cal-day-cell outside';
                cell.textContent = toPersianDigits(i);
                cell.addEventListener('click', (e) => {
                    e.stopPropagation();
                    currentViewJm = nextMonth;
                    currentViewJy = nextYear;
                    renderCalendar();
                });
                gridEl.appendChild(cell);
            }
        }

        function renderCalendarHighlights() {
            if (!gridEl || !tempStart || !hoveredDay) return;
            const cells = gridEl.querySelectorAll('.cal-day-cell:not(.outside)');
            const isHoverEarlier = hoveredDay.key < tempStart.key;
            const minKey = tempStart.key;
            const maxKey = isHoverEarlier ? tempStart.key : hoveredDay.key;

            cells.forEach(cell => {
                const d = parseInt(cell.textContent.replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)), 10);
                if (!d) return;
                const cellKey = (currentViewJy * 10000) + (currentViewJm * 100) + d;

                cell.classList.remove('range-start', 'range-end', 'range-middle', 'range-single', 'date-not-allowed');

                if (isHoverEarlier && cellKey === hoveredDay.key) {
                    cell.classList.add('date-not-allowed');
                }

                if (cellKey === minKey && cellKey === maxKey) {
                    cell.classList.add('range-single');
                } else if (cellKey === minKey) {
                    cell.classList.add('range-start');
                } else if (cellKey === maxKey) {
                    cell.classList.add('range-end');
                } else if (cellKey > minKey && cellKey < maxKey) {
                    cell.classList.add('range-middle');
                }
            });
        }

        function commitDateRange() {
            if (!tempStart) return;
            if (!tempEnd) {
                tempEnd = { ...tempStart };
            }
            const sKey = Math.min(tempStart.key, tempEnd.key);
            const eKey = Math.max(tempStart.key, tempEnd.key);
            const rangeObj = {
                startKey: sKey,
                endKey: eKey,
                startJ: tempStart,
                endJ: tempEnd
            };

            const sStr = toPersianDigits(tempStart.jy) + '/' + padZero(tempStart.jm) + '/' + padZero(tempStart.jd);
            const eStr = toPersianDigits(tempEnd.jy) + '/' + padZero(tempEnd.jm) + '/' + padZero(tempEnd.jd);
            if (textSpan) {
                textSpan.textContent = sStr + ' تا ' + eStr;
                textSpan.classList.add('has-range');
            }
            if (clearBtn) clearBtn.style.display = 'inline-flex';

            presetChips.forEach(c => c.classList.remove('active'));
            renderCalendar();
            if (typeof options.onCommit === 'function') {
                options.onCommit(rangeObj);
            }
        }

        function resetRange() {
            tempStart = null;
            tempEnd = null;
            pickingState = false;
            hoveredDay = null;
            if (textSpan) {
                textSpan.textContent = 'انتخاب بازه زمانی';
                textSpan.classList.remove('has-range');
            }
            if (clearBtn) clearBtn.style.display = 'none';

            presetChips.forEach(c => {
                c.classList.toggle('active', c.getAttribute('data-preset') === 'all');
            });

            currentViewJy = todayJ.jy;
            currentViewJm = todayJ.jm;
            renderCalendar();
            if (typeof options.onReset === 'function') {
                options.onReset();
            }
        }

        function closePopover() {
            popover.style.display = 'none';
            trigger.classList.remove('active');
            trigger.setAttribute('aria-expanded', 'false');
            if (wrapper) wrapper.classList.remove('popover-open');
            if (filterContainer) filterContainer.classList.remove('popover-open');
            const inboxSection = document.getElementById('reports-inbox-section');
            if (inboxSection) inboxSection.classList.remove('popover-active');
            const dashContainer = inboxSection ? inboxSection.closest('.dashboard-container') : null;
            if (dashContainer) dashContainer.classList.remove('popover-active');
        }

        function openPopover() {
            popover.style.display = 'flex';
            trigger.classList.add('active');
            trigger.setAttribute('aria-expanded', 'true');
            if (wrapper) wrapper.classList.add('popover-open');
            if (filterContainer) filterContainer.classList.add('popover-open');

            const inboxSection = document.getElementById('reports-inbox-section');
            if (inboxSection) inboxSection.classList.add('popover-active');
            const dashContainer = inboxSection ? inboxSection.closest('.dashboard-container') : null;
            if (dashContainer) dashContainer.classList.add('popover-active');

            popover.style.top = 'calc(100% + 8px)';
            popover.style.bottom = 'auto';

            const rect = popover.getBoundingClientRect();
            if (rect.left < 10) {
                popover.style.right = 'auto';
                popover.style.left = '0';
            } else {
                popover.style.right = '0';
                popover.style.left = 'auto';
            }
            renderCalendar();
        }

        popover.addEventListener('click', (e) => {
            e.stopPropagation();
        });

        trigger.addEventListener('click', (e) => {
            if (e.target === clearBtn) return;
            const isOpen = popover.style.display === 'flex';
            if (isOpen) {
                closePopover();
            } else {
                openPopover();
            }
        });

        if (clearBtn) {
            clearBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                resetRange();
            });
        }

        if (prevBtn) {
            prevBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (currentViewJm === 1) {
                    currentViewJm = 12;
                    currentViewJy--;
                } else {
                    currentViewJm--;
                }
                renderCalendar();
            });
        }

        if (nextBtn) {
            nextBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (currentViewJm === 12) {
                    currentViewJm = 1;
                    currentViewJy++;
                } else {
                    currentViewJm++;
                }
                renderCalendar();
            });
        }

        if (resetBtn) {
            resetBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                resetRange();
            });
        }

        if (confirmBtn) {
            confirmBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                closePopover();
            });
        }

        document.addEventListener('click', (e) => {
            if (popover.style.display !== 'flex') return;
            if (e.target && e.target.closest && (e.target.closest(`#${options.popoverId}`) || e.target.closest(`#${options.triggerId}`))) {
                return;
            }
            closePopover();
        });

        presetChips.forEach(chip => {
            chip.addEventListener('click', () => {
                const p = chip.getAttribute('data-preset');
                presetChips.forEach(c => c.classList.remove('active'));
                chip.classList.add('active');

                if (p === 'today') {
                    tempStart = {
                        jy: todayJ.jy,
                        jm: todayJ.jm,
                        jd: todayJ.jd,
                        key: todayJ.key
                    };
                    tempEnd = { ...tempStart };
                    currentViewJy = todayJ.jy;
                    currentViewJm = todayJ.jm;
                    commitDateRange();
                } else if (p === 'last7') {
                    const now = getServerNow();
                    const past = new Date(now.getTime() - 6 * 86400000);
                    const pastKey = getJalaliDateKeyFromDate(past) || todayJ.key;
                    const pastJy = Math.floor(pastKey / 10000);
                    const pastJm = Math.floor((pastKey % 10000) / 100);
                    const pastJd = pastKey % 100;
                    tempStart = {
                        jy: pastJy,
                        jm: pastJm,
                        jd: pastJd,
                        key: pastKey
                    };
                    tempEnd = {
                        jy: todayJ.jy,
                        jm: todayJ.jm,
                        jd: todayJ.jd,
                        key: todayJ.key
                    };
                    currentViewJy = todayJ.jy;
                    currentViewJm = todayJ.jm;
                    commitDateRange();
                } else if (p === 'last30') {
                    const now = getServerNow();
                    const past = new Date(now.getTime() - 29 * 86400000);
                    const pastKey = getJalaliDateKeyFromDate(past) || todayJ.key;
                    const pastJy = Math.floor(pastKey / 10000);
                    const pastJm = Math.floor((pastKey % 10000) / 100);
                    const pastJd = pastKey % 100;
                    tempStart = {
                        jy: pastJy,
                        jm: pastJm,
                        jd: pastJd,
                        key: pastKey
                    };
                    tempEnd = {
                        jy: todayJ.jy,
                        jm: todayJ.jm,
                        jd: todayJ.jd,
                        key: todayJ.key
                    };
                    currentViewJy = todayJ.jy;
                    currentViewJm = todayJ.jm;
                    commitDateRange();
                } else if (p === 'thisMonth') {
                    const daysInM = getJalaliMonthDays(todayJ.jy, todayJ.jm);
                    const startKey = (todayJ.jy * 10000) + (todayJ.jm * 100) + 1;
                    const endKey = (todayJ.jy * 10000) + (todayJ.jm * 100) + daysInM;
                    tempStart = {
                        jy: todayJ.jy,
                        jm: todayJ.jm,
                        jd: 1,
                        key: startKey
                    };
                    tempEnd = {
                        jy: todayJ.jy,
                        jm: todayJ.jm,
                        jd: daysInM,
                        key: endKey
                    };
                    currentViewJy = todayJ.jy;
                    currentViewJm = todayJ.jm;
                    commitDateRange();
                } else if (p === 'all') {
                    resetRange();
                }
            });
        });

        renderCalendar();

        return {
            resetRange,
            closePopover,
            openPopover
        };
    }

    const reportsDatePicker = createShamsiDateRangePicker({
        triggerId: 'dateRangeTrigger',
        popoverId: 'dateRangePopover',
        wrapperId: 'dateRangePickerWrapper',
        filterContainerId: 'reportsFilterContainer',
        textSpanId: 'dateRangeText',
        clearBtnId: 'dateRangeClear',
        prevBtnId: 'calPrevMonth',
        nextBtnId: 'calNextMonth',
        titleElId: 'calMonthTitle',
        gridElId: 'calDaysGrid',
        resetBtnId: 'calResetBtn',
        confirmBtnId: 'calConfirmBtn',
        onCommit: (range) => {
            activeShamsiDateRange = range;
            applyFilters(true);
        },
        onReset: () => {
            activeShamsiDateRange = null;
            applyFilters(true);
        }
    });

    if (reportsDatePicker) {
        window.resetShamsiDateRangePicker = reportsDatePicker.resetRange;
    }

    let auditActiveShamsiDateRange = null;

    const auditDatePicker = createShamsiDateRangePicker({
        triggerId: 'auditDateRangeTrigger',
        popoverId: 'auditDateRangePopover',
        wrapperId: 'auditDateRangePickerWrapper',
        filterContainerId: 'auditFilterContainer',
        textSpanId: 'auditDateRangeText',
        clearBtnId: 'auditDateRangeClear',
        prevBtnId: 'auditCalPrevMonth',
        nextBtnId: 'auditCalNextMonth',
        titleElId: 'auditCalMonthTitle',
        gridElId: 'auditCalDaysGrid',
        resetBtnId: 'auditCalResetBtn',
        confirmBtnId: 'auditCalConfirmBtn',
        onCommit: (range) => {
            auditActiveShamsiDateRange = range;
            applyAuditFiltersAndPagination(true);
        },
        onReset: () => {
            auditActiveShamsiDateRange = null;
            applyAuditFiltersAndPagination(true);
        }
    });

    if (auditDatePicker) {
        window.resetAuditShamsiDateRangePicker = auditDatePicker.resetRange;
    }

    function exportReportsToCSV() {
        if (!filteredReports || filteredReports.length === 0) {
            showToast('گزارشی برای خروجی اکسل وجود ندارد');
            return;
        }

        const headers = ['کد پیگیری', 'اولویت', 'موضوع', 'نوع گزارش', 'تاریخ ثبت', 'وضعیت بررسی', 'دارای پاسخ'];
        const isNavahi = Boolean(currentAdmin && currentAdmin.role === 'navahi_manategh');
        const rows = filteredReports.map(r => {
            const prioFa = r.priority === 'critical' ? 'آنی' : (r.priority === 'urgent' ? 'فوری' : 'عادی');
            let statusFa = 'در نوبت بررسی';
            const hasResp = isNavahi
                ? Boolean(r.has_response)
                : Boolean(r.has_response || (r.admin_response && r.admin_response.trim() !== ''));
            if (r.has_new_message) {
                statusFa = 'پیام جدید';
            } else if (!isNavahi && r.has_regional_response) {
                statusFa = 'پاسخ حراست';
            } else if (!r.is_read) {
                statusFa = 'در نوبت بررسی';
            } else if (hasResp) {
                statusFa = 'پاسخ داده شده';
            } else if (r.is_read) {
                statusFa = 'بررسی شده';
            }
            const hasRespFa = hasResp ? 'بله' : 'خیر';
            const dateFa = formatJalaliDateTime(r.created_at);

            return [
                `"${r.tracking_code}"`,
                `"${prioFa}"`,
                `"${r.category || ''}"`,
                `"${typeFa}"`,
                `"${dateFa}"`,
                `"${statusFa}"`,
                `"${hasRespFa}"`
            ].join(',');
        });

        const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `Herasat_Reports_Export_${Date.now()}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast('فایل اکسل با موفقیت دانلود شد');
    }

    if (btnExportCSV) {
        btnExportCSV.addEventListener('click', exportReportsToCSV);
    }

    function handleKPICardFilter(statusFilterValue) {

        if (reportsInboxSection) reportsInboxSection.style.display = 'block';
        if (detailSection) detailSection.style.display = 'none';
        if (listSection) listSection.style.display = 'block';
        if (filterContainer) filterContainer.style.display = '';
        reportsInboxSection?.classList.remove('in-detail-view');
        if (advancedSection) advancedSection.style.display = 'none';
        if (analyticsSection) analyticsSection.style.display = 'none';

        if (tabBtnReports) tabBtnReports.classList.add('active');
        if (tabBtnAnalytics) tabBtnAnalytics.classList.remove('active');
        if (tabBtnAdvanced) tabBtnAdvanced.classList.remove('active');

        if (filterReadStatus) filterReadStatus.value = statusFilterValue;
        applyFilters(true);
        updateTableHeadersFromFilters();

        const targetEl = document.querySelector('.filter-container') || listSection;
        if (targetEl) {
            targetEl.scrollIntoView({ behavior: getScrollBehavior(), block: 'start' });
        }
    }

    document.getElementById('kpi-total-card')?.addEventListener('click', () => handleKPICardFilter('all'));
    document.getElementById('kpi-unread-card')?.addEventListener('click', () => handleKPICardFilter('unread'));
    document.getElementById('kpi-read-card')?.addEventListener('click', () => handleKPICardFilter('read'));
    document.getElementById('kpi-responded-card')?.addEventListener('click', () => handleKPICardFilter('responded'));

    const paginationControls = document.getElementById('pagination-controls');
    if (paginationControls && !paginationControls._delegated) {
        paginationControls._delegated = true;
        paginationControls.addEventListener('click', (e) => {
            const btn = e.target.closest('.pagination-btn');
            if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;

            const action = btn.getAttribute('data-action');
            const pageStr = btn.getAttribute('data-page');

            const totalItems = filteredReports.length;
            const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;

            if (action === 'prev') {
                if (currentPage > 1) {
                    currentPage--;
                    renderCurrentPage();
                }
            } else if (action === 'next') {
                if (currentPage < totalPages) {
                    currentPage++;
                    renderCurrentPage();
                }
            } else if (pageStr) {
                const targetPage = parseInt(pageStr, 10);
                if (!isNaN(targetPage) && targetPage >= 1 && targetPage <= totalPages && targetPage !== currentPage) {
                    currentPage = targetPage;
                    renderCurrentPage();
                }
            }
        });
    }

    window.addEventListener('resize', debounce(() => {
        if (filteredReports && filteredReports.length > 0) {
            const totalItems = filteredReports.length;
            const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
            renderPaginationControls(currentPage, totalPages);
        }
        if (typeof filteredAuditLogs !== 'undefined' && filteredAuditLogs && filteredAuditLogs.length > 0) {
            const auditControls = document.getElementById('audit-pagination-controls');
            if (auditControls) {
                const totalPages = Math.ceil(filteredAuditLogs.length / auditPageSize) || 1;
                auditControls.innerHTML = buildPaginationHTML(auditCurrentPage, totalPages);
            }
        }
        if (typeof filteredAdminUsers !== 'undefined' && filteredAdminUsers && filteredAdminUsers.length > adminUsersPageSize) {
            const usersControls = document.getElementById('users-pagination-controls');
            if (usersControls) {
                const totalPages = Math.ceil(filteredAdminUsers.length / adminUsersPageSize) || 1;
                usersControls.innerHTML = buildPaginationHTML(adminUsersCurrentPage, totalPages);
            }
        }
    }, 200));

    function parseTimestamp(isoStr) {
        if (!isoStr) return null;

        const hasTz = /Z$|[+-]\d{2}:?\d{2}$/.test(isoStr);
        const d = new Date(hasTz ? isoStr : isoStr + 'Z');
        return isNaN(d.getTime()) ? null : d;
    }

    const cachedJalaliFormatterFull = new Intl.DateTimeFormat('fa-IR', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });

    const cachedJalaliFormatterShort = new Intl.DateTimeFormat('fa-IR', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    });

    const cachedJalaliMonthFormatter = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
        timeZone: 'Asia/Tehran',
        month: '2-digit'
    });

    const cachedJalaliPartsFormatter = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });

    function getJalaliDateKeyFromDate(dateObj) {
        if (!dateObj) return 0;
        try {
            const parts = cachedJalaliPartsFormatter.formatToParts(dateObj);
            let y = 0, m = 0, d = 0;
            for (let i = 0; i < parts.length; i++) {
                if (parts[i].type === 'year') y = parseInt(parts[i].value, 10);
                else if (parts[i].type === 'month') m = parseInt(parts[i].value, 10);
                else if (parts[i].type === 'day') d = parseInt(parts[i].value, 10);
            }
            return (y * 10000) + (m * 100) + d;
        } catch (_) {
            return 0;
        }
    }

    function formatJalaliDateTime(isoStr, includeSeconds = false) {
        if (!isoStr) return 'نامشخص';
        try {
            const dateObj = parseTimestamp(isoStr);
            if (!dateObj) return 'نامشخص';
            return (includeSeconds ? cachedJalaliFormatterFull : cachedJalaliFormatterShort).format(dateObj);
        } catch (e) {
            return 'نامشخص';
        }
    }

    function indexReportForSearch(report) {
        if (!report) return;
        report._normTracking = normalizePersianForSearch(report.tracking_code || '');
        report._normCategory = normalizePersianForSearch(report.category || '');
        report._normDesc = normalizePersianForSearch(report.description || '');
        report._lowerTracking = (report.tracking_code || '').toLowerCase();
        report._lowerCategory = (report.category || '').toLowerCase();
        report._lowerDesc = (report.description || '').toLowerCase();

        if (report.created_at) {
            try {
                const d = parseTimestamp(report.created_at);
                if (d) {
                    report._shamsiMonth = cachedJalaliMonthFormatter.format(d);
                    report._timestamp = d.getTime();
                    report._jalaliDateKey = getJalaliDateKeyFromDate(d);
                } else {
                    report._shamsiMonth = '';
                    report._timestamp = 0;
                    report._jalaliDateKey = 0;
                }
            } catch (e) {
                report._shamsiMonth = '';
                report._timestamp = 0;
                report._jalaliDateKey = 0;
            }
        } else {
            report._shamsiMonth = '';
            report._timestamp = 0;
            report._jalaliDateKey = 0;
        }

        if (report.updated_at) {
            try {
                const ud = parseTimestamp(report.updated_at);
                report._updateTimestamp = ud ? ud.getTime() : report._timestamp;
            } catch (e) {
                report._updateTimestamp = report._timestamp;
            }
        } else {
            report._updateTimestamp = report._timestamp;
        }
    }

    let _elKPITotal = null;
    let _elKPIUnread = null;
    let _elKPIRead = null;
    let _elKPIResponded = null;
    let _elKPIPulse = null;

    function updateKPICards() {
        const total = allReports.length;
        let unread = 0;
        let responded = 0;
        let read = 0;
        const isNavahi = Boolean(currentAdmin && currentAdmin.role === 'navahi_manategh');

        for (let i = 0; i < total; i++) {
            const r = allReports[i];
            const hasResp = isNavahi
                ? Boolean(r.has_response)
                : Boolean(r.has_response || (r.admin_response && r.admin_response.trim() !== ''));
            if (!r.is_read) {
                unread++;
            }
            if (hasResp) {
                responded++;
            } else if (r.is_read && !r.has_new_message && (isNavahi || !r.has_regional_response)) {
                read++;
            }
        }

        if (!_elKPITotal) _elKPITotal = document.getElementById('kpi-total-count');
        if (!_elKPIUnread) _elKPIUnread = document.getElementById('kpi-unread-count');
        if (!_elKPIRead) _elKPIRead = document.getElementById('kpi-read-count');
        if (!_elKPIResponded) _elKPIResponded = document.getElementById('kpi-responded-count');
        if (!_elKPIPulse) _elKPIPulse = document.getElementById('kpi-unread-pulse');

        if (_elKPITotal) _elKPITotal.textContent = toPersianNum(total);
        if (_elKPIUnread) _elKPIUnread.textContent = toPersianNum(unread);
        if (_elKPIRead) _elKPIRead.textContent = toPersianNum(read);
        if (_elKPIResponded) _elKPIResponded.textContent = toPersianNum(responded);

        if (_elKPIPulse) _elKPIPulse.style.display = unread > 0 ? 'block' : 'none';
    }

    const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    function escapeHTML(str) {
        if (str == null) return '';
        return String(str).replace(/[&<>"']/g, c => ESCAPE_MAP[c]);
    }

    function normalizePersianForSearch(str) {
        if (!str) return '';
        return String(str)
            .replace(/[\u200c\u200b\u200e\u200f\uFEFF]/g, '')
            .replace(/[يئ]/g, 'ی')
            .replace(/[ك]/g, 'ک')
            .replace(/[ة]/g, 'ه')
            .replace(/[آأإ]/g, 'ا')
            .replace(/[ؤ]/g, 'و')
            .replace(/[\u064B-\u065F\u0670]/g, '')
            .toLowerCase()
            .trim();
    }

    let _persianRegexCache = { term: null, regex: null };

    function makePersianRegex(term) {
        if (!term || !term.trim()) return null;
        const trimmed = term.trim().replace(/[\u200c\u200b\u200e\u200f\uFEFF]/g, '');
        if (!trimmed) return null;
        if (_persianRegexCache.term === trimmed) return _persianRegexCache.regex;

        let pattern = '';
        for (let i = 0; i < trimmed.length; i++) {
            const char = trimmed[i];
            let charPattern = char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (char === 'ی' || char === 'ي' || char === 'ئ') {
                charPattern = '[یييئ]';
            } else if (char === 'ک' || char === 'ك') {
                charPattern = '[کك]';
            } else if (char === 'ا' || char === 'آ' || char === 'أ' || char === 'إ') {
                charPattern = '[اآأإ]';
            } else if (char === 'ه' || char === 'ة') {
                charPattern = '[هة]';
            } else if (char === 'و' || char === 'ؤ') {
                charPattern = '[وؤ]';
            }
            pattern += (i > 0 ? '[\\u200c\\s]?' : '') + charPattern;
        }
        _persianRegexCache = { term: trimmed, regex: new RegExp(`(${pattern})`, 'gi') };
        return _persianRegexCache.regex;
    }

    function highlightSearchTerm(text, term, precompiledRegex = null) {
        if (!text) return 'ندارد';
        const escaped = escapeHTML(text);
        if (!term || !term.trim()) return escaped;
        const regex = precompiledRegex || makePersianRegex(term);
        if (!regex) return escaped;
        regex.lastIndex = 0;
        return escaped.replace(regex, '<span class="search-highlight">$1</span>');
    }

    function getMatchSnippet(fullText, term, maxLength = 80, precompiledRegex = null) {
        if (!fullText || !term || !term.trim()) return '';
        const regex = precompiledRegex || makePersianRegex(term);
        if (!regex) return '';
        regex.lastIndex = 0;
        const match = regex.exec(fullText);
        if (!match) return '';
        const matchIdx = match.index;
        const matchLen = match[0].length;

        const beforeLen = Math.floor((maxLength - matchLen) / 2);
        let start = Math.max(0, matchIdx - beforeLen);
        let end = Math.min(fullText.length, start + maxLength);
        if (end === fullText.length) {
            start = Math.max(0, end - maxLength);
        }

        let snippet = fullText.slice(start, end);
        if (start > 0) snippet = '...' + snippet;
        if (end < fullText.length) snippet = snippet + '...';

        return highlightSearchTerm(snippet, term, regex);
    }

    let _elBulkToolbar = null;
    let _elBulkCount = null;
    let _elSelectAllReports = null;

    function updateBulkToolbar() {
        if (!_elBulkToolbar) _elBulkToolbar = document.getElementById('bulkActionsToolbar');
        if (!_elBulkCount) _elBulkCount = document.getElementById('bulkSelectedCount');
        if (!_elSelectAllReports) _elSelectAllReports = document.getElementById('selectAllReports');

        const count = selectedReportIds.size;
        if (_elBulkCount) _elBulkCount.textContent = toPersianNum(count);
        if (_elBulkToolbar) _elBulkToolbar.style.display = count > 0 ? 'flex' : 'none';

        const btnBulkDelete = document.getElementById('btnBulkDelete');
        if (btnBulkDelete) {
            const isSuper = Boolean(currentAdmin && (currentAdmin.is_superuser || currentAdmin.role === 'superuser'));
            btnBulkDelete.style.display = (count > 0 && isSuper) ? 'inline-flex' : 'none';
        }

        const startIndex = (currentPage - 1) * itemsPerPage;
        const endIndex = Math.min(startIndex + itemsPerPage, filteredReports.length);
        const currentPageItems = filteredReports.slice(startIndex, endIndex);

        if (_elSelectAllReports) {
            if (currentPageItems.length > 0 && currentPageItems.every(r => selectedReportIds.has(r.id))) {
                _elSelectAllReports.checked = true;
                _elSelectAllReports.indeterminate = false;
            } else if (currentPageItems.some(r => selectedReportIds.has(r.id))) {
                _elSelectAllReports.checked = false;
                _elSelectAllReports.indeterminate = true;
            } else {
                _elSelectAllReports.checked = false;
                _elSelectAllReports.indeterminate = false;
            }
        }
    }

    document.getElementById('selectAllReports')?.addEventListener('change', (e) => {
        const startIndex = (currentPage - 1) * itemsPerPage;
        const endIndex = Math.min(startIndex + itemsPerPage, filteredReports.length);
        const currentPageItems = filteredReports.slice(startIndex, endIndex);

        if (e.target.checked) {
            currentPageItems.forEach(r => selectedReportIds.add(r.id));
        } else {
            currentPageItems.forEach(r => selectedReportIds.delete(r.id));
        }
        renderCurrentPage();
        updateBulkToolbar();
    });

    document.getElementById('btnBulkCancel')?.addEventListener('click', () => {
        selectedReportIds.clear();
        renderCurrentPage();
        updateBulkToolbar();
    });

    document.getElementById('btnBulkDelete')?.addEventListener('click', async () => {
        if (!currentAdmin || (!currentAdmin.is_superuser && currentAdmin.role !== 'superuser')) {
            showToast('تنها پشتیبانی سامانه مجاز به حذف پرونده می‌باشد.', 3000, 'warning');
            return;
        }

        const ids = Array.from(selectedReportIds);
        if (ids.length === 0) return;
        const bulkDeleteBtn = document.getElementById('btnBulkDelete');

        const countFa = toPersianNum(ids.length);
        const confirmed = await showConfirmDialog({
            title: 'حذف گروهی پرونده‌ها',
            description: `اخطار امنیتی پشتیبانی سامانه: آیا از حذف دائمی ${countFa} پرونده انتخاب‌شده و کلیه فایل‌های ضمیمه آن‌ها از پایگاه داده و سرور اطمینان دارید؟ این عملیات غیرقابل بازگشت است و در لاگ‌های بازرسی ثبت می‌گردد.`,
            confirmText: `بله، حذف دائمی ${countFa} پرونده`,
            cancelText: 'انصراف',
            variant: 'danger',
            iconType: 'trash'
        });
        if (!confirmed) return;

        window.AdminActionButton?.setLoading(bulkDeleteBtn, true);
        try {
            const response = await adminFetch('/api/admin/report/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ report_ids: ids })
            });

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(errText || 'خطا در حذف گروهی پرونده‌ها');
            }

            const data = await response.json();
            showToast(data.message || `${countFa} پرونده با موفقیت حذف گردید`, 3500, 'success');
            selectedReportIds.clear();
            updateBulkToolbar();
            await fetchReports().catch(err => { console.error('Reports refresh failed:', err); });
        } catch (err) {
            showToast('خطا در اجرای عملیات حذف گروهی: ' + err.message, 4000, 'error');
        } finally {
            window.AdminActionButton?.setLoading(bulkDeleteBtn, false);
        }
    });

    document.getElementById('btnBulkMarkRead')?.addEventListener('click', async () => {
        if (selectedReportIds.size === 0) return;
        const bulkMarkReadBtn = document.getElementById('btnBulkMarkRead');
        const unreadSelected = Array.from(selectedReportIds).filter(id => {
            const rep = allReports.find(r => r.id === id);
            return rep && !rep.is_read;
        });

        if (unreadSelected.length === 0) {
            showToast('تمامی موارد انتخابی قبلاً بررسی شده‌اند.');
            selectedReportIds.clear();
            updateBulkToolbar();
            return;
        }

        window.AdminActionButton?.setLoading(bulkMarkReadBtn, true);
        try {
            await Promise.all(unreadSelected.map(id =>
                adminFetch('/api/admin/toggle-read', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ report_id: id })
                })
            ));
            showToast(`${toPersianNum(unreadSelected.length)} پرونده به عنوان بررسی‌شده علامت‌گذاری شدند`, 2500, 'success');
            selectedReportIds.clear();
            updateBulkToolbar();
            await fetchReports().catch(err => { console.error('Reports refresh failed:', err); });
        } catch (err) {
            showToast('خطا در انجام عملیات گروهی', 3000, 'error');
        } finally {
            window.AdminActionButton?.setLoading(bulkMarkReadBtn, false);
        }
    });

    function renderReportsTableSkeleton(count = 8) {
        if (!reportsBody) return;
        let html = '';
        for (let i = 0; i < count; i++) {
            html += `
                <tr class="skeleton-tr" aria-hidden="true">
                    <td><div class="skeleton-shimmer skeleton-td-check"></div></td>
                    <td><div class="skeleton-shimmer skeleton-td-tracking"></div></td>
                    <td><div class="skeleton-shimmer skeleton-td-priority"></div></td>
                    <td><div class="skeleton-shimmer skeleton-td-date"></div></td>
                    <td><div class="skeleton-shimmer skeleton-td-category"></div></td>
                    <td><div class="skeleton-shimmer skeleton-td-type"></div></td>
                    <td><div class="skeleton-shimmer skeleton-td-status"></div></td>
                    <td><div class="skeleton-shimmer skeleton-td-actions"></div></td>
                </tr>
            `;
        }
        reportsBody.innerHTML = html;
    }

    let lastReportsSignature = '';
    let consecutiveReportsErrors = 0;

    async function fetchReports(forceRefresh = false, showSkeleton = false) {
        if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) {
            return false;
        }
        if (showSkeleton || !allReports || allReports.length === 0) {
            renderReportsTableSkeleton(8);
        }
        try {
            const queryParams = new URLSearchParams();
            queryParams.set('all', 'true');
            const reportsUrl = `/api/admin/reports?${queryParams.toString()}`;
            const response = await adminFetch(reportsUrl);
            if (response.status === 401) {
                return false;
            }
            if (!response.ok) {
                let errDetail = `خطای دریافت اطلاعات (${response.status})`;
                try {
                    const d = await response.clone().json();
                    if (d && (d.message || d.error)) errDetail = d.message || d.error;
                } catch (_) {
                    try {
                        const txt = await response.clone().text();
                        if (txt && !txt.startsWith('<')) errDetail = txt;
                    } catch (_) {}
                }
                throw new Error(errDetail);
            }
            const data = await response.json();

            let fetchedReports = [];
            if (Array.isArray(data)) {
                fetchedReports = data;
            } else if (data && Array.isArray(data.reports)) {
                fetchedReports = data.reports;
            } else {
                throw new Error('قالب داده‌های دریافتی از سرور نامعتبر است.');
            }
            consecutiveReportsErrors = 0;

            let currentUnread = 0;
            for (let i = 0; i < fetchedReports.length; i++) {
                if (!fetchedReports[i].is_read) currentUnread++;
            }

            if (previousUnreadCount !== -1 && currentUnread > previousUnreadCount) {
                const diff = currentUnread - previousUnreadCount;
                showToast(`${toPersianNum(diff)} گزارش جدید در کارتابل دریافت شد`, 4000, 'info');
            }
            previousUnreadCount = currentUnread;

            const firstReport = fetchedReports[0];
            const newSignature = `${fetchedReports.length}_${currentUnread}_${firstReport ? firstReport.id : 0}_${firstReport ? (firstReport.updated_at || firstReport.created_at) : ''}`;
            if (!forceRefresh && allReports.length > 0 && newSignature === lastReportsSignature) {
                return true;
            }
            lastReportsSignature = newSignature;
            allReports = fetchedReports.filter(r => !pendingReportDeletions.has(r.id));

            for (let i = 0; i < allReports.length; i++) {
                indexReportForSearch(allReports[i]);
            }

            updateKPICards();
            applyFilters();
            updateTableHeadersFromFilters();
            return true;
        } catch (error) {
            consecutiveReportsErrors++;
            if (consecutiveReportsErrors === 3) {
                if (typeof showToast === 'function') {
                    showToast('برقراری ارتباط با کارتابل با اختلال مواجه شد. در حال تلاش مجدد...', 5000, 'warning');
                }
            }
            console.error("Failed to load reports:", error);
            if (reportsBody && (!allReports || allReports.length === 0)) {
                reportsBody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:30px; color:var(--color-danger, #ef4444);"><div style="display:inline-flex; align-items:center; justify-content:center; gap:8px;"><svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg><span>خطا در دریافت اطلاعات گزارش‌ها: ${escapeHTML(error.message)}</span></div></td></tr>`;
            }
            throw error;
        }
    }
    window.fetchReports = fetchReports;

    let activeSearchContext = { rawTerm: '', normTerm: '', lowerTerm: '', regex: null };

    function applyFilters(forceResetPage) {
        if (forceResetPage) currentPage = 1;

        const rawTerm = searchTracking ? searchTracking.value.trim() : '';
        if (activeSearchContext.rawTerm !== rawTerm) {
            activeSearchContext = {
                rawTerm,
                normTerm: normalizePersianForSearch(rawTerm),
                lowerTerm: rawTerm.toLowerCase(),
                regex: rawTerm ? makePersianRegex(rawTerm) : null
            };
        }
        const { normTerm, lowerTerm } = activeSearchContext;
        const typeMode = (filterType && filterType.value) ? filterType.value : 'all';
        const priorityMode = filterPriority ? filterPriority.value : 'all';
        const reportTypeFilter = document.getElementById('filter-report-type');
        const reportTypeMode = reportTypeFilter ? reportTypeFilter.value : 'all';
        const targetMonth = filterMonth ? filterMonth.value : 'all';
        const readMode = filterReadStatus ? filterReadStatus.value : 'all';

        filteredReports = allReports.filter(report => {
            let matchSearch = true;
            if (normTerm) {
                matchSearch = (report._normTracking && report._normTracking.includes(normTerm)) ||
                    (report._normCategory && report._normCategory.includes(normTerm)) ||
                    (report._normDesc && report._normDesc.includes(normTerm)) ||
                    (report._lowerTracking && report._lowerTracking.includes(lowerTerm)) ||
                    (report._lowerCategory && report._lowerCategory.includes(lowerTerm)) ||
                    (report._lowerDesc && report._lowerDesc.includes(lowerTerm));
            }
            const matchType = typeMode === 'all' || report.category === typeMode || (report.category && (report.category.includes(typeMode) || typeMode.includes(report.category)));
            const matchPriority = priorityMode === 'all' || (report.priority || 'normal') === priorityMode;
            const matchReportType = reportTypeMode === 'all' || (report.report_type || 'identified') === reportTypeMode;
            const matchMonth = targetMonth === 'all' || report._shamsiMonth === targetMonth;

            let matchDate = true;
            if (activeShamsiDateRange && activeShamsiDateRange.startKey && activeShamsiDateRange.endKey) {
                const rKey = report._jalaliDateKey || (report.created_at ? getJalaliDateKeyFromDate(parseTimestamp(report.created_at)) : 0);
                matchDate = rKey >= activeShamsiDateRange.startKey && rKey <= activeShamsiDateRange.endKey;
            } else if (activeShamsiDateRange && activeShamsiDateRange.startKey) {
                const rKey = report._jalaliDateKey || (report.created_at ? getJalaliDateKeyFromDate(parseTimestamp(report.created_at)) : 0);
                matchDate = rKey >= activeShamsiDateRange.startKey;
            }

            let matchRead = true;
            const isNavahi = Boolean(currentAdmin && currentAdmin.role === 'navahi_manategh');
            const hasResp = isNavahi
                ? Boolean(report.has_response)
                : Boolean(report.has_response === true || (report.admin_response && report.admin_response.trim() !== ''));
            if (readMode === 'new_message') matchRead = report.has_new_message === true;
            else if (readMode === 'regional_response') matchRead = isNavahi ? false : Boolean(report.has_regional_response || report.has_any_regional_response);
            else if (readMode === 'read') matchRead = report.is_read === true && !hasResp && !report.has_new_message && (isNavahi ? true : !report.has_regional_response);
            else if (readMode === 'unread') matchRead = !report.is_read;
            else if (readMode === 'responded') matchRead = hasResp;

            return matchSearch && matchType && matchPriority && matchReportType && matchMonth && matchDate && matchRead;
        });

        filteredReports.sort((a, b) => {
            const timeA = a._timestamp || 0;
            const timeB = b._timestamp || 0;
            if (timeA !== timeB) {
                return currentSortDateDirection === 'asc' ? (timeA - timeB) : (timeB - timeA);
            }
            return currentSortDateDirection === 'asc' ? ((a.id || 0) - (b.id || 0)) : ((b.id || 0) - (a.id || 0));
        });

        renderCurrentPage();
    }

    function getVisiblePaginationPages(currentPage, totalPages, isMobile) {
        const delta = isMobile ? 1 : 2;
        if (totalPages <= 7) {
            return Array.from({ length: totalPages }, (_, i) => i + 1);
        }
        const rangeWithDots = [];
        rangeWithDots.push(1);

        let startPage = Math.max(2, currentPage - delta);
        let endPage = Math.min(totalPages - 1, currentPage + delta);

        if (currentPage === 1) {
            endPage = Math.min(totalPages - 1, 1 + (delta * 2));
        } else if (currentPage === totalPages) {
            startPage = Math.max(2, totalPages - (delta * 2));
        } else {
            startPage = Math.max(2, Math.min(startPage, currentPage));
            endPage = Math.min(totalPages - 1, Math.max(endPage, currentPage));
        }

        if (startPage > 2) {
            rangeWithDots.push('...');
        }

        for (let i = startPage; i <= endPage; i++) {
            if (i !== 1 && i !== totalPages) {
                rangeWithDots.push(i);
            }
        }

        if (endPage < totalPages - 1) {
            rangeWithDots.push('...');
        }

        if (totalPages > 1) {
            rangeWithDots.push(totalPages);
        }
        return rangeWithDots;
    }

    function buildPaginationHTML(currPage, totalPgs) {
        if (totalPgs <= 1) return '';
        const isMobile = window.innerWidth < 640;
        const visiblePages = getVisiblePaginationPages(currPage, totalPgs, isMobile);

        let html = '';

        const prevDisabled = currPage <= 1;
        html += `
            <li class="pagination-item">
                <button type="button" class="pagination-btn pagination-nav-btn pagination-prev" data-action="prev" ${prevDisabled ? 'disabled aria-disabled="true"' : ''} title="صفحه قبل" aria-label="صفحه قبل">
                    <svg viewBox="0 0 24 24" class="pagination-icon" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="m9 18 6-6-6-6"/>
                    </svg>
                    <span>قبلی</span>
                </button>
            </li>
        `;

        for (let i = 0; i < visiblePages.length; i++) {
            const item = visiblePages[i];
            if (item === '...') {
                html += `
                    <li class="pagination-item">
                        <span class="pagination-ellipsis" aria-hidden="true">
                            <svg viewBox="0 0 24 24" class="pagination-ellipsis-icon" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="5" cy="12" r="1.5"/>
                            </svg>
                            <span class="sr-only">صفحات بیشتر</span>
                        </span>
                    </li>
                `;
            } else {
                const pageNum = item;
                const isActive = pageNum === currPage;
                html += `
                    <li class="pagination-item">
                        <button type="button" class="pagination-btn pagination-link ${isActive ? 'is-active' : ''}" data-page="${pageNum}" ${isActive ? 'aria-current="page"' : ''} aria-label="صفحه ${toPersianNum(pageNum)}">
                            ${toPersianNum(pageNum)}
                        </button>
                    </li>
                `;
            }
        }

        const nextDisabled = currPage >= totalPgs;
        html += `
            <li class="pagination-item">
                <button type="button" class="pagination-btn pagination-nav-btn pagination-next" data-action="next" ${nextDisabled ? 'disabled aria-disabled="true"' : ''} title="صفحه بعد" aria-label="صفحه بعد">
                    <span>بعدی</span>
                    <svg viewBox="0 0 24 24" class="pagination-icon" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="m15 18-6-6 6-6"/>
                    </svg>
                </button>
            </li>
        `;

        return html;
    }

    function renderPaginationControls(currPage, totalPgs) {
        const controls = document.getElementById('pagination-controls');
        if (!controls) return;

        if (totalPgs <= 1) {
            controls.innerHTML = '';
            return;
        }

        controls.innerHTML = buildPaginationHTML(currPage, totalPgs);
    }

    function renderCurrentPage() {
        const totalItems = filteredReports.length;
        const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;

        if (currentPage < 1) currentPage = 1;
        if (currentPage > totalPages) currentPage = totalPages;

        const startIndex = (currentPage - 1) * itemsPerPage;
        const endIndex = Math.min(startIndex + itemsPerPage, totalItems);
        const pageData = filteredReports.slice(startIndex, endIndex);

        renderTable(pageData);
        updateBulkToolbar();

        const infoEl = document.getElementById('pagination-info');
        if (infoEl) {
            const startFa = toPersianNum(totalItems === 0 ? 0 : startIndex + 1);
            const endFa = toPersianNum(endIndex);
            const totalFa = toPersianNum(totalItems);
            infoEl.textContent = `نمایش گزارش ${startFa} تا ${endFa} از ${totalFa}`;
        }

        renderPaginationControls(currentPage, totalPages);
    }

    function createReportStatusBadge(hasResp, isRead, isForwarded) {
        const statusBadge = document.createElement('span');
        if (!isRead) {
            statusBadge.className = 'badge badge-unread';
            statusBadge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.06152 12C5.55362 8.05369 8.92001 5 12.9996 5C17.4179 5 20.9996 8.58172 20.9996 13C20.9996 17.4183 17.4179 21 12.9996 21H8M13 13V9M11 3H15M3 15H8M5 18H10"/></svg><span>در نوبت بررسی</span>`;
        } else if (hasResp) {
            statusBadge.className = 'badge badge-responded';
            statusBadge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="m9 12 2 2 4-4"></path></svg><span>پاسخ داده شده</span>`;
        } else if (isForwarded) {
            statusBadge.className = 'badge badge-in-progress';
            statusBadge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.1 2.18a9.93 9.93 0 0 1 3.8 0"></path><path d="M17.6 3.71a9.95 9.95 0 0 1 2.69 2.7"></path><path d="M21.82 10.1a9.93 9.93 0 0 1 0 3.8"></path><path d="M20.29 17.6a9.95 9.95 0 0 1-2.7 2.69"></path><path d="M13.9 21.82a9.93 9.93 0 0 1-3.8 0"></path><path d="M6.4 20.29a9.95 9.95 0 0 1-2.69-2.7"></path><path d="M2.18 13.9a9.93 9.93 0 0 1 0-3.8"></path><path d="M3.71 6.4a9.95 9.95 0 0 1 2.7-2.69"></path></svg><span>ارجاع به منطقه</span>`;
        } else {
            statusBadge.className = 'badge badge-read';
            statusBadge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"></path><path d="M17 3h2a2 2 0 0 1 2 2v2"></path><path d="M21 17v2a2 2 0 0 1-2 2h-2"></path><path d="M7 21H5a2 2 0 0 1-2-2v-2"></path><circle cx="12" cy="12" r="3"></circle><path d="m16 16-1.9-1.9"></path></svg><span>بررسی شده</span>`;
        }
        return statusBadge;
    }

    function renderTable(reports) {
        reportsBody.innerHTML = '';

        if (reports.length === 0) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 8;
            td.style.textAlign = 'center';
            td.style.padding = '80px 20px';
            td.style.color = '#94a3b8';
            td.textContent = 'هیچ گزارشی با فیلترهای انتخابی یافت نشد.';
            tr.appendChild(td);
            reportsBody.appendChild(tr);
            return;
        }

        if (reportsBody && !reportsBody._perfDelegated) {
            reportsBody._perfDelegated = true;

            reportsBody.addEventListener('change', (e) => {
                if (e.target.matches('.bulk-checkbox')) {
                    const cb = e.target;
                    const rId = parseInt(cb.getAttribute('data-report-id'), 10);
                    if (!isNaN(rId)) {
                        if (cb.checked) selectedReportIds.add(rId);
                        else selectedReportIds.delete(rId);
                        updateBulkToolbar();
                    }
                }
            });

            reportsBody.addEventListener('click', (e) => {
                const copyBtn = e.target.closest('button[data-copy-tracking]');
                if (copyBtn) {
                    e.stopPropagation();
                    const code = copyBtn.getAttribute('data-copy-tracking');
                    if (code) {
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(code);
                        } else {
                            const temp = document.createElement('textarea');
                            temp.value = code;
                            document.body.appendChild(temp);
                            temp.select();
                            document.execCommand('copy');
                            document.body.removeChild(temp);
                        }
                        const origSvg = copyBtn.innerHTML;
                        copyBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="#10b981" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg>';
                        copyBtn.classList.add('copied');
                        showToast('کد پیگیری کپی شد', 2000, 'info');
                        setTimeout(() => {
                            copyBtn.innerHTML = origSvg;
                            copyBtn.classList.remove('copied');
                        }, 1500);
                    }
                    return;
                }

                const btn = e.target.closest('button.btn-action');
                if (btn) {
                    e.stopPropagation();

                    const tr = btn.closest('tr');
                    if (!tr) return;
                    const reportId = parseInt(tr.getAttribute('data-report-id'), 10);
                    const trackingCode = tr.getAttribute('data-tracking-code') || '';
                    if (isNaN(reportId)) return;

                    if (btn.classList.contains('btn-view-report')) {
                        viewReport(reportId);
                    } else if (btn.classList.contains('btn-toggle-read')) {
                        toggleReadStatus(reportId);
                    } else if (btn.classList.contains('btn-forward-report')) {
                        openForwardModal(reportId, trackingCode);
                    } else if (btn.classList.contains('btn-forward-history')) {
                        openForwardHistoryModal(reportId, trackingCode);
                    } else if (btn.classList.contains('btn-delete-report')) {
                        deleteReportPermanently(reportId, trackingCode, false, btn);
                    }
                    return;
                }

                if (e.target.closest('.bulk-td, input, button, a, label, select, textarea, td:last-child')) {
                    return;
                }

                const selection = window.getSelection ? window.getSelection() : null;
                if (selection && selection.toString().trim().length > 0) {
                    return;
                }

                const row = e.target.closest('tr[data-report-id]');
                if (!row || !reportsBody.contains(row)) return;
                const reportId = parseInt(row.getAttribute('data-report-id'), 10);
                if (isNaN(reportId)) return;

                viewReport(reportId);
            });
        }

        const fragment = document.createDocumentFragment();

        const searchTerm = activeSearchContext.rawTerm;
        const searchRegex = activeSearchContext.regex;
        const normSearch = activeSearchContext.normTerm;

        reports.forEach(report => {
            const tr = document.createElement('tr');
            tr.setAttribute('data-report-id', report.id);
            tr.setAttribute('data-tracking-code', report.tracking_code || '');
            const prio = report.priority || 'normal';
            tr.className = `row-priority-${prio}`;
            if (report.has_new_message) {
                tr.classList.add('row-new-message');
            }
            if (report.has_regional_response) {
                tr.classList.add('row-regional-response');
            }

            const checkTd = document.createElement('td');
            checkTd.className = 'bulk-td';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.className = 'bulk-checkbox';
            cb.setAttribute('data-report-id', report.id);
            cb.checked = selectedReportIds.has(report.id);
            checkTd.appendChild(cb);
            tr.appendChild(checkTd);

            const shamsiDate = formatJalaliDateTime(report.created_at);

            const codeTd = document.createElement('td');
            codeTd.style.fontFamily = 'Tahoma, Arial, sans-serif';
            codeTd.style.fontWeight = 'bold';
            codeTd.style.direction = 'ltr';
            codeTd.style.textAlign = 'right';

            const trackingWrapper = document.createElement('div');
            trackingWrapper.className = 'table-tracking-wrapper';

            const codeSpan = document.createElement('span');
            codeSpan.className = 'table-tracking-code';
            codeSpan.innerHTML = highlightSearchTerm(report.tracking_code, searchTerm, searchRegex);

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'btn-table-copy';
            copyBtn.setAttribute('data-copy-tracking', report.tracking_code || '');
            copyBtn.setAttribute('data-tooltip', 'کپی کد پیگیری');
            copyBtn.setAttribute('aria-label', 'کپی کد پیگیری');
            copyBtn.innerHTML = '<svg viewBox="0 0 52 52" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M44,2H18c-2.2,0-4,1.8-4,4v2h24c2.2,0,4,1.8,4,4v28h2c2.2,0,4-1.8,4-4V6C48,3.8,46.2,2,44,2z"/><path d="M38,16c0-2.2-1.8-4-4-4H8c-2.2,0-4,1.8-4,4v30c0,2.2,1.8,4,4,4h26c2.2,0,4-1.8,4-4V16z M20,23 c0,0.6-0.4,1-1,1h-8c-0.6,0-1-0.4-1-1v-2c0-0.6,0.4-1,1-1h8c0.6,0,1,0.4,1,1V23z M28,39c0,0.6-0.4,1-1,1H11c-0.6,0-1-0.4-1-1v-2 c0-0.6,0.4-1,1-1h16c0.6,0,1,0.4,1,1V39z M32,31c0,0.6-0.4,1-1,1H11c-0.6,0-1-0.4-1-1v-2c0-0.6,0.4-1,1-1h20c0.6,0,1,0.4,1,1V31z"/></svg>';

            trackingWrapper.appendChild(codeSpan);
            trackingWrapper.appendChild(copyBtn);
            codeTd.appendChild(trackingWrapper);
            tr.appendChild(codeTd);

            const priorityTd = document.createElement('td');
            const priorityBadge = document.createElement('span');
            if (prio === 'critical') {
                priorityBadge.className = 'badge-priority badge-priority-critical';
                priorityBadge.innerHTML = '<span class="priority-dot priority-dot-critical"></span>آنی';
            } else if (prio === 'urgent') {
                priorityBadge.className = 'badge-priority badge-priority-urgent';
                priorityBadge.innerHTML = '<span class="priority-dot priority-dot-urgent"></span>فوری';
            } else {
                priorityBadge.className = 'badge-priority badge-priority-normal';
                priorityBadge.innerHTML = '<span class="priority-dot priority-dot-normal"></span>عادی';
            }
            priorityTd.appendChild(priorityBadge);
            tr.appendChild(priorityTd);

            const dateTd = document.createElement('td');
            dateTd.textContent = shamsiDate;
            dateTd.style.direction = 'ltr';
            dateTd.style.textAlign = 'right';
            tr.appendChild(dateTd);

            const catTd = document.createElement('td');
            const catBadge = document.createElement('div');
            catBadge.className = 'table-category-label';
            catBadge.innerHTML = highlightSearchTerm(report.category, searchTerm, searchRegex);
            catTd.appendChild(catBadge);

            if (normSearch && report.description) {
                if ((report._normDesc && report._normDesc.includes(normSearch)) || (report._lowerDesc && report._lowerDesc.includes(searchTerm.toLowerCase()))) {
                    const snippetHtml = getMatchSnippet(report.description, searchTerm, 80, searchRegex);
                    if (snippetHtml) {
                        const snippetEl = document.createElement('div');
                        snippetEl.className = 'search-match-snippet';
                        snippetEl.innerHTML = `
                            <svg class="snippet-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                <polyline points="14 2 14 8 20 8"></polyline>
                                <line x1="16" y1="13" x2="8" y2="13"></line>
                                <line x1="16" y1="17" x2="8" y2="17"></line>
                            </svg>
                            <span class="snippet-text">${snippetHtml}</span>
                        `;
                        catTd.appendChild(snippetEl);
                    }
                }
            }
            tr.appendChild(catTd);

            const typeTd = document.createElement('td');
            typeTd.textContent = report.report_type === 'anonymous' ? 'ناشناس' : 'با هویت';
            tr.appendChild(typeTd);

            const statusCell = document.createElement('td');
            statusCell.className = 'status-cell';
            const badgesWrapper = document.createElement('div');
            badgesWrapper.className = 'status-badges-wrap';

            let hasSpecialBadge = false;

            if (report.has_new_message) {
                const msgBadge = document.createElement('span');
                msgBadge.className = 'badge badge-new-message';
                msgBadge.setAttribute('data-tooltip', 'پیام جدید از سوی گزارش‌دهنده');
                msgBadge.innerHTML = `<span class="badge-dot-beacon"></span><svg class="badge-icon-chat" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg><span>پیام جدید</span>`;
                badgesWrapper.appendChild(msgBadge);
                hasSpecialBadge = true;
            }

            const isNavahi = Boolean(currentAdmin && currentAdmin.role === 'navahi_manategh');

            if (!isNavahi && report.has_regional_response) {
                const regBadge = document.createElement('span');
                regBadge.className = 'badge badge-regional-response';
                regBadge.setAttribute('data-tooltip', 'پاسخ بررسی حراست از سوی ناحیه / منطقه');
                regBadge.innerHTML = `<span class="badge-dot-beacon beacon-indigo"></span><svg class="badge-icon-regional" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><polyline points="16 11 18 13 22 9"></polyline></svg><span>پاسخ حراست</span>`;
                badgesWrapper.appendChild(regBadge);
                hasSpecialBadge = true;
            }

            if (!hasSpecialBadge) {
                const hasResp = isNavahi
                    ? Boolean(report.has_response)
                    : Boolean(report.has_response || (report.admin_response && report.admin_response.trim() !== ''));
                const isFwd = Boolean(report.is_forwarded);
                badgesWrapper.appendChild(createReportStatusBadge(hasResp, report.is_read, isFwd));
            }
            statusCell.appendChild(badgesWrapper);
            tr.appendChild(statusCell);

            const actionTd = document.createElement('td');
            const actionsWrap = document.createElement('div');
            actionsWrap.style.display = 'inline-flex';
            actionsWrap.style.alignItems = 'center';
            actionsWrap.style.gap = '6px';

            const viewBtn = document.createElement('button');
            viewBtn.type = 'button';
            viewBtn.className = 'btn-action btn-icon-only btn-view-report';
            viewBtn.setAttribute('data-tooltip', 'مشاهده جزئیات گزارش');
            viewBtn.setAttribute('aria-label', 'مشاهده جزئیات گزارش');
            viewBtn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true"><g opacity="0.6"><path d="M14 2.75C15.9068 2.75 17.2615 2.75159 18.2892 2.88976C19.2952 3.02503 19.8749 3.27869 20.2981 3.7019C20.7852 4.18904 20.9973 4.56666 21.1147 5.23984C21.2471 5.9986 21.25 7.08092 21.25 9C21.25 9.41422 21.5858 9.75 22 9.75C22.4142 9.75 22.75 9.41422 22.75 9L22.75 8.90369C22.7501 7.1045 22.7501 5.88571 22.5924 4.98199C22.417 3.97665 22.0432 3.32568 21.3588 2.64124C20.6104 1.89288 19.6615 1.56076 18.489 1.40314C17.3498 1.24997 15.8942 1.24998 14.0564 1.25H14C13.5858 1.25 13.25 1.58579 13.25 2C13.25 2.41421 13.5858 2.75 14 2.75Z" fill="currentColor"/><path d="M2.00001 14.25C2.41422 14.25 2.75001 14.5858 2.75001 15C2.75001 16.9191 2.75289 18.0014 2.88529 18.7602C3.00275 19.4333 3.21477 19.811 3.70191 20.2981C4.12512 20.7213 4.70476 20.975 5.71085 21.1102C6.73852 21.2484 8.09318 21.25 10 21.25C10.4142 21.25 10.75 21.5858 10.75 22C10.75 22.4142 10.4142 22.75 10 22.75H9.94359C8.10583 22.75 6.6502 22.75 5.51098 22.5969C4.33856 22.4392 3.38961 22.1071 2.64125 21.3588C1.95681 20.6743 1.58304 20.0233 1.40762 19.018C1.24992 18.1143 1.24995 16.8955 1.25 15.0964L1.25001 15C1.25001 14.5858 1.58579 14.25 2.00001 14.25Z" fill="currentColor"/><path d="M22 14.25C22.4142 14.25 22.75 14.5858 22.75 15L22.75 15.0963C22.7501 16.8955 22.7501 18.1143 22.5924 19.018C22.417 20.0233 22.0432 20.6743 21.3588 21.3588C20.6104 22.1071 19.6615 22.4392 18.489 22.5969C17.3498 22.75 15.8942 22.75 14.0564 22.75H14C13.5858 22.75 13.25 22.4142 13.25 22C13.25 21.5858 13.5858 21.25 14 21.25C15.9068 21.25 17.2615 21.2484 18.2892 21.1102C19.2952 20.975 19.8749 20.7213 20.2981 20.2981C20.7852 19.811 20.9973 19.4333 21.1147 18.7602C21.2471 18.0014 21.25 16.9191 21.25 15C21.25 14.5858 21.5858 14.25 22 14.25Z" fill="currentColor"/><path d="M9.94359 1.25H10C10.4142 1.25 10.75 1.58579 10.75 2C10.75 2.41421 10.4142 2.75 10 2.75C8.09319 2.75 6.73852 2.75159 5.71085 2.88976C4.70476 3.02503 4.12512 3.27869 3.70191 3.7019C3.21477 4.18904 3.00275 4.56666 2.88529 5.23984C2.75289 5.9986 2.75001 7.08092 2.75001 9C2.75001 9.41422 2.41422 9.75 2.00001 9.75C1.58579 9.75 1.25001 9.41422 1.25 8.90369C1.24995 7.10453 1.24992 5.8857 1.40762 4.98199C1.58304 3.97665 1.95681 3.32568 2.64125 2.64124C3.38961 1.89288 4.33856 1.56076 5.51098 1.40314C6.65019 1.24997 8.10584 1.24998 9.94359 1.25Z" fill="currentColor"/></g><path d="M12 10.75C11.3096 10.75 10.75 11.3096 10.75 12C10.75 12.6904 11.3096 13.25 12 13.25C12.6904 13.25 13.25 12.6904 13.25 12C13.25 11.3096 12.6904 10.75 12 10.75Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M5.89243 14.0598C5.29747 13.3697 5 13.0246 5 12C5 10.9754 5.29748 10.6303 5.89242 9.94021C7.08037 8.56222 9.07268 7 12 7C14.9273 7 16.9196 8.56222 18.1076 9.94021C18.7025 10.6303 19 10.9754 19 12C19 13.0246 18.7025 13.3697 18.1076 14.0598C16.9196 15.4378 14.9273 17 12 17C9.07268 17 7.08038 15.4378 5.89243 14.0598ZM9.25 12C9.25 10.4812 10.4812 9.25 12 9.25C13.5188 9.25 14.75 10.4812 14.75 12C14.75 13.5188 13.5188 14.75 12 14.75C10.4812 14.75 9.25 13.5188 9.25 12Z" fill="currentColor"/></svg>`;
            actionsWrap.appendChild(viewBtn);

            if (!report.is_read) {
                const toggleBtn = document.createElement('button');
                toggleBtn.type = 'button';
                toggleBtn.className = 'btn-action btn-secondary btn-icon-only btn-toggle-read';
                toggleBtn.setAttribute('data-tooltip', 'علامت‌گذاری به عنوان بررسی شده');
                toggleBtn.setAttribute('aria-label', 'علامت‌گذاری به عنوان بررسی شده');
                toggleBtn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 12L11.9497 16.9497L22.5572 6.34326M2.0498 12.0503L6.99955 17M17.606 6.39355L12.3027 11.6969"/></svg>`;
                actionsWrap.appendChild(toggleBtn);
            }

            const canForward = currentAdmin && (currentAdmin.role === 'edare_kol' || currentAdmin.role === 'raees_herasat' || currentAdmin.role === 'superuser' || currentAdmin.is_superuser);
            if (canForward) {
                const forwardBtn = document.createElement('button');
                forwardBtn.type = 'button';
                forwardBtn.className = 'btn-action btn-submit btn-icon-only btn-forward-report';
                forwardBtn.setAttribute('data-tooltip', 'ارجاع خبر به کارشناسان حراست');
                forwardBtn.setAttribute('aria-label', 'ارجاع خبر به کارشناسان حراست');
                forwardBtn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true"><path opacity="0.55" d="M11.9993 2C16.7133 2 19.0704 2 20.5348 3.46447C21.2923 4.22195 21.658 5.21824 21.8345 6.65598V10H2.16406V6.65598C2.3406 5.21824 2.70628 4.22195 3.46377 3.46447C4.92823 2 7.28525 2 11.9993 2Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M2 14C2 11.1997 2 9.79961 2.54497 8.73005C3.02433 7.78924 3.78924 7.02433 4.73005 6.54497C5.79961 6 7.19974 6 10 6H14C16.8003 6 18.2004 6 19.27 6.54497C20.2108 7.02433 20.9757 7.78924 21.455 8.73005C22 9.79961 22 11.1997 22 14C22 16.8003 22 18.2004 21.455 19.27C20.9757 20.2108 20.2108 20.9757 19.27 21.455C18.2004 22 16.8003 22 14 22H10C7.19974 22 5.79961 22 4.73005 21.455C3.78924 20.9757 3.02433 20.2108 2.54497 19.27C2 18.2004 2 16.8003 2 14ZM12.5303 10.4697C12.3897 10.329 12.1989 10.25 12 10.25C11.8011 10.25 11.6103 10.329 11.4697 10.4697L8.96967 12.9697C8.67678 13.2626 8.67678 13.7374 8.96967 14.0303C9.26256 14.3232 9.73744 14.3232 10.0303 14.0303L11.25 12.8107V17C11.25 17.4142 11.5858 17.75 12 17.75C12.4142 17.75 12.75 17.4142 12.75 17V12.8107L13.9697 14.0303C14.2626 14.3232 14.7374 14.3232 15.0303 14.0303C15.3232 13.7374 15.3232 13.2626 15.0303 12.9697L12.5303 10.4697Z" fill="currentColor"/></svg>`;
                actionsWrap.appendChild(forwardBtn);
            }

            const historyBtn = document.createElement('button');
            historyBtn.type = 'button';
            historyBtn.className = 'btn-action btn-secondary btn-icon-only btn-forward-history';
            historyBtn.setAttribute('data-tooltip', 'تاریخچه ارجاع');
            historyBtn.setAttribute('aria-label', 'تاریخچه ارجاع');
            historyBtn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true"><path opacity="0.85" d="M12 8V12L14.5 14.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.60414 5.60414L5.07381 5.07381V5.07381L5.60414 5.60414ZM4.33776 6.87052L3.58777 6.87429C3.58984 7.28556 3.92272 7.61844 4.33399 7.62051L4.33776 6.87052ZM6.87954 7.6333C7.29375 7.63539 7.63122 7.30129 7.6333 6.88708C7.63538 6.47287 7.30129 6.1354 6.88708 6.13332L6.87954 7.6333ZM5.07496 4.3212C5.07288 3.90699 4.73541 3.5729 4.3212 3.57498C3.90699 3.57706 3.5729 3.91453 3.57498 4.32874L5.07496 4.3212ZM3.82661 10.7849C3.88286 10.3745 3.59578 9.99627 3.1854 9.94002C2.77503 9.88377 2.39675 10.1708 2.3405 10.5812L3.82661 10.7849ZM18.8622 5.13777C15.042 1.31758 8.86873 1.27889 5.07381 5.07381L6.13447 6.13447C9.33358 2.93536 14.5571 2.95395 17.8016 6.19843L18.8622 5.13777ZM5.13777 18.8622C8.95796 22.6824 15.1313 22.7211 18.9262 18.9262L17.8655 17.8655C14.6664 21.0646 9.44291 21.0461 6.19843 17.8016L5.13777 18.8622ZM18.9262 18.9262C22.7211 15.1313 22.6824 8.95796 18.8622 5.13777L17.8016 6.19843C21.0461 9.44291 21.0646 14.6664 17.8655 17.8655L18.9262 18.9262ZM5.07381 5.07381L3.80743 6.34019L4.86809 7.40085L6.13447 6.13447L5.07381 5.07381ZM4.33399 7.62051L6.87954 7.6333L6.88708 6.13332L4.34153 6.12053L4.33399 7.62051ZM5.08775 6.86675L5.07496 4.3212L3.57498 4.32874L3.58777 6.87429L5.08775 6.86675ZM2.3405 10.5812C1.93907 13.5099 2.87392 16.5984 5.13777 18.8622L6.19843 17.8016C4.27785 15.881 3.48663 13.2652 3.82661 10.7849L2.3405 10.5812Z" fill="currentColor"/></svg>`;
            actionsWrap.appendChild(historyBtn);

            const isSuper = Boolean(currentAdmin && (currentAdmin.is_superuser === true || currentAdmin.role === 'superuser'));
            if (isSuper) {
                const deleteBtn = document.createElement('button');
                deleteBtn.type = 'button';
                deleteBtn.className = 'btn-action btn-danger btn-icon-only btn-delete-report';
                deleteBtn.setAttribute('data-tooltip', 'حذف دائمی پرونده (پشتیبانی سامانه)');
                deleteBtn.setAttribute('aria-label', 'حذف دائمی پرونده (پشتیبانی سامانه)');
                deleteBtn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 10V17M8 10V17M19 9H22M19 14H22M19 19H21M16 6V16.2C16 17.8802 16 18.7202 15.673 19.362C15.3854 19.9265 14.9265 20.3854 14.362 20.673C13.7202 21 12.8802 21 11.2 21H8.8C7.11984 21 6.27976 21 5.63803 20.673C5.07354 20.3854 4.6146 19.9265 4.32698 19.362C4 18.7202 4 17.8802 4 16.2V6M2 6H18M14 6L13.7294 5.18807C13.4671 4.40125 13.3359 4.00784 13.0927 3.71698C12.8779 3.46013 12.6021 3.26132 12.2905 3.13878C11.9376 3 11.523 3 10.6936 3H9.30643C8.47705 3 8.06236 3 7.70951 3.13878C7.39792 3.26132 7.12208 3.46013 6.90729 3.71698C6.66405 4.00784 6.53292 4.40125 6.27064 5.18807L6 6"></path></svg>`;
                actionsWrap.appendChild(deleteBtn);
            }

            actionTd.appendChild(actionsWrap);
            tr.appendChild(actionTd);
            fragment.appendChild(tr);
        });

        reportsBody.appendChild(fragment);
    }

    function closeDetailView() {
        if (detailSection) detailSection.style.display = "none";
        if (listSection) listSection.style.display = "block";
        if (filterContainer) filterContainer.style.display = "";
        reportsInboxSection?.classList.remove('in-detail-view');
        updateBulkToolbar();
        currentViewingIndex = -1;
        const deleteReportBtn = document.getElementById('btnDeleteReportSuperuser');
        if (deleteReportBtn) {
            deleteReportBtn.classList.add('d-none');
            deleteReportBtn.style.setProperty('display', 'none', 'important');
        }
        const copyPhoneBtnEl = document.getElementById('copyDetailPhoneBtn');
        if (copyPhoneBtnEl) copyPhoneBtnEl.style.display = 'none';
    }

    if (backBtn) {
        backBtn.addEventListener('click', closeDetailView);
    }

    const btnPrevReport = document.getElementById('btnPrevReportDetail');
    const btnNextReport = document.getElementById('btnNextReportDetail');

    function updateDetailNavButtons() {
        if (btnPrevReport) btnPrevReport.disabled = (currentViewingIndex <= 0);
        if (btnNextReport) btnNextReport.disabled = (currentViewingIndex < 0 || currentViewingIndex >= filteredReports.length - 1);
    }

    btnPrevReport?.addEventListener('click', () => {
        if (currentViewingIndex > 0) {
            viewReport(filteredReports[currentViewingIndex - 1].id);
        }
    });

    btnNextReport?.addEventListener('click', () => {
        if (currentViewingIndex >= 0 && currentViewingIndex < filteredReports.length - 1) {
            viewReport(filteredReports[currentViewingIndex + 1].id);
        }
    });

    const modalShortcuts = document.getElementById('modal-shortcuts');
    const btnOpenShortcuts = document.getElementById('btnOpenShortcuts');
    const btnCloseShortcuts = document.getElementById('btn-close-shortcuts-modal');
    const btnCloseShortcutsFooter = document.getElementById('btn-close-shortcuts-footer');

    function openShortcutsModal() {
        const userMenu = document.getElementById('userMenuDropdown');
        const userBtn = document.getElementById('btnUserMenu');
        if (userMenu) userMenu.style.display = 'none';
        if (userBtn) userBtn.classList.remove('is-active');
        if (modalShortcuts) {
            const card = modalShortcuts.querySelector('.modal-card, .pro-card') || modalShortcuts;

            promoteTemporarily(card, 'transform, opacity', 250);
            modalShortcuts.style.display = 'flex';
        }
    }

    function closeShortcutsModal() {
        if (modalShortcuts) modalShortcuts.style.display = 'none';
    }

    btnOpenShortcuts?.addEventListener('click', openShortcutsModal);
    btnCloseShortcuts?.addEventListener('click', closeShortcutsModal);
    btnCloseShortcutsFooter?.addEventListener('click', closeShortcutsModal);
    modalShortcuts?.addEventListener('click', (e) => {
        if (e.target === modalShortcuts) closeShortcutsModal();
    });

    document.addEventListener('keydown', (e) => {
        const isEditing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

        if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
            e.preventDefault();
            const reportsTab = document.getElementById('tab-btn-reports');
            if (reportsTab && !reportsTab.classList.contains('active')) {
                reportsTab.click();
            }
            const searchEl = document.getElementById('search-tracking');
            if (searchEl) {
                searchEl.focus();
                searchEl.select();
            }
            return;
        }

        if (e.key === 'Escape') {
            const actionDropdown = document.getElementById('actionSearchDropdown');
            if (actionDropdown && actionDropdown.style.display !== 'none') {
                actionDropdown.style.display = 'none';
                const searchEl = document.getElementById('search-tracking');
                if (searchEl && document.activeElement === searchEl) {
                    searchEl.blur();
                }
                return;
            }

            if (modalShortcuts && modalShortcuts.style.display !== 'none') {
                closeShortcutsModal();
                return;
            }
            if (detailSection && detailSection.style.display === 'block') {
                closeDetailView();
                return;
            }

            document.querySelectorAll('.admin-modal-overlay').forEach(m => {
                if (m.id !== 'modal-concurrent-alert') m.style.display = 'none';
            });
            return;
        }

        if (!isEditing) {
            if (e.key === '?' || (e.shiftKey && e.key === '/')) {
                e.preventDefault();
                openShortcutsModal();
            } else if (e.key === '/') {
                e.preventDefault();
                const searchEl = document.getElementById('search-tracking');
                if (searchEl) {
                    searchEl.focus();
                    searchEl.select();
                }
            } else if (detailSection && detailSection.style.display === 'block') {
                if (e.key === 'r' || e.key === 'R') {
                    e.preventDefault();
                    const respInput = document.getElementById('admin_response_input');
                    if (respInput) {
                        respInput.focus();
                        respInput.scrollIntoView({ behavior: getScrollBehavior(), block: 'center' });
                    }
                } else if (e.key === 'n' || e.key === 'N') {
                    e.preventDefault();
                    if (currentViewingIndex >= 0 && currentViewingIndex < filteredReports.length - 1) {
                        viewReport(filteredReports[currentViewingIndex + 1].id);
                    }
                } else if (e.key === 'p' || e.key === 'P') {
                    e.preventDefault();
                    if (currentViewingIndex > 0) {
                        viewReport(filteredReports[currentViewingIndex - 1].id);
                    }
                }
            }
        }
    });

    document.getElementById('btnPrintDossierBtn')?.addEventListener('click', () => {
        if (!currentViewingReportId) return;
        showToast('در حال صدور و دریافت برگ پرونده بر اساس قالب ورد...');
        downloadAdminFile(`/api/admin/report/export-docx?id=${currentViewingReportId}`, `report_${currentViewingReportId}.docx`);
    });

    document.addEventListener('click', (e) => {
        const card = e.target.closest('.admin-file-card-item');
        if (!card) return;
        const href = card.getAttribute('href');
        if (!href) return;
        e.preventDefault();
        const nameEl = card.querySelector('.admin-file-card-name');
        const filename = nameEl ? nameEl.textContent.trim() : 'attachment';
        downloadAdminFile(href, filename);
    });

    let _elDetailSkeleton = null;
    let _elDetailActual = null;

    async function viewReport(id, preserveScroll = false, scrollToNewMessage = false) {
        currentViewingReportId = id;
        currentViewingIndex = filteredReports.findIndex(r => r.id === id);
        updateDetailNavButtons();

        if (!_elDetailSkeleton) _elDetailSkeleton = document.getElementById('report-detail-skeleton');
        if (!_elDetailActual) _elDetailActual = document.getElementById('report-detail-actual');

        if (listSection) listSection.style.display = 'none';
        if (filterContainer) filterContainer.style.display = 'none';
        if (bulkActionsToolbar) bulkActionsToolbar.style.display = 'none';
        reportsInboxSection?.classList.add('in-detail-view');
        reportsInboxSection?.classList.remove('popover-active');
        dashboardSection?.classList.remove('popover-active');
        if (detailSection) detailSection.style.display = 'block';
        const savedScrollY = window.scrollY;
        if (!preserveScroll) {
            if (_elDetailSkeleton) _elDetailSkeleton.classList.remove('d-none');
            if (_elDetailActual) _elDetailActual.classList.add('d-none');
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        }

        try {
            const response = await adminFetch(`/api/admin/report?id=${id}`);
            if (!response.ok) {
                if (_elDetailSkeleton) _elDetailSkeleton.classList.add('d-none');
                if (_elDetailActual) _elDetailActual.classList.remove('d-none');
                closeDetailView();
                showToast('خطا در دریافت جزئیات گزارش', 3500, 'error');
                return;
            }
            const data = await response.json();
            resetSessionTimer();

            const isNavahi = Boolean(currentAdmin && currentAdmin.role === 'navahi_manategh');
            const hasRegionalResp = isNavahi && Boolean(data.my_regional_response && data.my_regional_response.response_text && data.my_regional_response.response_text.trim() !== '');

            const repInAll = allReports.find(r => r.id === id);
            if (repInAll) {
                repInAll.is_read = true;
                repInAll.has_new_message = false;
                repInAll.has_regional_response = false;
                if (hasRegionalResp) {
                    repInAll.has_response = true;
                }
                if (!repInAll.read_by_name) {
                    repInAll.read_by_name = data.read_by_name || data.read_by || (currentAdmin ? (currentAdmin.full_name || currentAdmin.username) : '');
                }
            }
            const repInFiltered = filteredReports.find(r => r.id === id);
            if (repInFiltered) {
                repInFiltered.is_read = true;
                repInFiltered.has_new_message = false;
                repInFiltered.has_regional_response = false;
                if (hasRegionalResp) {
                    repInFiltered.has_response = true;
                }
                if (!repInFiltered.read_by_name) {
                    repInFiltered.read_by_name = data.read_by_name || data.read_by || (currentAdmin ? (currentAdmin.full_name || currentAdmin.username) : '');
                }
            }

            const rowEl = reportsBody.querySelector(`tr[data-report-id="${id}"]`);
            if (rowEl) {
                rowEl.classList.remove('row-new-message');
                rowEl.classList.remove('row-regional-response');
                const cellEl = rowEl.querySelector('.status-cell');
                if (cellEl) {
                    const hasResp = isNavahi
                        ? Boolean((repInAll && repInAll.has_response) || hasRegionalResp || data.has_response)
                        : Boolean((repInAll && (repInAll.has_response || (repInAll.admin_response && repInAll.admin_response.trim() !== ''))) || (data.admin_response && data.admin_response.trim() !== ''));
                    cellEl.innerHTML = '';
                    const wrap = document.createElement('div');
                    wrap.className = 'status-badges-wrap';
                    wrap.appendChild(createReportStatusBadge(hasResp, true, Boolean(repInAll && repInAll.is_forwarded)));
                    cellEl.appendChild(wrap);
                }
                const toggleBtn = rowEl.querySelector('.btn-toggle-read');
                if (toggleBtn) toggleBtn.remove();
            }

            updateKPICards();
            fetchNotifications();

            const shamsiDate = formatJalaliDateTime(data.created_at, true);
            const printCurrentDate = formatJalaliDateTime(getServerNow().toISOString(), true);

            document.getElementById('detail-tracking').textContent = data.tracking_code;
            document.getElementById('detail-date').textContent = shamsiDate;

            const printTrackingEl = document.getElementById('print-header-tracking');
            const printRegDateEl = document.getElementById('print-header-regdate');
            const printDateEl = document.getElementById('print-header-date');
            if (printTrackingEl) printTrackingEl.textContent = data.tracking_code;
            if (printRegDateEl) printRegDateEl.textContent = shamsiDate;
            if (printDateEl) printDateEl.textContent = printCurrentDate;

            const prioritySelect = document.getElementById('detail-priority-select');
            const priorityPrintEl = document.getElementById('detail-priority-print');
            const priorityLabels = {
                'normal': 'عادی',
                'urgent': 'فوری',
                'critical': 'آنی و ویژه'
            };

            const updatePriorityDisplay = (prio) => {
                if (priorityPrintEl) {
                    priorityPrintEl.textContent = priorityLabels[prio] || 'عادی';
                }
            };

            if (prioritySelect) {
                const isNavahiAdmin = Boolean(currentAdmin && currentAdmin.role === 'navahi_manategh');
                const prio = data.priority || 'normal';
                prioritySelect.value = prio;
                updatePriorityDisplay(prio);

                const customPriorityDropdown = document.querySelector('.admin-custom-dropdown[data-target="detail-priority-select"]');
                let fixedBadge = document.getElementById('detail-priority-badge');
                if (isNavahiAdmin) {
                    prioritySelect.style.display = 'none';
                    if (customPriorityDropdown) customPriorityDropdown.style.display = 'none';
                    if (!fixedBadge) {
                        fixedBadge = document.createElement('span');
                        fixedBadge.id = 'detail-priority-badge';
                        prioritySelect.parentNode.insertBefore(fixedBadge, prioritySelect);
                    }
                    fixedBadge.style.display = 'inline-flex';
                    if (prio === 'critical') {
                        fixedBadge.className = 'badge-priority badge-priority-critical';
                        fixedBadge.innerHTML = '<span class="priority-dot priority-dot-critical"></span>آنی';
                    } else if (prio === 'urgent') {
                        fixedBadge.className = 'badge-priority badge-priority-urgent';
                        fixedBadge.innerHTML = '<span class="priority-dot priority-dot-urgent"></span>فوری';
                    } else {
                        fixedBadge.className = 'badge-priority badge-priority-normal';
                        fixedBadge.innerHTML = '<span class="priority-dot priority-dot-normal"></span>عادی';
                    }
                    prioritySelect.onchange = null;
                } else {
                    prioritySelect.style.display = 'none';
                    if (customPriorityDropdown) {
                        customPriorityDropdown.style.display = '';
                        const ctrl = adminCustomSelectControllers.get('detail-priority-select');
                        if (ctrl) ctrl.sync();
                    }
                    if (fixedBadge) {
                        fixedBadge.style.display = 'none';
                    }
                    prioritySelect.disabled = false;
                    prioritySelect.style.cursor = '';
                    prioritySelect.style.opacity = '';
                    prioritySelect.title = '';
                    prioritySelect.onchange = async () => {
                        const newPrio = prioritySelect.value;
                        updatePriorityDisplay(newPrio);
                        try {
                            const res = await adminFetch('/api/admin/report/set-priority', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ report_id: id, priority: newPrio })
                            });
                            if (res.ok) {
                                showToast('اولویت پرونده با موفقیت تغییر یافت', 2500, 'success');
                                fetchReports().catch(err => { console.error('Reports refresh failed:', err); });
                            } else {
                                const errText = await res.text();
                                showToast(errText || 'خطا در تغییر اولویت', 3000, 'error');
                            }
                        } catch (err) {
                            showToast('خطا در ارتباط با سرور', 3000, 'error');
                        }
                    };
                }
            }

            const readAtTd = document.getElementById('detail-read-at');
            const adminName = data.read_by_name || data.read_by || (currentAdmin ? (currentAdmin.full_name || currentAdmin.username) : '');
            const readTimestamp = data.read_at || getServerNow().toISOString();
            const shamsiReadDate = formatJalaliDateTime(readTimestamp, true);
            const byText = adminName ? ` توسط ${adminName}` : '';

            readAtTd.textContent = `مشاهده شده در ${shamsiReadDate}${byText}`;
            readAtTd.className = 'detail-value rtl text-success';
            readAtTd.style.direction = 'rtl';

            document.getElementById('detail-category').textContent = data.category;
            document.getElementById('detail-type').textContent = data.report_type === 'anonymous' ? 'ناشناس' : 'با هویت';
            document.getElementById('detail-name').textContent = data.reporter_name || 'ثبت نشده';
            const phoneVal = (data.reporter_phone || '').trim();
            const hasPhone = Boolean(phoneVal && !['ندارد', 'ثبت نشده', 'بدون شماره تماس', '-', 'none', 'null'].includes(phoneVal) && !phoneVal.startsWith('[خطای') && /[\d\u0660-\u0669\u06F0-\u06F9]/.test(phoneVal));
            const detailPhoneEl = document.getElementById('detail-phone');
            if (detailPhoneEl) {
                detailPhoneEl.textContent = hasPhone ? phoneVal : (phoneVal && phoneVal !== 'ثبت نشده' ? phoneVal : 'ندارد');
                if (hasPhone) {
                    detailPhoneEl.classList.add('ltr');
                } else {
                    detailPhoneEl.classList.remove('ltr');
                }
            }
            const copyPhoneBtnEl = document.getElementById('copyDetailPhoneBtn');
            if (copyPhoneBtnEl) {
                copyPhoneBtnEl.style.display = hasPhone ? 'inline-flex' : 'none';
            }
            const detailDescEl = document.getElementById('detail-desc');
            if (detailDescEl) {
                const activeSearch = searchTracking ? searchTracking.value.trim() : '';
                if (activeSearch) {
                    detailDescEl.innerHTML = highlightSearchTerm(data.description, activeSearch);
                } else {
                    detailDescEl.textContent = data.description;
                }
            }

            updateClassificationUI(data, id);

            const messagesContainer = document.getElementById('detail-messages-container');
            const messagesList = document.getElementById('detail-messages-list');
            const messagesCountBadge = document.getElementById('detail-messages-count-badge');
            if (messagesContainer && messagesList) {
                messagesList.innerHTML = '';
                messagesContainer.classList.remove('d-none');

                const allItems = [];

                if (Array.isArray(data.messages) && data.messages.length > 0) {
                    let hasAdminInMessages = false;
                    data.messages.forEach(msg => {
                        const isReporter = msg.sender_type === 'reporter';
                        if (!isReporter) hasAdminInMessages = true;
                        const adminDisplayName = msg.admin_full_name || msg.admin_username || '';
                        const adminName = adminDisplayName ? ` (${escapeHTML(adminDisplayName)})` : '';
                        allItems.push({
                            sender_type: msg.sender_type,
                            is_official_response: !isReporter,
                            sender_title: isReporter ? 'گزارش‌دهنده' : ('پاسخ اداره حراست' + adminName),
                            message: msg.message,
                            created_at: msg.created_at
                        });
                    });
                    if (!hasAdminInMessages && data.admin_response && data.admin_response.trim() !== '') {
                        const respondedByTitle = data.responded_by ? ` (ثبت توسط ${escapeHTML(data.responded_by)})` : '';
                        allItems.push({
                            sender_type: 'admin',
                            is_official_response: true,
                            sender_title: 'پاسخ و نتیجه بررسی اداره حراست' + respondedByTitle,
                            message: data.admin_response.trim(),
                            created_at: data.responded_at || data.created_at
                        });
                    }
                } else if (data.admin_response && data.admin_response.trim() !== '') {
                    const respondedByTitle = data.responded_by ? ` (ثبت توسط ${escapeHTML(data.responded_by)})` : '';
                    allItems.push({
                        sender_type: 'admin',
                        is_official_response: true,
                        sender_title: 'پاسخ و نتیجه بررسی اداره حراست' + respondedByTitle,
                        message: data.admin_response.trim(),
                        created_at: data.responded_at || data.created_at
                    });
                }

                allItems.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));

                if (messagesCountBadge) {
                    messagesCountBadge.textContent = allItems.length > 0 ? `${toPersianNum(allItems.length)} مورد ثبت‌شده` : 'فاقد پاسخ یا پیام تکمیلی';
                }

                if (allItems.length > 0) {
                    allItems.forEach(item => {
                        const isReporter = item.sender_type === 'reporter';
                        const row = document.createElement('div');
                        row.className = `nexus-bubble-row ${isReporter ? 'nexus-row-reporter' : 'nexus-row-admin'}`;

                        const userSvg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>';
                        const shieldSvg = '<svg viewBox="0 0 31.694 31.694" width="16" height="16" fill="currentColor"><path d="M23.112,9.35c-4.473,2.742-7.697,6.205-9.006,7.744l-3.361-2.633c-0.089-0.064-1.934,1.574-1.885,1.625l6.121,6.223 c0.045,0.051,0.107,0.074,0.174,0.074c0.012,0,0.031,0,0.047-0.004c0.08-0.018,0.148-0.072,0.178-0.152 c0.986-2.521,4.242-7.799,8.4-11.627c0.074-0.07,0.1-0.18,0.059-0.275C23.838,10.324,23.174,9.312,23.112,9.35z"/><path d="M27.126,3.842c-9.268,0-10.836-3.518-10.85-3.551C16.208,0.119,16.04,0.004,15.85,0c0,0-0.004,0-0.008,0 c-0.184,0-0.354,0.115-0.428,0.283C15.403,0.32,13.801,3.842,4.568,3.842c-0.258,0-0.462,0.209-0.462,0.461v15.764 c0,6.453,11.084,11.383,11.553,11.59c0.062,0.027,0.121,0.037,0.188,0.037c0.061,0,0.127-0.01,0.186-0.037 c0.473-0.207,11.555-5.137,11.555-11.59V4.303C27.586,4.051,27.381,3.842,27.126,3.842z M25.038,19.15 c0,5.049-8.678,8.912-9.047,9.072c-0.045,0.023-0.098,0.031-0.145,0.031c-0.051,0-0.098-0.008-0.146-0.031 c-0.365-0.16-9.046-4.023-9.046-9.072V6.811c0-0.199,0.161-0.363,0.362-0.363c7.229,0,8.482-2.756,8.494-2.783 c0.057-0.133,0.189-0.223,0.334-0.223c0.002,0,0.006,0,0.006,0c0.148,0.002,0.279,0.092,0.332,0.229 c0.012,0.025,1.24,2.777,8.494,2.777c0.201,0,0.361,0.164,0.361,0.363L25.038,19.15L25.038,19.15z"/></svg>';

                        const avatarSvg = isReporter ? userSvg : shieldSvg;
                        const avatarClass = isReporter ? 'nexus-avatar-reporter' : 'nexus-avatar-admin';
                        const bubbleCardClass = isReporter ? 'nexus-bubble-reporter' : (item.is_official_response ? 'nexus-bubble-admin nexus-bubble-official' : 'nexus-bubble-admin');

                        const timeStr = item.created_at ? formatJalaliDateTime(item.created_at) : '';

                        row.innerHTML = `
                            <div class="nexus-bubble-unit">
                                <div class="nexus-bubble-avatar ${avatarClass}" title="${escapeHTML(item.sender_title)}">
                                    ${avatarSvg}
                                </div>
                                <div class="nexus-bubble-card ${bubbleCardClass}">
                                    <div class="nexus-bubble-top">
                                        <span class="nexus-bubble-sender">${escapeHTML(item.sender_title)}</span>
                                        ${timeStr ? `<span class="nexus-bubble-timestamp">${timeStr}</span>` : ''}
                                    </div>
                                    <div class="nexus-bubble-body">${escapeHTML(item.message).replace(/\n/g, '<br>')}</div>
                                </div>
                            </div>
                        `;
                        messagesList.appendChild(row);
                    });
                } else {
                    const emptyCard = document.createElement('div');
                    emptyCard.className = 'nexus-chat-empty';
                    emptyCard.innerHTML = `
                        <div class="nexus-chat-empty-icon">
                            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                            </svg>
                        </div>
                        <span class="nexus-chat-empty-title">هنوز گفتگو یا پاسخی در این پرونده ثبت نشده است</span>
                        <span class="nexus-chat-empty-sub">پیام‌های تکمیلی واصله از گزارش‌دهنده و پاسخ‌های رسمی صادرشده توسط حراست در این بخش به صورت یکپارچه و به ترتیب زمانی نمایش داده می‌شوند.</span>
                    `;
                    messagesList.appendChild(emptyCard);
                }
            }

            const notesInput = document.getElementById('detail-internal-notes-input');
            const printNotesText = document.getElementById('print-internal-notes-text');
            const saveNotesBtn = document.getElementById('btnSaveInternalNotes');
            const notesStatus = document.getElementById('internalNotesStatusMsg');

            const internalNotesVal = data.internal_notes || '';
            if (notesInput) notesInput.value = internalNotesVal;
            if (printNotesText) printNotesText.textContent = internalNotesVal || 'فاقد یادداشت محرمانه داخلی.';
            if (notesStatus) notesStatus.style.display = 'none';

            if (saveNotesBtn) {
                if (isNavahi) {
                    if (notesInput) {
                        notesInput.readOnly = true;
                        notesInput.placeholder = ' ';
                    }
                    saveNotesBtn.style.display = 'none';
                } else {
                    if (notesInput) {
                        notesInput.readOnly = false;
                        notesInput.placeholder = ' ';
                    }
                    saveNotesBtn.style.display = '';
                    saveNotesBtn.disabled = false;
                    saveNotesBtn.style.opacity = '';
                    saveNotesBtn.style.cursor = '';
                    saveNotesBtn.onclick = async () => {
                        window.AdminActionButton?.setLoading(saveNotesBtn, true);
                        try {
                            const notesVal = notesInput ? notesInput.value.trim() : '';
                            const res = await adminFetch('/api/admin/report/internal-notes', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ report_id: id, internal_notes: notesVal, notes: notesVal })
                            });
                            if (res.ok) {
                                showToast('یادداشت محرمانه ذخیره و رمزنگاری شد');
                                if (printNotesText) printNotesText.textContent = notesVal || 'فاقد یادداشت محرمانه داخلی.';
                                if (notesStatus) {
                                    notesStatus.className = 'response-box badge-read';
                                    notesStatus.textContent = 'یادداشت محرمانه با موفقیت در بانک اطلاعاتی رمزنگاری و ثبت گردید.';
                                    notesStatus.style.display = 'block';
                                }
                            } else {
                                const err = await res.text();
                                showToast(err || 'خطا در ذخیره یادداشت', 3500, 'error');
                            }
                        } catch (err) {
                            showToast('خطای ارتباط با سرور', 3500, 'error');
                        } finally {
                            window.AdminActionButton?.setLoading(saveNotesBtn, false);
                        }
                    };
                }
            }

            const attachmentTd = document.getElementById('detail-attachment');
            attachmentTd.innerHTML = '';

            const formatAdminFileSize = (bytes) => {
                if (!bytes || bytes === 0) return '';
                const k = 1024;
                const sizes = ['بایت', 'کیلوبایت', 'مگابایت'];
                const i = Math.floor(Math.log(bytes) / Math.log(k));
                const formatted = parseFloat((bytes / Math.pow(k, i)).toFixed(1));
                return `${toPersianNum(formatted)} ${sizes[i]}`;
            };

            function renderAdminFileCard(fileName, mimeType = '', sizeClass = '') {
                const rawExt = fileName && fileName.includes('.') ? fileName.split('.').pop() : '';
                const ext = rawExt.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toLowerCase();
                let format = 'doc';
                let bannerText = ext ? ext.toUpperCase() : 'DOC';

                if (ext === 'pdf' || (mimeType && mimeType.includes('pdf'))) {
                    format = 'pdf';
                    bannerText = 'PDF';
                } else if (ext === 'png' || mimeType === 'image/png') {
                    format = 'png';
                    bannerText = 'PNG';
                } else if (['jpg', 'jpeg'].includes(ext) || mimeType === 'image/jpeg') {
                    format = 'jpg';
                    bannerText = 'JPG';
                } else if (['webp', 'gif', 'bmp', 'svg'].includes(ext) || (mimeType && mimeType.startsWith('image/'))) {
                    format = 'img';
                    bannerText = ext ? ext.toUpperCase() : 'IMG';
                } else if (['zip', '7z'].includes(ext) || (mimeType && mimeType.includes('zip'))) {
                    format = 'zip';
                    bannerText = 'ZIP';
                } else if (ext === 'rar' || (mimeType && mimeType.includes('rar'))) {
                    format = 'rar';
                    bannerText = 'RAR';
                } else if (['xls', 'xlsx'].includes(ext) || (mimeType && (mimeType.includes('spreadsheet') || mimeType.includes('excel')))) {
                    format = 'xls';
                    bannerText = ext === 'xlsx' ? 'XLSX' : 'XLS';
                } else if (['doc', 'docx'].includes(ext) || (mimeType && mimeType.includes('word'))) {
                    format = 'doc';
                    bannerText = ext === 'docx' ? 'DOCX' : 'DOC';
                } else if (ext === 'txt' || (mimeType && mimeType.startsWith('text/'))) {
                    format = 'txt';
                    bannerText = 'TXT';
                } else if (['mp4', 'mkv', 'avi', 'mov', 'webm'].includes(ext) || (mimeType && mimeType.startsWith('video/'))) {
                    format = 'video';
                    bannerText = 'VIDEO';
                }

                let placeholder = '';
                if (format === 'xls') {
                    placeholder = `
                        <div class="file-ph-grid">
                            <div class="file-ph-grid-row"><div class="file-ph-grid-cell head"></div><div class="file-ph-grid-cell head"></div><div class="file-ph-grid-cell head"></div></div>
                            <div class="file-ph-grid-row"><div class="file-ph-grid-cell"></div><div class="file-ph-grid-cell"></div><div class="file-ph-grid-cell"></div></div>
                            <div class="file-ph-grid-row"><div class="file-ph-grid-cell"></div><div class="file-ph-grid-cell"></div><div class="file-ph-grid-cell"></div></div>
                            <div class="file-ph-grid-row"><div class="file-ph-grid-cell"></div><div class="file-ph-grid-cell"></div></div>
                        </div>
                    `;
                } else if (format === 'zip' || format === 'rar') {
                    placeholder = `
                        <div class="file-ph-zipper">
                            <div class="file-ph-zip-tooth-row"><span class="file-ph-zip-tooth"></span><span class="file-ph-zip-gap"></span></div>
                            <div class="file-ph-zip-tooth-row"><span class="file-ph-zip-gap"></span><span class="file-ph-zip-tooth"></span></div>
                            <div class="file-ph-zip-tooth-row"><span class="file-ph-zip-tooth"></span><span class="file-ph-zip-gap"></span></div>
                            <div class="file-ph-zip-tooth-row"><span class="file-ph-zip-gap"></span><span class="file-ph-zip-tooth"></span></div>
                            <div class="file-ph-zip-tooth-row"><span class="file-ph-zip-tooth"></span><span class="file-ph-zip-gap"></span></div>
                            <div class="file-ph-zip-tooth-row"><span class="file-ph-zip-gap"></span><span class="file-ph-zip-tooth"></span></div>
                            <div class="file-ph-zip-tooth-row"><span class="file-ph-zip-tooth"></span><span class="file-ph-zip-gap"></span></div>
                            <div class="file-ph-zip-tooth-row"><span class="file-ph-zip-gap"></span><span class="file-ph-zip-tooth"></span></div>
                        </div>
                    `;
                } else if (format === 'png' || format === 'jpg' || format === 'img') {
                    placeholder = `
                        <div class="file-ph-image">
                            <div class="file-ph-img-frame"><div class="file-ph-img-sun"></div></div>
                            <div class="file-ph-bar muted w-40"></div>
                            <div class="file-ph-bar muted w-70"></div>
                        </div>
                    `;
                } else if (format === 'video') {
                    placeholder = `
                        <div class="file-ph-video">
                            <div class="file-ph-video-frame"><div class="file-ph-play-tri"></div></div>
                            <div class="file-ph-bar muted w-40"></div>
                            <div class="file-ph-bar muted w-70"></div>
                        </div>
                    `;
                } else {
                    placeholder = `
                        <div class="file-ph-lines">
                            <div class="file-ph-line-row"><div class="file-ph-bar w-50"></div></div>
                            <div class="file-ph-line-row"><div class="file-ph-bar muted w-33"></div><div class="file-ph-bar muted w-33"></div></div>
                            <div class="file-ph-line-row"><div class="file-ph-bar w-50"></div><div class="file-ph-bar muted w-33"></div></div>
                            <div class="file-ph-line-row"><div class="file-ph-bar muted w-33"></div><div class="file-ph-bar muted w-33"></div></div>
                            <div class="file-ph-line-row"><div class="file-ph-bar muted w-33"></div><div class="file-ph-bar muted w-50"></div></div>
                        </div>
                    `;
                }

                return `
                    <div class="file-card-preview ${sizeClass}" data-format="${format}" aria-hidden="true">
                        <span class="file-card-banner file-banner-${format}">${escapeHTML(bannerText)}</span>
                        <div class="file-card-sheet">
                            ${placeholder}
                        </div>
                    </div>
                `;
            }

            if (data.attachments && data.attachments.length > 0) {
                const wrapper = document.createElement('div');
                wrapper.className = 'admin-attachments-wrapper';

                const grid = document.createElement('div');
                grid.className = 'admin-file-cards-grid';

                if (data.attachments.length > 1) {
                    const totalBytes = data.attachments.reduce((sum, f) => sum + (f.file_size || 0), 0);
                    const totalSizeText = totalBytes > 0 ? ` • مجموع: ${formatAdminFileSize(totalBytes)}` : '';
                    const card = document.createElement('a');
                    card.className = 'admin-file-card-item';
                    card.href = `/api/admin/download?id=${id}`;
                    card.setAttribute('data-tooltip', 'دانلود یکجای تمامی مدارک پیوست به صورت فایل فشرده ZIP');
                    card.innerHTML = `
                        ${renderAdminFileCard('attachments.zip', 'application/zip', 'card-lg')}
                        <div class="admin-file-card-info">
                            <p class="admin-file-card-name" dir="auto">دانلود پیوست‌های گزارش (فایل فشرده)</p>
                            <p class="admin-file-card-meta">${toPersianNum(data.attachments.length)} فایل ضمیمه${totalSizeText}</p>
                        </div>
                        <div class="admin-file-card-download-btn" aria-hidden="true">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                <polyline points="7 10 12 15 17 10"></polyline>
                                <line x1="12" y1="15" x2="12" y2="3"></line>
                            </svg>
                        </div>
                    `;
                    grid.appendChild(card);
                } else {
                    const att = data.attachments[0];
                    const nameText = att.file_name || 'فایل ضمیمه';
                    const szText = att.file_size ? formatAdminFileSize(att.file_size) : '';
                    const rawExtText = nameText.includes('.') ? nameText.split('.').pop() : '';
                    const cleanExtText = rawExtText.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'FILE';
                    const metaStr = szText ? `${szText} • ${cleanExtText}` : cleanExtText;

                    const card = document.createElement('a');
                    card.className = 'admin-file-card-item';
                    card.href = `/api/admin/download?id=${id}&file_id=${att.id}`;
                    card.setAttribute('data-tooltip', `دانلود مستقیم: ${escapeHTML(nameText)}`);
                    card.innerHTML = `
                        ${renderAdminFileCard(nameText, att.mime_type, 'card-lg')}
                        <div class="admin-file-card-info">
                            <p class="admin-file-card-name" title="${escapeHTML(nameText)}" dir="auto">${escapeHTML(nameText)}</p>
                            <p class="admin-file-card-meta">${escapeHTML(metaStr)}</p>
                        </div>
                        <div class="admin-file-card-download-btn" aria-hidden="true">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                <polyline points="7 10 12 15 17 10"></polyline>
                                <line x1="12" y1="15" x2="12" y2="3"></line>
                            </svg>
                        </div>
                    `;
                    grid.appendChild(card);
                }

                wrapper.appendChild(grid);
                attachmentTd.appendChild(wrapper);
            } else if (data.has_attachment) {
                const grid = document.createElement('div');
                grid.className = 'admin-file-cards-grid';
                const card = document.createElement('a');
                card.className = 'admin-file-card-item';
                card.href = `/api/admin/download?id=${id}`;
                card.setAttribute('data-tooltip', 'دانلود فایل ضمیمه گزارش (فایل فشرده)');
                card.innerHTML = `
                    ${renderAdminFileCard('attachment.zip', 'application/zip', 'card-lg')}
                    <div class="admin-file-card-info">
                        <p class="admin-file-card-name" dir="auto">دانلود فایل ضمیمه گزارش (فایل فشرده)</p>
                        <p class="admin-file-card-meta">پیوست گزارش • ZIP</p>
                    </div>
                    <div class="admin-file-card-download-btn" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="7 10 12 15 17 10"></polyline>
                            <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                    </div>
                `;
                grid.appendChild(card);
                attachmentTd.appendChild(grid);
            } else {
                attachmentTd.textContent = 'ندارد';
            }

            const existingBox = document.getElementById('existing-response-box');
            const responseTextEl = document.getElementById('detail-admin-response-text');
            const metaInfoEl = document.getElementById('response-meta-info');
            const responseInput = document.getElementById('admin_response_input');
            const statusMsg = document.getElementById('responseStatusMsg');
            const printNoRespEl = document.getElementById('print-no-response-placeholder');

            if (statusMsg) statusMsg.style.display = 'none';

            if (data.admin_response && data.admin_response.trim() !== '') {
                responseTextEl.textContent = data.admin_response;
                if (responseInput) responseInput.value = '';

                let respDateStr = '';
                if (data.responded_at) {
                    respDateStr = formatJalaliDateTime(data.responded_at, false);
                }

                metaInfoEl.textContent = `ثبت پاسخ توسط: ${data.responded_by || 'حراست'}  |  تاریخ ثبت پاسخ: ${respDateStr || 'ثبت نشده'}`;
                existingBox.style.display = 'none';
                if (printNoRespEl) printNoRespEl.style.display = 'none';
            } else {
                existingBox.style.display = 'none';
                responseTextEl.textContent = '';
                if (responseInput) responseInput.value = '';
                if (printNoRespEl) printNoRespEl.style.display = 'block';
            }

            const adminCannedWrapper = document.getElementById('admin-canned-wrapper');
            const regionalCannedWrapper = document.getElementById('regional-canned-wrapper');
            const submitRespBtn = document.getElementById('submitResponseBtn');
            const adminRespForm = document.getElementById('adminResponseForm');
            const responseHeading = document.getElementById('detail-response-heading');
            const detailRespContainer = document.querySelector('.detail-response-container');

            if (isNavahi) {
                if (adminRespForm) adminRespForm.style.display = 'none';
                if (adminCannedWrapper) adminCannedWrapper.style.display = 'none';
                if (regionalCannedWrapper) regionalCannedWrapper.style.display = '';

                const hasFinalResponse = Boolean(data.admin_response && data.admin_response.trim() !== '');
                if (hasFinalResponse) {
                    if (detailRespContainer) detailRespContainer.style.display = '';
                    if (responseHeading) responseHeading.textContent = '۲. پاسخ نهایی اداره کل حراست به گزارش‌دهنده:';
                    if (existingBox) existingBox.style.display = 'none';
                } else {
                    if (detailRespContainer) detailRespContainer.style.display = 'none';
                }
            } else {
                if (detailRespContainer) detailRespContainer.style.display = '';
                if (responseHeading) responseHeading.textContent = '۲. ارسال پاسخ رسمی به گزارش‌دهنده:';
                if (adminRespForm) adminRespForm.style.display = '';
                if (adminCannedWrapper) adminCannedWrapper.style.display = '';
                if (regionalCannedWrapper) regionalCannedWrapper.style.display = 'none';
                if (responseInput) {
                    responseInput.readOnly = false;
                    responseInput.placeholder = ' ';
                }
                if (submitRespBtn) {
                    submitRespBtn.disabled = false;
                    submitRespBtn.style.opacity = '';
                    submitRespBtn.style.cursor = '';
                }
            }

            const regionalSection = document.getElementById('detail-regional-responses-container');
            const regionalCentralView = document.getElementById('regional-responses-central-view');
            const regionalSideView = document.getElementById('regional-responses-side-view');
            const regionalList = document.getElementById('regional-responses-list');

            if (regionalSection) {
                regionalSection.style.display = 'block';

                if (!isNavahi) {

                    if (regionalCentralView) regionalCentralView.style.display = 'block';
                    if (regionalSideView) regionalSideView.style.display = 'none';

                    if (regionalList) {
                        regionalList.innerHTML = '';
                        if (data.regional_responses && data.regional_responses.length > 0) {
                            data.regional_responses.forEach(rr => {
                                const card = document.createElement('div');
                                card.className = 'regional-response-card';
                                const timeFa = rr.responded_at ? formatJalaliDateTime(rr.responded_at, true) : 'ثبت‌شده';
                                card.innerHTML = `
                                    <div class="regional-response-card-header">
                                        <div class="regional-card-author">
                                            <span class="badge-regional font-bold">${escapeHTML(rr.recipient_title || 'حراست ناحیه/منطقه')}</span>
                                            <span class="regional-card-name">${escapeHTML(rr.recipient_name || rr.recipient_username)}</span>
                                        </div>
                                        <div class="regional-card-date font-tahoma ltr">
                                            <span>تاریخ ارسال:</span>
                                            <strong>${timeFa}</strong>
                                        </div>
                                    </div>
                                    <div class="regional-card-body">${escapeHTML(rr.response_text)}</div>
                                `;
                                regionalList.appendChild(card);
                            });
                        } else {
                            regionalList.innerHTML = `
                                <div class="regional-responses-empty">
                                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-bottom: 6px; opacity: 0.65;">
                                        <circle cx="12" cy="12" r="10"></circle>
                                        <polyline points="12 6 12 12 16 14"></polyline>
                                    </svg>
                                    <div>هنوز پاسخی از سوی کارشناسان نواحی و مناطق برای این پرونده ثبت نگردیده است.</div>
                                </div>
                            `;
                        }
                    }
                } else {

                    if (regionalCentralView) regionalCentralView.style.display = 'none';
                    if (regionalSideView) regionalSideView.style.display = 'block';

                    const prevCard = document.getElementById('regional-previous-response-card');
                    const prevTime = document.getElementById('regional-previous-time');
                    const prevText = document.getElementById('regional-previous-text');
                    const regionalInput = document.getElementById('regional_response_input');
                    const regionalStatus = document.getElementById('regionalResponseStatusMsg');

                    if (regionalStatus) regionalStatus.style.display = 'none';

                    if (data.my_regional_response && data.my_regional_response.response_text) {
                        if (prevCard) prevCard.style.display = 'block';
                        if (prevTime) prevTime.textContent = data.my_regional_response.responded_at ? formatJalaliDateTime(data.my_regional_response.responded_at, true) : '';
                        if (prevText) prevText.textContent = data.my_regional_response.response_text;
                        if (regionalInput) regionalInput.value = data.my_regional_response.response_text;
                    } else {
                        if (prevCard) prevCard.style.display = 'none';
                        if (regionalInput) regionalInput.value = '';
                    }
                }
            }

            const deleteReportBtn = document.getElementById('btnDeleteReportSuperuser');
            if (deleteReportBtn) {
                const isSuper = Boolean(currentAdmin && (currentAdmin.is_superuser === true || currentAdmin.role === 'superuser'));
                if (isSuper) {
                    deleteReportBtn.classList.remove('d-none');
                    deleteReportBtn.style.setProperty('display', 'inline-flex', 'important');
                    deleteReportBtn.onclick = () => {
                        deleteReportPermanently(id, data.tracking_code, true, deleteReportBtn);
                    };
                } else {
                    deleteReportBtn.classList.add('d-none');
                    deleteReportBtn.style.setProperty('display', 'none', 'important');
                    deleteReportBtn.onclick = null;
                }
            }

            const btnForwardDetail = document.getElementById('btnForwardReportDetail');
            const canForward = currentAdmin && (currentAdmin.role === 'edare_kol' || currentAdmin.role === 'raees_herasat' || currentAdmin.role === 'superuser' || currentAdmin.is_superuser);
            if (btnForwardDetail) {
                if (canForward) {
                    btnForwardDetail.classList.remove('d-none');
                    btnForwardDetail.onclick = () => openForwardModal(id, data.tracking_code);
                } else {
                    btnForwardDetail.classList.add('d-none');
                }
            }

            const btnHistoryDetail = document.getElementById('btnHistoryReportDetail');
            if (btnHistoryDetail) {
                btnHistoryDetail.onclick = () => openForwardHistoryModal(id, data.tracking_code);
            }

            listSection.style.display = "none";
            if (filterContainer) filterContainer.style.display = 'none';
            if (bulkActionsToolbar) bulkActionsToolbar.style.display = 'none';
            reportsInboxSection?.classList.add('in-detail-view');
            if (_elDetailSkeleton) _elDetailSkeleton.classList.add('d-none');
            if (_elDetailActual) _elDetailActual.classList.remove('d-none');
            if (window.TatweelTypography) window.TatweelTypography.recheckOverflow();

            if (notesInput) makeTextareaAutoExpand(notesInput);
            if (responseInput) makeTextareaAutoExpand(responseInput);
            const regionalTextarea = document.getElementById('regional_response_input');
            if (regionalTextarea) makeTextareaAutoExpand(regionalTextarea);

            if (!data.is_read) {
                toggleReadStatus(id, false);
            }

            if (scrollToNewMessage) {
                const msgList = document.getElementById('detail-messages-list');
                const lastBubble = msgList ? msgList.querySelector('.nexus-bubble-row:last-child') : null;
                if (lastBubble) {
                    if (msgList) msgList.scrollTop = msgList.scrollHeight;
                    requestAnimationFrame(() => {
                        lastBubble.scrollIntoView({ behavior: getScrollBehavior(), block: 'start' });
                        const bubbleCard = lastBubble.querySelector('.nexus-bubble-card');
                        if (bubbleCard) {
                            bubbleCard.classList.add('nexus-bubble-highlight');
                            setTimeout(() => bubbleCard.classList.remove('nexus-bubble-highlight'), 2200);
                        }
                    });
                } else if (preserveScroll) {
                    window.scrollTo({ top: savedScrollY, behavior: 'instant' });
                }
            } else if (preserveScroll) {
                window.scrollTo({ top: savedScrollY, behavior: 'instant' });
            }
        } catch (error) {
            console.error('Error opening report modal:', error);
            if (_elDetailSkeleton) _elDetailSkeleton.classList.add('d-none');
            if (_elDetailActual) _elDetailActual.classList.remove('d-none');
            if (!preserveScroll) {
                closeDetailView();
            }
            showToast('خطا در بارگذاری اطلاعات پرونده', 3500, 'error');
        }
    }

    const regionalResponseForm = document.getElementById('regionalResponseForm');
    regionalResponseForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!currentViewingReportId) return;

        const regionalInput = document.getElementById('regional_response_input');
        const submitBtn = document.getElementById('btnSubmitRegionalResponse');
        const statusMsg = document.getElementById('regionalResponseStatusMsg');

        const text = regionalInput ? regionalInput.value.trim() : '';
        if (!text) {
            showToast('لطفاً متن گزارش و نتیجه بررسی را وارد فرمایید.', 3500, 'error');
            return;
        }

        const btnText = submitBtn?.querySelector('.btn-text');
        const spinner = submitBtn?.querySelector('.btn-spinner');
        if (submitBtn) submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال ارسال...';
        if (spinner) spinner.classList.remove('d-none');
        if (statusMsg) statusMsg.style.display = 'none';

        try {
            const res = await adminFetch('/api/admin/report/regional-response', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ report_id: currentViewingReportId, response: text })
            });

            if (!res.ok) {
                const err = await res.text();
                throw new Error(err || 'خطا در ثبت و ارسال گزارش');
            }

            const data = await res.json();
            showToast(data.message || 'گزارش بررسی با موفقیت برای اداره کل ارسال گردید.');
            if (statusMsg) {
                statusMsg.className = 'response-box badge-read';
                statusMsg.textContent = data.message || 'گزارش بررسی با موفقیت برای اداره کل ارسال شد.';
                statusMsg.style.display = 'block';
            }
            const repInAll = allReports.find(r => r.id === currentViewingReportId);
            if (repInAll) {
                repInAll.has_response = true;
            }
            const repInFiltered = filteredReports.find(r => r.id === currentViewingReportId);
            if (repInFiltered) {
                repInFiltered.has_response = true;
            }
            updateKPICards();
            viewReport(currentViewingReportId, true);
        } catch (err) {
            showToast(err.message || 'خطای ارتباط با سرور', 4000, 'error');
            if (statusMsg) {
                statusMsg.className = 'response-box badge-unread';
                statusMsg.textContent = err.message || 'خطای ارتباط با سرور.';
                statusMsg.style.display = 'block';
            }
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            if (btnText) btnText.textContent = 'ارسال گزارش بررسی به اداره کل';
            if (spinner) spinner.classList.add('d-none');
        }
    });

    async function deleteReportPermanently(reportId, trackingCode, isInsideDetail = false, buttonEl = null) {
        if (!currentAdmin || !currentAdmin.is_superuser) {
            showToast('تنها پشتیبانی سامانه مجاز به حذف پرونده می‌باشد.', 3000, 'warning');
            return;
        }

        const confirmed = await showConfirmDialog({
            title: 'حذف دائمی و غیرقابل بازگشت پرونده',
            description: `اخطار امنیتی پشتیبانی سامانه: آیا از حذف دائمی پرونده [${trackingCode || reportId}] و کلیه فایل‌های ضمیمه آن از سرور و پایگاه داده اطمینان دارید؟ این عملیات غیرقابل بازگشت است و در لاگ‌های بازرسی ثبت می‌گردد.`,
            confirmText: 'بله، حذف دائمی پرونده',
            cancelText: 'انصراف',
            variant: 'danger',
            iconType: 'trash'
        });
        if (!confirmed) return;

        const targetBtn = buttonEl || (isInsideDetail ? document.getElementById('btnDeleteReportSuperuser') : null);
        await window.AdminActionButton?.playDelete(targetBtn);

        const rowEl = targetBtn?.closest('tr') || reportsBody?.querySelector(`tr[data-report-id="${reportId}"]`);
        if (rowEl) {
            rowEl.classList.add('row-deleting');
            await new Promise(resolve => setTimeout(resolve, 220));
        }

        const savedIndex = allReports.findIndex(r => r.id === reportId);
        const savedReport = savedIndex >= 0 ? allReports[savedIndex] : null;
        if (savedIndex >= 0) allReports.splice(savedIndex, 1);
        pendingReportDeletions.add(reportId);
        selectedReportIds.delete(reportId);
        updateKPICards();
        applyFilters();
        updateBulkToolbar();

        if (isInsideDetail && backBtn) backBtn.click();

        let undone = false;
        let committing = false;
        let deleteTimer = null;

        const restoreReport = () => {
            if (undone || committing) return;
            undone = true;
            clearTimeout(deleteTimer);
            pendingReportDeletions.delete(reportId);
            if (savedReport) {
                if (savedIndex >= 0 && savedIndex <= allReports.length) {
                    allReports.splice(savedIndex, 0, savedReport);
                } else {
                    allReports.unshift(savedReport);
                }
            }
            updateKPICards();
            applyFilters();
            showToast('حذف پرونده لغو شد.', 2500, 'info');
        };

        showToast({
            title: 'پرونده حذف شد',
            description: `پرونده [${trackingCode || reportId}] حذف شد.`,
            type: 'info',
            duration: 6000,
            action: { label: 'بازگشت', onClick: restoreReport }
        });

        deleteTimer = setTimeout(async () => {
            if (undone) return;
            committing = true;
            try {
                const response = await adminFetch('/api/admin/report/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ report_id: reportId })
                });

                if (!response.ok) {
                    const errText = await response.text();
                    throw new Error(errText || 'خطا در حذف پرونده');
                }

                const data = await response.json();
                pendingReportDeletions.delete(reportId);
                showToast(data.message || 'پرونده با موفقیت حذف گردید', 'success');
            } catch (err) {
                pendingReportDeletions.delete(reportId);
                undone = true;
                if (savedReport) {
                    if (savedIndex >= 0 && savedIndex <= allReports.length) {
                        allReports.splice(savedIndex, 0, savedReport);
                    } else {
                        allReports.unshift(savedReport);
                    }
                }
                updateKPICards();
                applyFilters();
                showToast('خطا در اجرای عملیات حذف: ' + err.message, 4000, 'error');
            }
        }, 6000);
    }

    async function toggleReadStatus(id, shouldRefresh = true) {
        try {
            const payload = { report_id: id };
            const response = await adminFetch('/api/admin/toggle-read', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.ok) {
                resetSessionTimer();

                const repInAll = allReports.find(r => r.id === id);
                if (repInAll) {
                    repInAll.is_read = true;
                    repInAll.has_new_message = false;
                    repInAll.has_regional_response = false;
                    if (!repInAll.read_by_name && currentAdmin) {
                        repInAll.read_by_name = currentAdmin.full_name || currentAdmin.username;
                    }
                }
                const repInFiltered = filteredReports.find(r => r.id === id);
                if (repInFiltered) {
                    repInFiltered.is_read = true;
                    repInFiltered.has_new_message = false;
                    repInFiltered.has_regional_response = false;
                    if (!repInFiltered.read_by_name && currentAdmin) {
                        repInFiltered.read_by_name = currentAdmin.full_name || currentAdmin.username;
                    }
                }

                const rowEl = reportsBody.querySelector(`tr[data-report-id="${id}"]`);
                if (rowEl) {
                    rowEl.classList.remove('row-new-message');
                    rowEl.classList.remove('row-regional-response');
                    const cellEl = rowEl.querySelector('.status-cell');
                    if (cellEl) {
                        const isNavahi = Boolean(currentAdmin && currentAdmin.role === 'navahi_manategh');
                        const hasResp = isNavahi
                            ? Boolean(repInAll && repInAll.has_response)
                            : Boolean(repInAll && (repInAll.has_response || (repInAll.admin_response && repInAll.admin_response.trim() !== '')));
                        cellEl.innerHTML = '';
                        const wrap = document.createElement('div');
                        wrap.className = 'status-badges-wrap';
                        wrap.appendChild(createReportStatusBadge(hasResp, true, Boolean(repInAll && repInAll.is_forwarded)));
                        cellEl.appendChild(wrap);
                    }
                    const toggleBtn = rowEl.querySelector('.btn-toggle-read');
                    if (toggleBtn) toggleBtn.remove();
                }

                updateKPICards();
                fetchNotifications();

                if (shouldRefresh) fetchReports().catch(err => { console.error('Reports refresh failed:', err); });
            }
        } catch (error) {
            console.error('Failed to toggle read status');
        }
    }

    function makeTextareaAutoExpand(el) {
        if (!el) return;
        el.style.resize = 'none';
        el.style.overflowY = 'hidden';
        const minHeight = el.id === 'admin_response_input' ? 85 : 70;
        let rafId;
        const adjustHeight = () => {
            cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
                el.style.height = 'auto';
                el.style.height = Math.max(el.scrollHeight, minHeight) + 'px';
            });
        };
        el.addEventListener('input', adjustHeight);
        el.addEventListener('change', adjustHeight);
        el.addEventListener('paste', () => setTimeout(adjustHeight, 0));
        adjustHeight();
        return adjustHeight;
    }

    document.querySelectorAll('textarea').forEach(ta => makeTextareaAutoExpand(ta));

    document.querySelectorAll('.canned-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const text = chip.getAttribute('data-text');
            const targetId = chip.getAttribute('data-target') || 'admin_response_input';
            const targetInput = document.getElementById(targetId);
            if (targetInput && text) {
                targetInput.value = text;
                makeTextareaAutoExpand(targetInput);
                targetInput.dispatchEvent(new Event('input', { bubbles: true }));
                targetInput.focus();
            }
        });
    });

    const copyTrackingBtn = document.getElementById('copyDetailTrackingBtn');
    const copyPhoneBtn = document.getElementById('copyDetailPhoneBtn');

    if (copyTrackingBtn) {
        copyTrackingBtn.addEventListener('click', () => {
            const text = document.getElementById('detail-tracking')?.textContent.trim();
            if (text) {
                navigator.clipboard?.writeText(text);
                showToast('کد پیگیری کپی شد');
            }
        });
    }

    if (copyPhoneBtn) {
        copyPhoneBtn.addEventListener('click', () => {
            const text = document.getElementById('detail-phone')?.textContent.trim();
            const isValidPhone = Boolean(text && !['ندارد', 'ثبت نشده', 'بدون شماره تماس', '-', 'none', 'null'].includes(text) && !text.startsWith('[خطای') && /[\d\u0660-\u0669\u06F0-\u06F9]/.test(text));
            if (isValidPhone) {
                navigator.clipboard?.writeText(text);
                showToast('شماره تماس کپی شد');
            }
        });
    }

    const adminResponseForm = document.getElementById('adminResponseForm');
    if (adminResponseForm) {
        adminResponseForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!currentViewingReportId) return;

            const responseInput = document.getElementById('admin_response_input');
            const statusMsg = document.getElementById('responseStatusMsg');

            if (currentAdmin && currentAdmin.role === 'navahi_manategh') {
                showToast('شما به این قسمت دسترسی ندارید.', 3500, 'error');
                if (statusMsg) {
                    statusMsg.className = 'response-box badge-unread';
                    statusMsg.textContent = 'شما به این قسمت دسترسی ندارید.';
                    statusMsg.style.display = 'block';
                }
                return;
            }
            const submitBtn = document.getElementById('submitResponseBtn');
            const btnText = submitBtn?.querySelector('.btn-text');
            const btnSpinner = submitBtn?.querySelector('.btn-spinner');

            if (submitBtn) submitBtn.disabled = true;
            if (btnText) btnText.textContent = 'در حال ارسال پاسخ...';
            if (btnSpinner) btnSpinner.classList.remove('d-none');

            try {
                const payload = {
                    report_id: currentViewingReportId,
                    response: responseInput.value.trim()
                };

                const res = await adminFetch('/api/admin/respond', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                if (res.ok) {
                    resetSessionTimer();
                    showToast('پاسخ با موفقیت ارسال و رمزنگاری شد');
                    if (statusMsg) {
                        statusMsg.className = 'response-box badge-read';
                        statusMsg.textContent = 'پاسخ با موفقیت ارسال و رمزنگاری شد.';
                        statusMsg.style.display = 'block';
                    }
                    if (responseInput) responseInput.value = '';
                    await viewReport(currentViewingReportId, true, true);
                    fetchReports().catch(err => { console.error('Reports refresh failed:', err); });
                } else {
                    const err = await res.text();
                    if (statusMsg) {
                        statusMsg.className = 'response-box badge-unread';
                        statusMsg.textContent = `خطا در ارسال پاسخ: ${err}`;
                        statusMsg.style.display = 'block';
                    }
                }
            } catch (error) {
                if (statusMsg) {
                    statusMsg.className = 'response-box badge-unread';
                    statusMsg.textContent = 'خطای ارتباط با سرور.';
                    statusMsg.style.display = 'block';
                }
            } finally {
                if (submitBtn) submitBtn.disabled = false;
                if (btnText) btnText.textContent = 'ارسال پاسخ';
                if (btnSpinner) btnSpinner.classList.add('d-none');
            }
        });
    }

    async function handleAdminLogout() {
        const confirmed = await showConfirmDialog({
            title: 'خروج از کارتابل حراست',
            description: 'آیا از خروج از حساب کاربری اداری خود اطمینان دارید؟ برای دسترسی مجدد نیاز به ورود با نام کاربری و گذرواژه خواهید داشت.',
            confirmText: 'بله، خروج از سامانه',
            cancelText: 'انصراف و ماندن',
            variant: 'warning',
            iconType: 'logout'
        });
        if (!confirmed) return;

        try {
            await adminFetch('/api/admin/logout', { method: 'POST' });
        } catch (err) {
            console.error('Logout error:', err);
        } finally {
            broadcastAuthEvent('logout');
            sessionStorage.removeItem('2fa_prompt_shown');
            sessionStorage.removeItem('herasat_csrf');
            document.cookie = 'herasat_admin_session=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
            location.reload();
        }
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', handleAdminLogout);

    if (btnLogoutSessionWarning) btnLogoutSessionWarning.addEventListener('click', handleAdminLogout);

    function updateClassificationUI(data, reportId) {
        const bannerEl = document.getElementById('detail-classification-note');
        const noteTextEl = document.getElementById('classificationNoteText');
        const noteIconEl = document.getElementById('classificationNoteIcon');
        const actionContainer = document.getElementById('classificationActionContainer');
        const promptContainer = document.getElementById('classification-prompt-container');

        const isNavahi = currentAdmin && currentAdmin.role === 'navahi_manategh';

        const classification = data ? data.classification : null;
        if (classification && (classification === 'helpful' || classification === 'useless')) {

            if (promptContainer) promptContainer.style.display = 'none';

            if (bannerEl && noteTextEl && noteIconEl) {
                bannerEl.style.display = 'block';
                bannerEl.className = `detail-classification-banner ${classification === 'helpful' ? 'banner-helpful' : 'banner-useless'}`;

                const classifierName = data.classified_by_name || data.classified_by || (currentAdmin ? (currentAdmin.full_name || currentAdmin.username) : 'کارشناس حراست');

                if (classification === 'helpful') {
                    noteIconEl.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/>
                    </svg>`;
                    noteTextEl.innerHTML = `این گزارش توسط <strong>${escapeHTML(classifierName)}</strong> به عنوان <strong class="badge-tag-helpful">مفید و موثر</strong> علامت‌گذاری شده است.`;
                } else {
                    noteIconEl.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"/>
                        <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                    </svg>`;
                    noteTextEl.innerHTML = `این گزارش توسط <strong>${escapeHTML(classifierName)}</strong> به عنوان <strong class="badge-tag-useless">بی‌محتوا و فاقد ارزش</strong> علامت‌گذاری شده است.`;
                }

                const isClassifier = !isNavahi && currentAdmin && data.classified_by && (currentAdmin.username === data.classified_by);
                if (actionContainer) {
                    actionContainer.style.display = isClassifier ? 'flex' : 'none';
                }
            }
        } else {

            if (bannerEl) bannerEl.style.display = 'none';
            if (promptContainer) {
                if (isNavahi) {
                    promptContainer.style.display = 'none';
                } else {
                    promptContainer.style.display = 'block';
                    const statusEl = document.getElementById('classificationPromptStatusMsg');
                    if (statusEl) statusEl.style.display = 'none';
                    const btnHelpful = document.getElementById('btnClassifyHelpful');
                    const btnUseless = document.getElementById('btnClassifyUseless');
                    if (btnHelpful) btnHelpful.disabled = false;
                    if (btnUseless) btnUseless.disabled = false;
                }
            }
        }
    }

    async function submitClassification(classification) {
        if (!currentViewingReportId) return;
        const btnHelpful = document.getElementById('btnClassifyHelpful');
        const btnUseless = document.getElementById('btnClassifyUseless');

        if (btnHelpful) btnHelpful.disabled = true;
        if (btnUseless) btnUseless.disabled = true;

        try {
            const res = await adminFetch('/api/admin/report/classify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    report_id: currentViewingReportId,
                    classification: classification
                })
            });

            if (res.ok) {
                const respData = await res.json();
                showToast('ارزیابی کیفیت گزارش با موفقیت ثبت شد', 2500, 'success');

                const repInAll = allReports ? allReports.find(r => r.id === currentViewingReportId) : null;
                if (repInAll) repInAll.classification = classification;
                const repInFiltered = filteredReports ? filteredReports.find(r => r.id === currentViewingReportId) : null;
                if (repInFiltered) repInFiltered.classification = classification;

                const promptContainer = document.getElementById('classification-prompt-container');
                if (promptContainer) {
                    promptContainer.style.opacity = '0';
                    promptContainer.style.transform = 'translateY(10px)';
                    setTimeout(() => {
                        promptContainer.style.display = 'none';
                        promptContainer.style.opacity = '1';
                        promptContainer.style.transform = 'none';
                    }, 250);
                }

                updateClassificationUI({
                    classification: classification,
                    classified_by: respData.classified_by || (currentAdmin ? currentAdmin.username : ''),
                    classified_by_name: respData.classified_by_name || (currentAdmin ? currentAdmin.full_name : '')
                }, currentViewingReportId);

            } else {
                const errText = await res.text();
                showToast(errText || 'خطا در ثبت ارزیابی گزارش', 3500, 'error');
                if (btnHelpful) btnHelpful.disabled = false;
                if (btnUseless) btnUseless.disabled = false;
            }
        } catch (err) {
            showToast('خطای ارتباط با سرور', 3500, 'error');
            if (btnHelpful) btnHelpful.disabled = false;
            if (btnUseless) btnUseless.disabled = false;
        }
    }

    function setupClassificationModal() {
        const modal = document.getElementById('modal-change-classification');
        const btnOpen = document.getElementById('btnOpenChangeClassification');
        const btnClose = document.getElementById('btn-close-change-classification-modal');
        const btnCancel = document.getElementById('btn-cancel-change-classification');
        const form = document.getElementById('form-change-classification');
        const statusMsg = document.getElementById('changeClassificationStatusMsg');

        const radioHelpful = document.getElementById('radio-helpful');
        const radioUseless = document.getElementById('radio-useless');
        const cardHelpful = document.getElementById('option-card-helpful');
        const cardUseless = document.getElementById('option-card-useless');

        const updateCardSelected = () => {
            if (cardHelpful && radioHelpful) {
                cardHelpful.classList.toggle('selected', radioHelpful.checked);
            }
            if (cardUseless && radioUseless) {
                cardUseless.classList.toggle('selected', radioUseless.checked);
            }
        };

        radioHelpful?.addEventListener('change', updateCardSelected);
        radioUseless?.addEventListener('change', updateCardSelected);

        cardHelpful?.addEventListener('click', () => {
            if (radioHelpful) {
                radioHelpful.checked = true;
                updateCardSelected();
            }
        });

        cardUseless?.addEventListener('click', () => {
            if (radioUseless) {
                radioUseless.checked = true;
                updateCardSelected();
            }
        });

        btnOpen?.addEventListener('click', () => {
            if (!currentViewingReportId) return;
            const rep = allReports ? allReports.find(r => r.id === currentViewingReportId) : null;
            const currentVal = rep?.classification || 'helpful';

            if (radioHelpful && radioUseless) {
                radioHelpful.checked = currentVal === 'helpful';
                radioUseless.checked = currentVal === 'useless';
                updateCardSelected();
            }

            if (statusMsg) statusMsg.style.display = 'none';
            if (modal) modal.style.display = 'flex';
        });

        const closeModal = () => {
            if (modal) modal.style.display = 'none';
        };

        btnClose?.addEventListener('click', closeModal);
        btnCancel?.addEventListener('click', closeModal);
        modal?.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });

        form?.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!currentViewingReportId) return;

            const selected = form.querySelector('input[name="modal_classification"]:checked')?.value;
            if (!selected) {
                showToast('لطفاً یک گزینه را انتخاب فرمایید', 3000, 'error');
                return;
            }

            const submitBtn = document.getElementById('btn-submit-change-classification');
            const spinner = submitBtn?.querySelector('.btn-spinner');
            const btnText = submitBtn?.querySelector('.btn-text');

            if (submitBtn) submitBtn.disabled = true;
            if (spinner) spinner.classList.remove('d-none');

            try {
                const res = await adminFetch('/api/admin/report/classify', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        report_id: currentViewingReportId,
                        classification: selected
                    })
                });

                if (res.ok) {
                    const respData = await res.json();
                    closeModal();
                    showToast('ارزیابی گزارش با موفقیت تغییر یافت', 2500, 'success');

                    const repInAll = allReports ? allReports.find(r => r.id === currentViewingReportId) : null;
                    if (repInAll) repInAll.classification = selected;
                    const repInFiltered = filteredReports ? filteredReports.find(r => r.id === currentViewingReportId) : null;
                    if (repInFiltered) repInFiltered.classification = selected;

                    updateClassificationUI({
                        classification: selected,
                        classified_by: respData.classified_by || (currentAdmin ? currentAdmin.username : ''),
                        classified_by_name: respData.classified_by_name || (currentAdmin ? currentAdmin.full_name : '')
                    }, currentViewingReportId);

                } else {
                    const errText = await res.text();
                    if (statusMsg) {
                        statusMsg.className = 'response-box badge-critical';
                        statusMsg.textContent = errText || 'خطا در تغییر ارزیابی پرونده';
                        statusMsg.style.display = 'block';
                    }
                }
            } catch (err) {
                if (statusMsg) {
                    statusMsg.className = 'response-box badge-critical';
                    statusMsg.textContent = 'خطای ارتباط با سرور';
                    statusMsg.style.display = 'block';
                }
            } finally {
                if (submitBtn) submitBtn.disabled = false;
                if (spinner) spinner.classList.add('d-none');
            }
        });

        document.getElementById('btnClassifyHelpful')?.addEventListener('click', () => submitClassification('helpful'));
        document.getElementById('btnClassifyUseless')?.addEventListener('click', () => submitClassification('useless'));
    }

    setupClassificationModal();

    function renderClassificationPieChart(classData) {
        const container = document.getElementById('chart-classification-pie');
        const tagEl = document.getElementById('chart-quality-total-tag');
        if (!container) return;

        const totalClassified = classData ? (classData.total_classified || 0) : 0;
        const helpfulCount = classData ? (classData.total_helpful || 0) : 0;
        const uselessCount = classData ? (classData.total_useless || 0) : 0;
        const helpfulPct = classData ? (classData.helpful_percentage || 0) : 0;
        const uselessPct = classData ? (classData.useless_percentage || 0) : 0;

        if (tagEl) {
            tagEl.textContent = `${toPersianNum(totalClassified)} پرونده ارزیابی‌شده`;
        }

        if (totalClassified === 0) {
            container.innerHTML = `
                <div class="chart-empty-state">
                    <div class="chart-empty-icon">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"></circle>
                            <path d="M12 2a10 10 0 0 1 10 10H12V2z"></path>
                        </svg>
                    </div>
                    <span>هنوز هیچ پرونده‌ای توسط کارشناسان ارزیابی کیفیت نشده است.</span>
                </div>
            `;
            return;
        }

        const size = 230;
        const strokeWidth = 24;
        const radius = (size / 2) - (strokeWidth / 2);
        const circumference = 2 * Math.PI * radius;

        const segments = [
            {
                key: 'helpful',
                value: helpfulCount,
                percentage: helpfulPct,
                color: '#10b981',
                label: 'گزارش‌های مفید و موثر',
                shortLabel: 'گزارش‌های مفید',
                pillClass: 'helpful'
            },
            {
                key: 'useless',
                value: uselessCount,
                percentage: uselessPct,
                color: '#f43f5e',
                label: 'گزارش‌های بی‌محتوا و فاقد ارزش',
                shortLabel: 'بی‌محتوا و فاقد ارزش',
                pillClass: 'useless'
            }
        ];

        const nonZeroSegments = segments.filter(s => s.value > 0);
        const bothPresent = nonZeroSegments.length > 1;
        const gap = bothPresent ? 14 : 0;

        let circlesHtml = '';
        let cumulativePct = 0;

        nonZeroSegments.forEach((seg) => {
            const rawLength = (seg.percentage / 100) * circumference;
            const arcLength = Math.max(2, rawLength - gap);
            const targetOffset = -((cumulativePct / 100) * circumference + (gap / 2));

            circlesHtml += `
                <circle
                    id="donut-seg-${seg.key}"
                    class="donut-segment"
                    cx="${size / 2}"
                    cy="${size / 2}"
                    r="${radius}"
                    fill="none"
                    stroke="${seg.color}"
                    stroke-dasharray="${arcLength} ${circumference}"
                    stroke-dashoffset="-${circumference}"
                    data-target-offset="${targetOffset}"
                    data-key="${seg.key}"
                    style="filter: none; pointer-events: stroke;"
                />
            `;
            cumulativePct += seg.percentage;
        });

        const legendHtml = segments.map((seg) => `
            <div class="donut-legend-item" id="donut-legend-${seg.key}" data-key="${seg.key}">
                <div class="donut-legend-item-right">
                    <span class="donut-legend-dot" style="background: ${seg.color}; box-shadow: 0 0 6px ${seg.color}80;"></span>
                    <span class="donut-legend-name">${seg.label}</span>
                </div>
                <div class="donut-legend-item-left">
                    <span class="donut-legend-pct-pill ${seg.pillClass}">${toPersianNum(seg.percentage)}٪</span>
                    <span class="donut-legend-val">${toPersianNum(seg.value)} پرونده</span>
                </div>
            </div>
        `).join('');

        container.innerHTML = `
            <div class="donut-card-container">
                <div class="donut-chart-wrapper" id="donutChartWrapper">
                    <svg class="donut-svg" viewBox="0 0 ${size} ${size}" aria-label="نمودار تفکیک کیفیت پرونده‌ها" role="img">
                        <!-- Background base track ring -->
                        <circle
                            class="donut-base-ring"
                            cx="${size / 2}"
                            cy="${size / 2}"
                            r="${radius}"
                            fill="none"
                            style="pointer-events: none;"
                        />
                        <!-- Data Segments -->
                        ${circlesHtml}
                    </svg>

                    <!-- Interactive Center Content -->
                    <div class="donut-center-content" id="donutCenterContent">
                        <span class="donut-center-label" id="donutCenterLabel">کل ارزیابی‌ها</span>
                        <span class="donut-center-value" id="donutCenterValue">${toPersianNum(totalClassified)}</span>
                        <span class="donut-center-pct" id="donutCenterPct" style="color: var(--text-muted);">پرونده</span>
                    </div>
                </div>

                <!-- Legend Breakdown List -->
                <div class="donut-legend-list">
                    ${legendHtml}
                </div>
            </div>
        `;

        requestAnimationFrame(() => {
            nonZeroSegments.forEach(seg => {
                const circleEl = document.getElementById(`donut-seg-${seg.key}`);
                if (circleEl) {
                    const targetOffset = circleEl.getAttribute('data-target-offset');
                    circleEl.style.strokeDashoffset = `${targetOffset}`;
                }
            });
        });

        const centerLabel = document.getElementById('donutCenterLabel');
        const centerValue = document.getElementById('donutCenterValue');
        const centerPct = document.getElementById('donutCenterPct');

        function setHoveredState(key) {
            const seg = segments.find(s => s.key === key);
            if (!seg) return;

            segments.forEach(s => {
                const circleEl = document.getElementById(`donut-seg-${s.key}`);
                const legendEl = document.getElementById(`donut-legend-${s.key}`);
                const isTarget = s.key === key;

                if (circleEl) {
                    if (isTarget) {
                        circleEl.classList.add('active');
                        circleEl.style.filter = `drop-shadow(0px 0px 8px ${s.color}) brightness(1.15)`;
                    } else {
                        circleEl.classList.remove('active');
                        circleEl.style.filter = 'none';
                    }
                }
                if (legendEl) {
                    legendEl.classList.toggle('active', isTarget);
                }
            });

            if (centerLabel) centerLabel.textContent = seg.shortLabel || seg.label;
            if (centerValue) centerValue.textContent = toPersianNum(seg.value);
            if (centerPct) {
                centerPct.textContent = `[${toPersianNum(seg.percentage)}٪]`;
                centerPct.style.color = seg.color;
            }
        }

        function resetHoveredState() {
            segments.forEach(s => {
                const circleEl = document.getElementById(`donut-seg-${s.key}`);
                const legendEl = document.getElementById(`donut-legend-${s.key}`);
                if (circleEl) {
                    circleEl.classList.remove('active');
                    circleEl.style.filter = 'none';
                }
                if (legendEl) {
                    legendEl.classList.remove('active');
                }
            });

            if (centerLabel) centerLabel.textContent = 'کل ارزیابی‌ها';
            if (centerValue) centerValue.textContent = toPersianNum(totalClassified);
            if (centerPct) {
                centerPct.textContent = 'پرونده';
                centerPct.style.color = 'var(--text-muted)';
            }
        }

        const donutWrapper = container.querySelector('.donut-chart-wrapper');
        if (donutWrapper) {
            donutWrapper.addEventListener('mouseleave', resetHoveredState);
        }

        nonZeroSegments.forEach(seg => {
            const circleEl = document.getElementById(`donut-seg-${seg.key}`);
            if (circleEl) {
                circleEl.addEventListener('mouseenter', () => setHoveredState(seg.key));
            }
        });

        const legendListEl = container.querySelector('.donut-legend-list');
        if (legendListEl) {
            legendListEl.addEventListener('mouseleave', resetHoveredState);
        }

        segments.forEach(seg => {
            const legendEl = document.getElementById(`donut-legend-${seg.key}`);
            if (legendEl) {
                legendEl.addEventListener('mouseenter', () => setHoveredState(seg.key));
            }
        });
    }

    function renderCategoryPieChart(categoryBreakdown, totalReports) {
        const container = document.getElementById('chart-categories');
        const tagEl = document.getElementById('chart-categories-total-tag');
        if (!container) return;

        const validItems = (categoryBreakdown || []).filter(item => item.count > 0);
        const total = totalReports || validItems.reduce((sum, item) => sum + item.count, 0) || 0;

        if (tagEl) {
            tagEl.textContent = `${toPersianNum(total)} پرونده`;
        }

        if (validItems.length === 0 || total === 0) {
            container.innerHTML = `
                <div class="chart-empty-state">
                    <div class="chart-empty-icon">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21.21 15.89A10 10 0 1 1 8 2.83"></path>
                            <path d="M22 12A10 10 0 0 0 12 2v10z"></path>
                        </svg>
                    </div>
                    <span>هنوز هیچ گزارشی برای نمایش توزیع موضوعی ثبت نشده است.</span>
                </div>
            `;
            return;
        }

        const palette = [
            '#38bdf8',
            '#34d399',
            '#818cf8',
            '#fbbf24',
            '#f43f5e',
            '#a78bfa',
            '#2dd4bf',
            '#fb923c',
            '#94a3b8'
        ];

        const size = 230;
        const strokeWidth = 24;
        const radius = (size / 2) - (strokeWidth / 2);
        const circumference = 2 * Math.PI * radius;

        const segments = validItems.map((item, idx) => {
            const pct = Math.round((item.count / total) * 1000) / 10;
            return {
                id: `cat-${idx}`,
                label: item.category || 'سایر',
                value: item.count,
                percentage: pct,
                color: palette[idx % palette.length]
            };
        });

        const bothPresent = segments.length > 1;
        const gap = bothPresent ? Math.min(12, Math.max(6, Math.floor(60 / segments.length))) : 0;

        let circlesHtml = '';
        let cumulativePct = 0;

        segments.forEach((seg) => {
            const rawLength = (seg.percentage / 100) * circumference;
            const arcLength = Math.max(2, rawLength - gap);
            const targetOffset = -((cumulativePct / 100) * circumference + (gap / 2));

            circlesHtml += `
                <circle
                    id="donut-cat-seg-${seg.id}"
                    class="donut-segment"
                    cx="${size / 2}"
                    cy="${size / 2}"
                    r="${radius}"
                    fill="none"
                    stroke="${seg.color}"
                    stroke-dasharray="${arcLength} ${circumference}"
                    stroke-dashoffset="-${circumference}"
                    data-target-offset="${targetOffset}"
                    data-id="${seg.id}"
                    style="filter: none; pointer-events: stroke;"
                />
            `;
            cumulativePct += seg.percentage;
        });

        const legendHtml = segments.map((seg) => `
            <div class="donut-legend-item" id="donut-cat-legend-${seg.id}" data-id="${seg.id}">
                <div class="donut-legend-item-right">
                    <span class="donut-legend-dot" style="background: ${seg.color}; box-shadow: 0 0 6px ${seg.color}80;"></span>
                    <span class="donut-legend-name">${escapeHTML(seg.label)}</span>
                </div>
                <div class="donut-legend-item-left">
                    <span class="donut-legend-pct-pill" style="background: ${seg.color}22; color: ${seg.color};">${toPersianNum(seg.percentage)}٪</span>
                    <span class="donut-legend-val">${toPersianNum(seg.value)} پرونده</span>
                </div>
            </div>
        `).join('');

        container.innerHTML = `
            <div class="donut-card-container">
                <div class="donut-chart-wrapper">
                    <svg class="donut-svg" viewBox="0 0 ${size} ${size}" aria-label="نمودار توزیع موضوعی گزارش‌ها" role="img">
                        <!-- Background track ring -->
                        <circle
                            class="donut-base-ring"
                            cx="${size / 2}"
                            cy="${size / 2}"
                            r="${radius}"
                            fill="none"
                            style="pointer-events: none;"
                        />
                        <!-- Data Segments -->
                        ${circlesHtml}
                    </svg>

                    <!-- Interactive Center Content -->
                    <div class="donut-center-content" id="donutCatCenterContent">
                        <span class="donut-center-label" id="donutCatCenterLabel">کل گزارش‌ها</span>
                        <span class="donut-center-value" id="donutCatCenterValue">${toPersianNum(total)}</span>
                        <span class="donut-center-pct" id="donutCatCenterPct" style="color: var(--text-muted);">پرونده</span>
                    </div>
                </div>

                <!-- Legend Breakdown List -->
                <div class="donut-legend-list">
                    ${legendHtml}
                </div>
            </div>
        `;

        requestAnimationFrame(() => {
            segments.forEach(seg => {
                const circleEl = document.getElementById(`donut-cat-seg-${seg.id}`);
                if (circleEl) {
                    const targetOffset = circleEl.getAttribute('data-target-offset');
                    circleEl.style.strokeDashoffset = `${targetOffset}`;
                }
            });
        });

        const centerLabel = document.getElementById('donutCatCenterLabel');
        const centerValue = document.getElementById('donutCatCenterValue');
        const centerPct = document.getElementById('donutCatCenterPct');

        function setHoveredCat(segId) {
            const seg = segments.find(s => s.id === segId);
            if (!seg) return;

            segments.forEach(s => {
                const circleEl = document.getElementById(`donut-cat-seg-${s.id}`);
                const legendEl = document.getElementById(`donut-cat-legend-${s.id}`);
                const isTarget = s.id === segId;

                if (circleEl) {
                    if (isTarget) {
                        circleEl.classList.add('active');
                        circleEl.style.filter = `drop-shadow(0px 0px 8px ${s.color}) brightness(1.15)`;
                    } else {
                        circleEl.classList.remove('active');
                        circleEl.style.filter = 'none';
                    }
                }
                if (legendEl) {
                    legendEl.classList.toggle('active', isTarget);
                }
            });

            if (centerLabel) centerLabel.textContent = seg.label;
            if (centerValue) centerValue.textContent = toPersianNum(seg.value);
            if (centerPct) {
                centerPct.textContent = `[${toPersianNum(seg.percentage)}٪]`;
                centerPct.style.color = seg.color;
            }
        }

        function resetHoveredCat() {
            segments.forEach(s => {
                const circleEl = document.getElementById(`donut-cat-seg-${s.id}`);
                const legendEl = document.getElementById(`donut-cat-legend-${s.id}`);
                if (circleEl) {
                    circleEl.classList.remove('active');
                    circleEl.style.filter = 'none';
                }
                if (legendEl) {
                    legendEl.classList.remove('active');
                }
            });

            if (centerLabel) centerLabel.textContent = 'کل گزارش‌ها';
            if (centerValue) centerValue.textContent = toPersianNum(total);
            if (centerPct) {
                centerPct.textContent = 'پرونده';
                centerPct.style.color = 'var(--text-muted)';
            }
        }

        const donutWrapper = container.querySelector('.donut-chart-wrapper');
        if (donutWrapper) {
            donutWrapper.addEventListener('mouseleave', resetHoveredCat);
        }

        segments.forEach(seg => {
            const circleEl = document.getElementById(`donut-cat-seg-${seg.id}`);
            if (circleEl) {
                circleEl.addEventListener('mouseenter', () => setHoveredCat(seg.id));
            }

            const legendEl = document.getElementById(`donut-cat-legend-${seg.id}`);
            if (legendEl) {
                legendEl.addEventListener('mouseenter', () => setHoveredCat(seg.id));
            }
        });

        const legendListEl = container.querySelector('.donut-legend-list');
        if (legendListEl) {
            legendListEl.addEventListener('mouseleave', resetHoveredCat);
        }
    }

    function renderPrioritiesSegmentedBar(priorityBreakdown, totalReports) {
        const container = document.getElementById('chart-priorities');
        const tagEl = document.getElementById('chart-priorities-total-tag');
        if (!container) return;

        const critItem = (priorityBreakdown || []).find(p => p.priority === 'critical');
        const urgItem = (priorityBreakdown || []).find(p => p.priority === 'urgent');
        const normItem = (priorityBreakdown || []).find(p => p.priority === 'normal');

        const critCount = critItem ? critItem.count : 0;
        const urgCount = urgItem ? urgItem.count : 0;
        const normCount = normItem ? normItem.count : 0;
        const total = totalReports || (critCount + urgCount + normCount) || 0;

        if (tagEl) {
            tagEl.textContent = `${toPersianNum(total)} پرونده`;
        }

        if (total === 0) {
            container.innerHTML = `
                <div class="chart-empty-state">
                    <div class="chart-empty-icon">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
                            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
                        </svg>
                    </div>
                    <span>هنوز هیچ اطلاعاتی برای تفکیک فوریت پرونده‌ها ثبت نشده است.</span>
                </div>
            `;
            return;
        }

        const critPct = Math.round((critCount / total) * 1000) / 10;
        const urgPct = Math.round((urgCount / total) * 1000) / 10;
        const normPct = Math.max(0, Math.round((100 - critPct - urgPct) * 10) / 10);

        let overallBadge = '';
        if (critCount > 0) {
            overallBadge = `
                <span class="priority-overall-badge critical">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
                    </svg>
                    <span>${toPersianNum(critCount)} پرونده ویژه و آنی</span>
                </span>
            `;
        } else if (urgCount > 0) {
            overallBadge = `
                <span class="priority-overall-badge urgent">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <circle cx="12" cy="12" r="10"></circle>
                        <polyline points="12 6 12 12 16 14"></polyline>
                    </svg>
                    <span>${toPersianNum(urgCount)} پرونده فوری</span>
                </span>
            `;
        } else {
            overallBadge = `
                <span class="priority-overall-badge normal">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                        <polyline points="22 4 12 14.01 9 11.01"></polyline>
                    </svg>
                    <span>وضعیت عادی و پایدار</span>
                </span>
            `;
        }

        const prioItems = [
            {
                key: 'critical',
                label: 'آنی و ویژه (حداکثر حساسیت)',
                shortLabel: 'آنی و ویژه',
                count: critCount,
                pct: critPct,
                color: '#f43f5e',
                iconSvg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>`
            },
            {
                key: 'urgent',
                label: 'فوری (رسیدگی با اولویت بالا)',
                shortLabel: 'فوری',
                count: urgCount,
                pct: urgPct,
                color: '#f59e0b',
                iconSvg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`
            },
            {
                key: 'normal',
                label: 'عادی (روال معمول اداری)',
                shortLabel: 'عادی',
                count: normCount,
                pct: normPct,
                color: '#10b981',
                iconSvg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`
            }
        ];

        let barSegmentsHtml = '';
        prioItems.forEach(item => {
            if (item.count > 0) {
                barSegmentsHtml += `
                    <div
                        class="segmented-progress-bar-item"
                        id="prio-bar-${item.key}"
                        data-key="${item.key}"
                        style="width: 0%; background: ${item.color};"
                        data-target-width="${item.pct}%"
                        title="${item.shortLabel}: ${toPersianNum(item.pct)}٪ (${toPersianNum(item.count)} پرونده)"
                    ></div>
                `;
            }
        });

        let legendRowsHtml = prioItems.map(item => `
            <div class="donut-legend-item" id="prio-legend-${item.key}" data-key="${item.key}">
                <div class="donut-legend-item-right">
                    <span class="prio-icon-badge ${item.key}">${item.iconSvg}</span>
                    <span class="donut-legend-name">${item.label}</span>
                </div>
                <div class="donut-legend-item-left">
                    <span class="donut-legend-pct-pill" style="background: ${item.color}22; color: ${item.color};">${toPersianNum(item.pct)}٪</span>
                    <span class="donut-legend-val">${toPersianNum(item.count)} پرونده</span>
                </div>
            </div>
        `).join('');

        container.innerHTML = `
            <div class="priority-segmented-card">
                <div class="priority-overall-header">
                    <span class="priority-overall-title">پایش فوریت و ضرورت رسیدگی</span>
                    ${overallBadge}
                </div>

                <div class="segmented-progress-track" role="progressbar" aria-label="توزیع اولویت و فوریت پرونده‌ها" aria-valuemin="0" aria-valuemax="100">
                    ${barSegmentsHtml}
                </div>

                <div class="donut-legend-list" style="margin-top: 10px;">
                    ${legendRowsHtml}
                </div>
            </div>
        `;

        requestAnimationFrame(() => {
            prioItems.forEach(item => {
                const el = document.getElementById(`prio-bar-${item.key}`);
                if (el) {
                    el.style.width = el.getAttribute('data-target-width');
                }
            });
        });

        prioItems.forEach(item => {
            const barEl = document.getElementById(`prio-bar-${item.key}`);
            const legendEl = document.getElementById(`prio-legend-${item.key}`);

            function highlight() {
                if (barEl) {
                    barEl.classList.add('active');
                    barEl.style.filter = `brightness(1.25) drop-shadow(0 0 6px ${item.color})`;
                }
                if (legendEl) legendEl.classList.add('active');
            }

            function unhighlight() {
                if (barEl) {
                    barEl.classList.remove('active');
                    barEl.style.filter = '';
                }
                if (legendEl) legendEl.classList.remove('active');
            }

            if (barEl) {
                barEl.addEventListener('mouseenter', highlight);
                barEl.addEventListener('mouseleave', unhighlight);
            }
            if (legendEl) {
                legendEl.addEventListener('mouseenter', highlight);
                legendEl.addEventListener('mouseleave', unhighlight);
            }
        });
    }

    let cachedAnalyticsData = null;
    let lastAnalyticsFetchTime = 0;
    const ANALYTICS_CACHE_TTL = 60000;

    function populateAnalyticsDOM(data) {

        const totalEl = document.getElementById('ana-total-reports');
        const respEl = document.getElementById('ana-total-responded');
        const unreadEl = document.getElementById('ana-total-unread');
        const avgEl = document.getElementById('ana-avg-response');

        const helpfulEl = document.getElementById('ana-total-helpful');
        const uselessEl = document.getElementById('ana-total-useless');

        if (totalEl) totalEl.textContent = toPersianNum(data.total_reports || 0);
        if (respEl) respEl.textContent = toPersianNum(data.total_responded || 0);
        if (unreadEl) unreadEl.textContent = toPersianNum(data.total_unread || 0);
        if (avgEl) {
            const hours = Math.round((data.avg_response_hours || 0) * 10) / 10;
            avgEl.textContent = hours > 24 ? `${toPersianNum(Math.round(hours / 24))} روز` : `${toPersianNum(hours)} ساعت`;
        }

        if (data.classification_analytics) {
            const ca = data.classification_analytics;
            if (helpfulEl) helpfulEl.innerHTML = `${toPersianNum(ca.total_helpful)} <span class="metric-sub-pct" id="ana-helpful-pct">(${toPersianNum(ca.helpful_percentage)}٪)</span>`;
            if (uselessEl) uselessEl.innerHTML = `${toPersianNum(ca.total_useless)} <span class="metric-sub-pct" id="ana-useless-pct">(${toPersianNum(ca.useless_percentage)}٪)</span>`;
            renderClassificationPieChart(ca);
        } else {
            renderClassificationPieChart(null);
        }

        renderCategoryPieChart(data.category_breakdown, data.total_reports);

        renderPrioritiesSegmentedBar(data.priority_breakdown, data.total_reports);

        renderMonthlyChart(data.monthly_trend);
    }

    async function renderAnalyticsDashboard(force = false) {
        const anaSkeleton = document.getElementById('analytics-skeleton-content');
        const anaActual = document.getElementById('analytics-actual-content');

        if (!force && cachedAnalyticsData && (Date.now() - lastAnalyticsFetchTime < ANALYTICS_CACHE_TTL)) {
            if (anaSkeleton) anaSkeleton.classList.add('d-none');
            if (anaActual) anaActual.classList.remove('d-none');
            populateAnalyticsDOM(cachedAnalyticsData);
            return true;
        }

        if (anaSkeleton && anaActual && !cachedAnalyticsData) {
            anaSkeleton.classList.remove('d-none');
            anaActual.classList.add('d-none');
        }

        try {
            const res = await adminFetch('/api/admin/analytics');
            if (!res.ok) {
                if (anaSkeleton) anaSkeleton.classList.add('d-none');
                if (anaActual) anaActual.classList.remove('d-none');
                renderClientSideAnalytics();
                throw new Error(`خطای دریافت آمار: ${res.status}`);
            }
            const data = await res.json();
            cachedAnalyticsData = data;
            lastAnalyticsFetchTime = Date.now();

            populateAnalyticsDOM(data);

            if (anaSkeleton) anaSkeleton.classList.add('d-none');
            if (anaActual) anaActual.classList.remove('d-none');
            return true;

        } catch (e) {
            if (anaSkeleton) anaSkeleton.classList.add('d-none');
            if (anaActual) anaActual.classList.remove('d-none');
            renderClientSideAnalytics();
            throw e;
        }
    }

    function renderMonthlyChart(monthlyTrend) {
        const monthNames = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
        const monthCounts = new Array(12).fill(0);

        if (Array.isArray(monthlyTrend) && monthlyTrend.length === 12) {
            for (let i = 0; i < 12; i++) {
                monthCounts[i] = Number(monthlyTrend[i]) || 0;
            }
        } else if (allReports && allReports.length > 0) {
            for (let i = 0; i < allReports.length; i++) {
                const r = allReports[i];
                if (r._shamsiMonth) {
                    const mIdx = parseInt(r._shamsiMonth, 10) - 1;
                    if (mIdx >= 0 && mIdx < 12) {
                        monthCounts[mIdx]++;
                    }
                }
            }
        }

        const monthlyContainer = document.getElementById('chart-monthly');
        if (!monthlyContainer) return;

        const totalReports = monthCounts.reduce((acc, val) => acc + val, 0);
        const avgMonthly = totalReports > 0 ? (totalReports / 12).toFixed(1) : '۰';
        const maxVal = Math.max(...monthCounts, 0);
        const minVal = Math.min(...monthCounts);
        const peakIdx = maxVal > 0 ? monthCounts.indexOf(maxVal) : -1;
        const lowestIdx = monthCounts.indexOf(minVal);
        const peakMonthText = peakIdx >= 0 ? `${monthNames[peakIdx]} (${toPersianNum(maxVal)})` : 'ثبت‌نشده';
        const lowestMonthText = `${monthNames[lowestIdx]} (${toPersianNum(minVal)})`;
        const activeMonths = monthCounts.filter(c => c > 0).length;

        const svgWidth = 960;
        const svgHeight = 240;
        const padX = 55;
        const yTop = 26;
        const yBottom = 195;
        const effectiveMax = maxVal > 0 ? Math.ceil(maxVal * 1.25) : 4;
        const stepX = (svgWidth - padX * 2) / 11;

        const points = monthNames.map((name, i) => {
            const count = monthCounts[i];
            const ratio = count / effectiveMax;
            const x = (svgWidth - padX) - (i * stepX);
            const y = yBottom - (ratio * (yBottom - yTop));
            return { x, y, count, name, index: i };
        });

        function generateSpline(pts) {
            if (!pts || pts.length === 0) return '';
            if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
            let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
            for (let i = 0; i < pts.length - 1; i++) {
                const p0 = pts[i === 0 ? i : i - 1];
                const p1 = pts[i];
                const p2 = pts[i + 1];
                const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];

                const cp1x = p1.x + (p2.x - p0.x) / 6;
                const cp1y = p1.y + (p2.y - p0.y) / 6;
                const cp2x = p2.x - (p3.x - p1.x) / 6;
                const cp2y = p2.y - (p3.y - p1.y) / 6;

                d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
            }
            return d;
        }

        const linePath = generateSpline(points);
        const areaPath = `${linePath} L ${points[11].x.toFixed(1)} ${yBottom} L ${points[0].x.toFixed(1)} ${yBottom} Z`;

        const gridLevels = [0, 0.33, 0.66, 1];
        const gridLinesHtml = gridLevels.map(lvl => {
            const y = yBottom - lvl * (yBottom - yTop);
            const val = Math.round(lvl * effectiveMax);
            return `
                <line x1="40" y1="${y.toFixed(1)}" x2="${svgWidth - 40}" y2="${y.toFixed(1)}" stroke="rgba(255, 255, 255, 0.07)" stroke-dasharray="4 6" />
                <text x="${svgWidth - 32}" y="${(y + 4).toFixed(1)}" font-size="11" fill="#64748b" text-anchor="start" font-family="var(--font-main, 'IRANYekan', sans-serif)">${toPersianNum(val)}</text>
            `;
        }).join('');

        const dotsHtml = points.map(p => {
            const isPeak = p.count === maxVal && maxVal > 0;
            if (isPeak) {
                return `
                    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="8" fill="none" stroke="#38bdf8" stroke-width="1.5" class="pulsing-halo" />
                    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="#38bdf8" stroke="#ffffff" stroke-width="2" filter="url(#monthlyDotShadow)" />
                `;
            }
            if (p.count > 0) {
                return `
                    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="#38bdf8" stroke="#0f172a" stroke-width="1.5" />
                `;
            }
            return `
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2" fill="rgba(255, 255, 255, 0.18)" />
            `;
        }).join('');

        const xLabelsHtml = points.map((p, i) => {
            const isPeak = p.count === maxVal && maxVal > 0;
            const rightPct = ((svgWidth - p.x) / svgWidth * 100).toFixed(2);
            return `
                <div class="monthly-xaxis-item ${isPeak ? 'peak' : ''}" style="right: ${rightPct}%;">
                    <span class="monthly-xaxis-text">${p.name}</span>
                </div>
            `;
        }).join('');

        monthlyContainer.innerHTML = `
            <div class="monthly-chart-root">
                <!-- Top Summary & Stats Row -->
                <div class="monthly-stats-header">
                    <div class="monthly-primary-stat">
                        <span class="monthly-stat-title">کل گزارش‌های ثبت‌شده سال جاری</span>
                        <div class="monthly-stat-val-row">
                            <span class="monthly-stat-number">${toPersianNum(totalReports)}</span>
                            <span class="monthly-stat-unit">پرونده</span>
                            <div class="monthly-trend-pill">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline>
                                    <polyline points="17 6 23 6 23 12"></polyline>
                                </svg>
                                <span>میانگین ماهانه: ${toPersianNum(avgMonthly)}</span>
                            </div>
                        </div>
                    </div>

                    <div class="monthly-secondary-stats">
                        <div class="monthly-substat">
                            <span class="substat-label">بیشترین ثبت:</span>
                            <span class="substat-value high">${peakMonthText}</span>
                        </div>
                        <div class="monthly-substat-divider"></div>
                        <div class="monthly-substat">
                            <span class="substat-label">کمترین ثبت:</span>
                            <span class="substat-value low">${lowestMonthText}</span>
                        </div>
                        <div class="monthly-substat-divider"></div>
                        <div class="monthly-substat">
                            <span class="substat-label">ماه‌های فعال:</span>
                            <span class="substat-value">${toPersianNum(activeMonths)} از ۱۲ ماه</span>
                        </div>
                    </div>
                </div>

                <!-- Chart Canvas Area with Dot Grid & Spline Area -->
                <div class="monthly-chart-canvas-wrap" id="monthlyChartCanvasWrap">
                    <svg class="monthly-spline-svg" viewBox="0 0 ${svgWidth} ${svgHeight}" preserveAspectRatio="none">
                        <defs>
                            <pattern id="monthlyDotGrid" x="0" y="0" width="22" height="22" patternUnits="userSpaceOnUse">
                                <circle cx="11" cy="11" r="1.1" fill="rgba(255, 255, 255, 0.08)" />
                            </pattern>
                            <linearGradient id="monthlyAreaGradient" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.30" />
                                <stop offset="70%" stop-color="#38bdf8" stop-opacity="0.05" />
                                <stop offset="100%" stop-color="#38bdf8" stop-opacity="0" />
                            </linearGradient>
                            <filter id="monthlyLineShadow" x="-10%" y="-20%" width="120%" height="150%">
                                <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#0284c7" flood-opacity="0.65" />
                            </filter>
                            <filter id="monthlyDotShadow" x="-50%" y="-50%" width="200%" height="200%">
                                <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="rgba(0, 0, 0, 0.85)" />
                            </filter>
                        </defs>

                        <!-- Dot Grid Background -->
                        <rect x="0" y="0" width="100%" height="100%" fill="url(#monthlyDotGrid)" style="pointer-events: none;" />

                        <!-- Cartesian Horizontal Grid Lines & Ticks -->
                        ${gridLinesHtml}

                        <!-- Active Reference Tracking Line -->
                        <line id="monthlyRefLine" x1="0" y1="20" x2="0" y2="${yBottom}" stroke="#38bdf8" stroke-dasharray="4 4" stroke-width="1.5" style="display: none; pointer-events: none; opacity: 0.75;" />

                        <!-- Smooth Spline Gradient Area -->
                        <path class="monthly-spline-area" d="${areaPath}" fill="url(#monthlyAreaGradient)" />

                        <!-- Smooth Spline Line -->
                        <path class="monthly-spline-line" d="${linePath}" fill="none" stroke="#38bdf8" stroke-width="2.5" filter="url(#monthlyLineShadow)" />

                        <!-- Data Dots -->
                        ${dotsHtml}

                        <!-- Active Hover Dot Marker -->
                        <circle id="monthlyActiveDot" r="6.5" fill="#38bdf8" stroke="#ffffff" stroke-width="2.5" filter="url(#monthlyDotShadow)" style="display: none; pointer-events: none;" />
                    </svg>

                    <!-- X-Axis Labels (Persian Months RTL) -->
                    <div class="monthly-xaxis-bar">
                        ${xLabelsHtml}
                    </div>

                    <!-- Floating Interactive Tooltip -->
                    <div id="monthlyTooltip" class="monthly-custom-tooltip" style="display: none;">
                        <div class="monthly-tooltip-date" id="monthlyTooltipDate">فروردین</div>
                        <div class="monthly-tooltip-val-row">
                            <span class="monthly-tooltip-val" id="monthlyTooltipVal">۰ پرونده</span>
                            <span class="monthly-tooltip-pct" id="monthlyTooltipPct">[۰٪]</span>
                        </div>
                        <div class="monthly-tooltip-badge" id="monthlyTooltipBadge">ثبت‌شده در این ماه</div>
                    </div>
                </div>
            </div>
        `;

        const canvasWrap = document.getElementById('monthlyChartCanvasWrap');
        const refLine = document.getElementById('monthlyRefLine');
        const activeDot = document.getElementById('monthlyActiveDot');
        const tooltip = document.getElementById('monthlyTooltip');
        const tooltipDate = document.getElementById('monthlyTooltipDate');
        const tooltipVal = document.getElementById('monthlyTooltipVal');
        const tooltipPct = document.getElementById('monthlyTooltipPct');
        const tooltipBadge = document.getElementById('monthlyTooltipBadge');

        if (canvasWrap) {
            let chartMoveRaf = null;
            let lastEvent = null;

            canvasWrap.addEventListener('mousemove', (e) => {
                lastEvent = e;
                if (chartMoveRaf) return;
                chartMoveRaf = requestAnimationFrame(() => {
                    chartMoveRaf = null;
                    if (!lastEvent) return;
                    const ev = lastEvent;
                    const rect = canvasWrap.getBoundingClientRect();
                    const mouseX = ev.clientX - rect.left;
                    const svgX = (mouseX / rect.width) * svgWidth;

                    let nearestPt = points[0];
                    let minDiff = Infinity;
                    for (let i = 0; i < points.length; i++) {
                        const pt = points[i];
                        const diff = Math.abs(pt.x - svgX);
                        if (diff < minDiff) {
                            minDiff = diff;
                            nearestPt = pt;
                        }
                    }

                    if (refLine) {
                        refLine.style.display = 'block';
                        refLine.setAttribute('x1', nearestPt.x.toFixed(1));
                        refLine.setAttribute('x2', nearestPt.x.toFixed(1));
                    }

                    if (activeDot) {
                        activeDot.style.display = 'block';
                        activeDot.setAttribute('cx', nearestPt.x.toFixed(1));
                        activeDot.setAttribute('cy', nearestPt.y.toFixed(1));
                    }

                    if (tooltip) {
                        tooltip.style.display = 'block';
                        if (tooltipDate) tooltipDate.textContent = `${nearestPt.name} ماه`;
                        if (tooltipVal) tooltipVal.textContent = `${toPersianNum(nearestPt.count)} پرونده`;
                        const pct = totalReports > 0 ? ((nearestPt.count / totalReports) * 100).toFixed(1) : '۰';
                        if (tooltipPct) tooltipPct.textContent = `[${toPersianNum(pct)}٪]`;
                        if (tooltipBadge) {
                            if (nearestPt.count === maxVal && maxVal > 0) {
                                tooltipBadge.textContent = 'بیشترین ثبت سال جاری';
                                tooltipBadge.style.color = '#38bdf8';
                                tooltipBadge.style.background = 'rgba(56, 189, 248, 0.16)';
                            } else if (nearestPt.count > (totalReports / 12)) {
                                tooltipBadge.textContent = 'بالاتر از میانگین ماهانه';
                                tooltipBadge.style.color = '#34d399';
                                tooltipBadge.style.background = 'rgba(16, 185, 129, 0.16)';
                            } else if (nearestPt.count === 0) {
                                tooltipBadge.textContent = 'بدون ثبت گزارش';
                                tooltipBadge.style.color = '#94a3b8';
                                tooltipBadge.style.background = 'rgba(255, 255, 255, 0.06)';
                            } else {
                                tooltipBadge.textContent = 'ثبت‌شده در این ماه';
                                tooltipBadge.style.color = '#93c5fd';
                                tooltipBadge.style.background = 'rgba(59, 130, 246, 0.12)';
                            }
                        }

                        const ptClientX = (nearestPt.x / svgWidth) * rect.width;
                        const ptClientY = (nearestPt.y / svgHeight) * rect.height;
                        const clampedX = Math.max(75, Math.min(rect.width - 75, ptClientX));
                        tooltip.style.left = `${clampedX}px`;
                        tooltip.style.top = `${Math.max(12, ptClientY)}px`;
                    }
                });
            }, { passive: true });

            canvasWrap.addEventListener('mouseleave', () => {
                if (chartMoveRaf) {
                    cancelAnimationFrame(chartMoveRaf);
                    chartMoveRaf = null;
                }
                lastEvent = null;
                if (refLine) refLine.style.display = 'none';
                if (activeDot) activeDot.style.display = 'none';
                if (tooltip) tooltip.style.display = 'none';
            }, { passive: true });
        }
    }

    function renderClientSideAnalytics() {
        if (!allReports || allReports.length === 0) return;
        renderMonthlyChart();
    }

    mountRefreshButton('btnRefreshAnalytics', async () => {
        await renderAnalyticsDashboard(true);
        showToast('نمودارهای آماری بروزرسانی شدند', 2500, 'success');
        return true;
    }, 'خطا در دریافت اطلاعات آماری. ارتباط با سرور برقرار نشد.');

    function connectAdminSSE() {
        if (_sseConnection || typeof EventSource === 'undefined') return;
        if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) return;
        _sseConnection = new EventSource('/api/admin/events');

        _sseConnection.addEventListener('new_report', () => {
            scheduleReportsRefresh();
        });

        _sseConnection.addEventListener('new_message', (e) => {
            try {
                const data = JSON.parse(e.data);
                markReportHasNewMessage(data.report_id);
            } catch (_) { }
            scheduleReportsRefresh();
        });

        _sseConnection.addEventListener('regional_response', () => {
            scheduleReportsRefresh();
        });

        _sseConnection.addEventListener('session_revoked', (e) => {
            try {
                const data = JSON.parse(e.data || '{}');
                if (data.username && currentAdmin && currentAdmin.username !== data.username) {
                    return;
                }
                if (data.reason === 'TERMINATED_BY_SUPERUSER') {
                    handleAuthFailure('session_terminated', 'نشست کاری شما توسط پشتیبانی سامانه خاتمه یافت.');
                } else {
                    handleAuthFailure('concurrent_login', data.message || 'یک ورود جدید با حساب کاربری شما در دستگاه دیگری انجام شد و شما از این سامانه خارج شدید.');
                }
            } catch (_) {
                handleAuthFailure('concurrent_login', 'یک ورود جدید با حساب کاربری شما در دستگاه دیگری انجام شد و شما از این سامانه خارج شدید.');
            }
        });

        _sseConnection.addEventListener('heartbeat', () => {

        });

        _sseConnection.addEventListener('error', () => {
            if (_sseConnection && _sseConnection.readyState === EventSource.CLOSED) {
                _sseConnection = null;
                if (currentAdmin) {
                    adminFetch('/api/admin/me').catch(() => {});
                }
                startFallbackPolling();
            }
        });
    }

    function scheduleReportsRefresh() {
        clearTimeout(_refreshDebounceTimer);
        _refreshDebounceTimer = setTimeout(() => {
            fetchReports(true, false).catch(err => { console.error('Reports refresh failed:', err); });
            fetchNotifications().catch(err => { console.error('Notifications refresh failed:', err); });
        }, 200);
    }

    function markReportHasNewMessage(reportId) {
        if (!reportId) return;
        const rep = allReports.find(r => r.id === parseInt(reportId, 10));
        if (rep) rep.has_new_message = true;
        const tr = reportsBody ? reportsBody.querySelector(`tr[data-report-id="${reportId}"]`) : null;
        if (tr) tr.classList.add('row-new-message');
    }

    function startFallbackPolling() {
        if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) return;
        if (reportPollingInterval) return;
        reportPollingInterval = setInterval(() => {
            if (document.hidden) return;
            if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) return;
            fetchReports(false, false).catch(err => { console.error('Reports refresh failed:', err); });
        }, 15000);
        notifPollingInterval = setInterval(() => {
            if (document.hidden) return;
            if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) return;
            fetchNotifications().catch(err => { console.error('Notifications refresh failed:', err); });
        }, 15000);
    }

    function startBackgroundPolling() {
        if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) return;
        connectAdminSSE();
        if (!reportPollingInterval) {
            reportPollingInterval = setInterval(() => {
                if (document.hidden) return;
                if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) return;
                fetchReports(false, false).catch(err => { console.error('Reports refresh failed:', err); });
            }, 15000);
        }
        if (!notifPollingInterval) {
            notifPollingInterval = setInterval(() => {
                if (document.hidden) return;
                if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) return;
                fetchNotifications().catch(err => { console.error('Notifications refresh failed:', err); });
            }, 15000);
        }
    }

    function stopBackgroundPolling() {
        clearInterval(reportPollingInterval);
        clearInterval(notifPollingInterval);
        reportPollingInterval = null;
        notifPollingInterval = null;
        if (_sseConnection) {
            _sseConnection.close();
            _sseConnection = null;
        }
    }

    function handleAuthFailure(code, message, details = {}) {
        const isDashboardActive = dashboardSection && dashboardSection.style.display !== 'none' && !dashboardSection.classList.contains('d-none');
        if (!currentAdmin && !isDashboardActive) {
            return;
        }
        if (isAuthFailureHandled) return;
        isAuthFailureHandled = true;
        window.isKickoutHandled = true;

        if (timerInterval) {
            clearInterval(timerInterval);
            timerInterval = null;
        }
        stopBackgroundPolling();

        try {
            const csrfTok = getCsrfToken();
            fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin', headers: csrfTok ? { 'X-CSRF-Token': csrfTok } : {} }).catch(() => {});
        } catch (_) {}

        sessionStorage.removeItem('herasat_csrf');
        sessionStorage.removeItem('2fa_prompt_shown');
        currentAdmin = null;
        window.currentAdmin = null;
        allReports = [];
        window.allReports = [];
        if (reportsBody) reportsBody.innerHTML = '';

        document.querySelectorAll('.admin-modal-overlay').forEach(m => m.style.display = 'none');
        cancelMFAStep();

        if (dashboardSection) {
            dashboardSection.style.display = 'none';
            dashboardSection.classList.add('d-none');
        }
        if (loginSection) {
            loginSection.style.display = 'flex';
            loginSection.classList.remove('d-none');
        }
        loadAdminCaptcha();

        if (!details.fromBroadcast) {
            broadcastAuthEvent(code === 'logout' ? 'logout' : 'auth_failure', { code, message, reason: details.reason });
        }

        if (code === 'logout' || details.silent) {
            isAuthFailureHandled = false;
            window.isKickoutHandled = false;
            return;
        }

        let title = 'پایان نشست کاری';
        let desc = message || 'نشست کاری شما نامعتبر است یا خاتمه یافته است. لطفاً مجدداً وارد شوید.';
        let variant = 'warning';
        let iconType = 'shield-alert';

        if (code === 'session_expired') {
            if (details.reason === 'absolute') {
                title = 'پایان سقف مجاز نشست کاری';
                desc = 'سقف مجاز فعالیت در سامانه (۱۲ ساعت) به پایان رسید. جهت حفظ امنیت، لطفاً مجدداً وارد شوید.';
            } else {
                title = 'پایان نشست کاری';
                desc = 'نشست کاری شما به دلیل عدم فعالیت به پایان رسید. لطفاً مجدداً وارد شوید.';
            }
        } else if (code === 'session_terminated') {
            title = 'خاتمه نشست توسط پشتیبانی';
            desc = message || 'نشست کاری شما توسط پشتیبانی سامانه خاتمه یافت.';
            variant = 'danger';
        } else if (code === 'concurrent_login') {
            title = 'خروج همزمان از حساب کاربری';
            desc = message || 'یک ورود جدید با حساب کاربری شما در دستگاه دیگری انجام شد و شما از این سامانه خارج شدید.';
            variant = 'danger';
        } else if (code === 'csrf_invalid' || code === 'csrf_missing') {
            title = 'خطای امنیتی نشست';
            desc = 'شناسه امنیتی درخواست نامعتبر است یا نشست منقضی گردیده است. جهت حفظ امنیت از سامانه خارج شدید.';
            variant = 'danger';
        } else if (code === 'origin_invalid') {
            title = 'خطای امنیتی مبدأ درخواست';
            desc = 'درخواست ارسالی از مبدأ شبکه غیرمجاز تشخیص داده شد و نشست کاری شما متوقف گردید.';
            variant = 'danger';
        } else if (code === 'ip_not_allowed') {
            title = 'محدودیت دسترسی شبکه';
            desc = message || 'دسترسی به بخش مدیریت از این آدرس شبکه مجاز نمی‌باشد.';
            variant = 'danger';
        }

        if (typeof showConfirmDialog === 'function') {
            showConfirmDialog({
                title: title,
                description: desc,
                singleButton: true,
                confirmText: 'ورود مجدد به سامانه',
                variant: variant,
                iconType: iconType
            }).finally(() => {
                isAuthFailureHandled = false;
                window.isKickoutHandled = false;
                const userInput = document.getElementById('adminUsername') || document.querySelector('#loginForm input[name="username"]');
                if (userInput) userInput.focus();
            });
        } else {
            const loginMsgEl = document.getElementById('loginMessage');
            if (loginMsgEl) {
                loginMsgEl.textContent = desc;
                loginMsgEl.style.display = 'block';
            }
            isAuthFailureHandled = false;
            window.isKickoutHandled = false;
        }
    }
    window.handleAuthFailure = handleAuthFailure;

    if (_authSyncChannel) {
        _authSyncChannel.onmessage = (event) => {
            const msg = event && event.data;
            if (msg && msg.type === 'logout') {
                handleAuthFailure('logout', '', { fromBroadcast: true, silent: true });
            } else if (msg && msg.type === 'auth_failure') {
                handleAuthFailure(msg.code || 'session_invalid', msg.message || '', { fromBroadcast: true, reason: msg.reason });
            }
        };
    }

    window.addEventListener('storage', (event) => {
        if (event.key === 'herasat_auth_sync' && event.newValue) {
            try {
                const msg = JSON.parse(event.newValue);
                if (msg && msg.type === 'logout') {
                    handleAuthFailure('logout', '', { fromBroadcast: true, silent: true });
                } else if (msg && msg.type === 'auth_failure') {
                    handleAuthFailure(msg.code || 'session_invalid', msg.message || '', { fromBroadcast: true, reason: msg.reason });
                }
            } catch (_) {}
        }
    });

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && dashboardSection && dashboardSection.style.display !== 'none' && !dashboardSection.classList.contains('d-none') && currentAdmin) {
            fetchReports(false, false).catch(err => { console.error('Reports refresh failed:', err); });
            fetchNotifications().catch(err => { console.error('Notifications refresh failed:', err); });
        }
    });

    async function checkAdminProfile(isPostLogin = false) {
        try {
            const res = await adminFetch('/api/admin/me', { skipGlobalError: true });
            if (res.ok) {
                currentAdmin = await res.json();
                isAuthFailureHandled = false;
                if (typeof window !== 'undefined') {
                    window.isKickoutHandled = false;
                }
                if (currentAdmin && currentAdmin.csrf_token) {
                    sessionStorage.setItem('herasat_csrf', currentAdmin.csrf_token);
                }
                if (currentAdmin && (currentAdmin.server_time_unix_ms || currentAdmin.server_time) && typeof window.__syncServerTime === 'function') {
                    window.__syncServerTime(currentAdmin.server_time_unix_ms || currentAdmin.server_time);
                }
                setupSuperuserUI();
                checkMustChangePasswordPolicy();
                check2FAEnforcementNotice();
                return true;
            }
        } catch (e) {
            console.error("Failed to check profile", e);
        }
        return false;
    }

    function checkMustChangePasswordPolicy() {
        if (!currentAdmin) return;
        const modalForcePwd = document.getElementById('modal-force-change-password');
        const reasonText = document.getElementById('force-pwd-reason-text');

        if (currentAdmin.must_change_password) {
            if (modalForcePwd) modalForcePwd.style.display = 'flex';
            if (reasonText) {
                if (currentAdmin.is_password_expired) {
                    reasonText.textContent = 'هشدار امنیتی: مدت زمان اعتبار ۳۰ روزه رمز عبور شما به پایان رسیده است. طبق خط‌مشی امنیتی سامانه، تعیین رمز عبور جدید پیش از ورود به کارتابل الزامی می‌باشد.';
                } else {
                    reasonText.textContent = 'توجه: تغییر رمز عبور حساب کاربری شما توسط پشتیبانی سامانه الزامی شده است. لطفاً کلمه عبور جدید و امن خود را تعیین فرمایید.';
                }
            }
        } else {
            if (modalForcePwd) modalForcePwd.style.display = 'none';
        }
    }

    function check2FAEnforcementNotice() {
        if (!currentAdmin || currentAdmin.totp_enabled) return;
        if (currentAdmin.must_change_password) return;
        if (sessionStorage.getItem('2fa_prompt_shown') === 'true') return;
        sessionStorage.setItem('2fa_prompt_shown', 'true');

        setTimeout(async () => {
            if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none')) {
                return;
            }
            if (!currentAdmin || currentAdmin.totp_enabled) return;
            const adminFullName = (currentAdmin.full_name && currentAdmin.full_name.trim()) || currentAdmin.username || 'همکار گرامی';
            const confirmed = await showConfirmDialog({
                title: `همکار گرامی، ${adminFullName}`,
                description: 'احراز هویت دومرحله‌ای حساب کاربری شما هنوز فعال نشده است. لطفاً جهت افزایش ضریب امنیت حساب خود، در اسرع وقت نسبت به فعال‌سازی آن اقدام فرمایید.',
                confirmText: 'فعال‌سازی احراز هویت',
                cancelText: 'بعداً یادآوری کن',
                variant: 'warning',
                iconType: 'shield-alert'
            });

            if (confirmed) {
                if (modal2FA) modal2FA.style.display = 'flex';
                reset2FAModalViews();
                await refresh2FAStatus();
                if (btnStartSetup2FA) {
                    btnStartSetup2FA.click();
                }
            }
        }, 400);
    }

    function setupSuperuserUI() {
        const fullnameEl = document.getElementById('header-admin-fullname');
        const roleEl = document.getElementById('header-admin-role');
        const menuFullnameEl = document.getElementById('menu-admin-fullname');
        const menuRoleEl = document.getElementById('menu-admin-role');
        if (currentAdmin) {
            const name = currentAdmin.full_name || currentAdmin.username;
            const role = currentAdmin.role_title || 'کارشناس حراست';
            if (fullnameEl) fullnameEl.textContent = name;
            if (roleEl) roleEl.textContent = role;
            if (menuFullnameEl) menuFullnameEl.textContent = name;
            if (menuRoleEl) menuRoleEl.textContent = role;
        }

        const isSuper = Boolean(currentAdmin && (currentAdmin.is_superuser === true || currentAdmin.role === 'superuser'));
        const deleteReportBtn = document.getElementById('btnDeleteReportSuperuser');
        if (isSuper) {
            if (tabBtnAdvanced) tabBtnAdvanced.style.display = 'inline-flex';
        } else {
            if (tabBtnAdvanced) tabBtnAdvanced.style.display = 'none';
            if (advancedSection) advancedSection.style.display = 'none';
            if (reportsInboxSection) reportsInboxSection.style.display = 'block';
            if (deleteReportBtn) {
                deleteReportBtn.classList.add('d-none');
                deleteReportBtn.style.setProperty('display', 'none', 'important');
            }
        }

        if (currentAdmin && currentAdmin.role === 'navahi_manategh') {
            const regOpt = filterReadStatus ? filterReadStatus.querySelector('option[value="regional_response"]') : null;
            if (regOpt) regOpt.remove();
            if (typeof TABLE_COLUMN_FILTERS !== 'undefined' && TABLE_COLUMN_FILTERS.status) {
                TABLE_COLUMN_FILTERS.status.cycle = ['all', 'unread', 'read', 'responded', 'new_message'];
                if (TABLE_COLUMN_FILTERS.status.labels) {
                    delete TABLE_COLUMN_FILTERS.status.labels.regional_response;
                }
            }
            if (typeof adminCustomSelectControllers !== 'undefined') {
                const ctrl = adminCustomSelectControllers.get('filter-read-status');
                if (ctrl) ctrl.sync();
            }
        }
    }

    function switchMainTab(tabName) {
        if (tabName === 'reports') {
            tabBtnReports?.classList.add('active');
            tabBtnAnalytics?.classList.remove('active');
            tabBtnAdvanced?.classList.remove('active');
            if (reportsInboxSection) reportsInboxSection.style.display = 'block';
            if (detailSection) detailSection.style.display = 'none';
            if (listSection) listSection.style.display = 'block';
            if (filterContainer) filterContainer.style.display = '';
            reportsInboxSection?.classList.remove('in-detail-view');
            updateBulkToolbar();
            if (advancedSection) advancedSection.style.display = 'none';
            if (analyticsSection) analyticsSection.style.display = 'none';
            fetchReports(true, true).catch(err => { console.error('Reports refresh failed:', err); });
            fetchNotifications().catch(err => { console.error('Notifications refresh failed:', err); });
        } else if (tabName === 'analytics') {
            tabBtnAnalytics?.classList.add('active');
            tabBtnReports?.classList.remove('active');
            tabBtnAdvanced?.classList.remove('active');
            if (reportsInboxSection) reportsInboxSection.style.display = 'none';
            if (detailSection) detailSection.style.display = 'none';
            if (advancedSection) advancedSection.style.display = 'none';
            if (analyticsSection) analyticsSection.style.display = 'block';
            const anaSkeleton = document.getElementById('analytics-skeleton-content');
            const anaActual = document.getElementById('analytics-actual-content');
            if (anaSkeleton) anaSkeleton.classList.remove('d-none');
            if (anaActual) anaActual.classList.add('d-none');
            renderAnalyticsDashboard(true).catch(() => { });
        } else if (tabName === 'advanced') {
            if (!currentAdmin || !currentAdmin.is_superuser) {
                showToast('دسترسی به این بخش برای حساب شما مجاز نمی‌باشد.', 3000, 'error');
                return;
            }
            tabBtnAdvanced?.classList.add('active');
            tabBtnReports?.classList.remove('active');
            tabBtnAnalytics?.classList.remove('active');
            if (reportsInboxSection) reportsInboxSection.style.display = 'none';
            if (detailSection) detailSection.style.display = 'none';
            if (analyticsSection) analyticsSection.style.display = 'none';
            if (advancedSection) advancedSection.style.display = 'block';

            const activeSubBtn = document.querySelector('.adv-subnav-btn.active');
            const target = activeSubBtn ? activeSubBtn.getAttribute('data-target') : 'adv-view-users';
            loadAdvSubView(target);
        }
        if (window.TatweelTypography) window.TatweelTypography.recheckOverflow();
    }

    tabBtnReports?.addEventListener('click', () => switchMainTab('reports'));
    tabBtnAnalytics?.addEventListener('click', () => switchMainTab('analytics'));
    tabBtnAdvanced?.addEventListener('click', () => switchMainTab('advanced'));

    document.querySelectorAll('.adv-subnav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-target');
            document.querySelectorAll('.adv-subnav-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            loadAdvSubView(targetId);
        });
    });

    mountRefreshButton('btn-refresh-pending-redactions', fetchPendingRedactions);

    document.getElementById('adv-redactions-tbody')?.addEventListener('click', (event) => {
        const trigger = event.target.closest('button[data-action]');
        if (!trigger) return;
        const pendingId = Number(trigger.getAttribute('data-id'));
        if (!pendingId) return;
        if (trigger.getAttribute('data-action') === 'approve-redaction') {
            decideRedaction(pendingId, 'approve', trigger);
        } else if (trigger.getAttribute('data-action') === 'reject-redaction') {
            decideRedaction(pendingId, 'reject', trigger);
        }
    });

    let pendingRedactionItems = [];

    function renderRedactionsSkeleton(count = 4) {
        const tbody = document.getElementById('adv-redactions-tbody');
        if (!tbody) return;
        let html = '';
        for (let i = 0; i < count; i++) {
            html += `<tr class="skeleton-tr" aria-hidden="true">
                <td><div class="skeleton-shimmer" style="width:60px;height:18px;border-radius:4px;"></div></td>
                <td><div class="skeleton-shimmer" style="width:48px;height:18px;border-radius:4px;"></div></td>
                <td><div class="skeleton-shimmer" style="width:90px;height:18px;border-radius:4px;"></div></td>
                <td><div class="skeleton-shimmer" style="width:130px;height:18px;border-radius:4px;"></div></td>
                <td><div class="skeleton-shimmer" style="width:150px;height:18px;border-radius:4px;"></div></td>
                <td><div class="skeleton-shimmer" style="width:100px;height:18px;border-radius:4px;"></div></td>
                <td><div class="skeleton-shimmer" style="width:72px;height:26px;border-radius:6px;"></div></td>
            </tr>`;
        }
        tbody.innerHTML = html;
    }

    function redactionScopeBadges(item) {
        const chips = [];
        if (item.redact_name) chips.push('نام گزارش‌دهنده');
        if (item.redact_phone) chips.push('شماره تماس');
        if (item.redact_description) chips.push('متن گزارش');
        const fileCount = Array.isArray(item.redact_file_ids) ? item.redact_file_ids.length : 0;
        if (fileCount > 0) chips.push(`پیوست (${toPersianNum(fileCount)} فایل)`);
        if (chips.length === 0) {
            return '<span class="badge-2 badge-2-secondary"><span class="badge-2-dot" aria-hidden="true"></span><span>دامنه‌ای انتخاب نشده</span></span>';
        }
        return chips.map(label => `<span class="badge-2 badge-2-info"><span class="badge-2-dot" aria-hidden="true"></span><span>${escapeHTML(label)}</span></span>`).join(' ');
    }

    function renderRedactionsTable(items) {
        const tbody = document.getElementById('adv-redactions-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        if (!items || items.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:22px;color:var(--text-muted);">صف تأیید خالی است؛ در ۲۴ ساعت گذشته درخواست پاک‌سازی ثبت نشده.</td></tr>';
            return;
        }

        const viewer = currentAdmin && currentAdmin.username ? currentAdmin.username : '';
        let html = '';
        items.forEach(item => {
            const isRequester = item.requested_by === viewer;
            const actions = isRequester
                ? '<span class="badge-2 badge-2-secondary" data-tooltip="درخواست‌کننده نمی‌تواند تأییدکننده باشد"><span>در انتظار مدیر دیگر</span></span>'
                : `<button type="button" class="btn-action btn-danger btn-icon-only" data-action="approve-redaction" data-id="${item.id}" data-tooltip="تأیید و اجرای پاک‌سازی" aria-label="تأیید و اجرای پاک‌سازی">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 12 2 2 4-4"></path><circle cx="12" cy="12" r="9"></circle></svg>
                    </button>
                    <button type="button" class="btn-action btn-secondary btn-icon-only" data-action="reject-redaction" data-id="${item.id}" data-tooltip="رد درخواست پاک‌سازی" aria-label="رد درخواست پاک‌سازی">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>
                    </button>`;

            html += `<tr>
                <td><span class="redaction-id">#${toPersianNum(item.id)}</span></td>
                <td><span class="redaction-report">پرونده ${toPersianNum(item.report_id)}</span></td>
                <td>${escapeHTML(item.requested_by || '—')}</td>
                <td>${redactionScopeBadges(item)}</td>
                <td><span class="redaction-reason">${escapeHTML(item.reason || 'بدون توضیح')}</span></td>
                <td><span class="redaction-time">${escapeHTML(formatJalaliDateTime(item.requested_at))}</span></td>
                <td><div class="redaction-actions">${actions}</div></td>
            </tr>`;
        });
        tbody.innerHTML = html;
    }

    async function fetchPendingRedactions() {
        const tbody = document.getElementById('adv-redactions-tbody');
        if (!tbody) return;
        renderRedactionsSkeleton(4);

        try {
            const res = await adminFetch('/api/admin/report/pending-redactions');
            if (res.status === 403) {
                tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:22px;color:var(--color-danger);">دسترسی به صف تأیید پاک‌سازی فقط برای مدیر ارشد سامانه مجاز است.</td></tr>';
                return false;
            }
            if (!res.ok) throw new Error('دریافت صف تأیید پاک‌سازی انجام نشد');

            pendingRedactionItems = await res.json();
            renderRedactionsTable(pendingRedactionItems);

            const totalEl = document.getElementById('adv-redact-total');
            if (totalEl) totalEl.textContent = toPersianNum(pendingRedactionItems.length);

            const oldestEl = document.getElementById('adv-redact-oldest');
            if (oldestEl) {
                oldestEl.textContent = pendingRedactionItems.length > 0
                    ? formatJalaliDateTime(pendingRedactionItems[0].requested_at)
                    : '—';
            }
            return true;
        } catch (e) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:22px;color:var(--color-danger);">خطا: ${escapeHTML(e.message)}</td></tr>`;
            return false;
        }
    }

    async function decideRedaction(pendingId, decision, buttonEl = null) {
        const approving = decision === 'approve';
        const confirmed = await showConfirmDialog({
            title: approving ? 'تأیید پاک‌سازی پرونده' : 'رد درخواست پاک‌سازی',
            description: approving
                ? 'با تأیید شما، بخش‌های انتخاب‌شده این پرونده برای همیشه پاک می‌شوند و بازیابی امکان‌پذیر نیست. این تصمیم در زنجیره حسابرسی ثبت می‌شود.'
                : 'درخواست پاک‌سازی رد می‌شود و محتوای پرونده دست‌نخورده می‌ماند. این تصمیم در زنجیره حسابرسی ثبت می‌شود.',
            confirmText: approving ? 'تأیید و اجرای پاک‌سازی' : 'رد درخواست',
            cancelText: 'انصراف',
            variant: approving ? 'danger' : 'warning',
            iconType: 'shield-alert'
        });
        if (!confirmed) return;

        window.AdminActionButton?.setLoading(buttonEl, true);
        try {
            const res = await adminFetch('/api/admin/report/redact', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: decision, pending_id: pendingId })
            });
            if (!res.ok) {
                let message = approving ? 'تأیید درخواست پاک‌سازی انجام نشد' : 'رد درخواست پاک‌سازی انجام نشد';
                try {
                    const err = await res.json();
                    if (err && err.message) message = err.message;
                } catch (_) { }
                throw new Error(message);
            }
            showToast(approving ? 'پاک‌سازی پرونده با تأیید شما اجرا شد' : 'درخواست پاک‌سازی رد شد', 3200, 'success');
            fetchPendingRedactions();
        } catch (e) {
            showToast(e.message || 'خطا در ثبت تصمیم پاک‌سازی', 4000, 'error');
        } finally {
            window.AdminActionButton?.setLoading(buttonEl, false);
        }
    }

    function loadAdvSubView(targetId) {
        document.querySelectorAll('.adv-subview').forEach(v => {
            if (v.id === targetId) {
                v.style.display = 'block';
            } else {
                v.style.display = 'none';
            }
        });
        if (window.TatweelTypography) window.TatweelTypography.recheckOverflow();

        if (targetId === 'adv-view-users') {
            renderUsersTableSkeleton(5);
            fetchAdminUsers();
        } else if (targetId === 'adv-view-audit') {
            renderAuditTableSkeleton(6);
            fetchAuditLogs();
        } else if (targetId === 'adv-view-sessions') {
            renderSessionsTableSkeleton(5);
            fetchActiveSessions();
        } else if (targetId === 'adv-view-system') {
            renderSystemStatusSkeleton();
            fetchSystemStatus();
        } else if (targetId === 'adv-view-redactions') {
            renderRedactionsSkeleton(4);
            fetchPendingRedactions();
        }
    }

    let allAdminUsers = [];
    let filteredAdminUsers = [];
    const pendingUserDeletions = new Set();
    let adminUserActiveFilterPreset = 'all';
    let adminUsersCurrentPage = 1;
    const adminUsersPageSize = 25;

    function applyAdminUsersFilter(resetPage = true) {
        if (!Array.isArray(allAdminUsers)) return;
        if (resetPage) adminUsersCurrentPage = 1;
        const searchInput = document.getElementById('user-filter-search');
        const q = searchInput ? (function(str) {
            if (!str) return '';
            const fa2en = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
            const ar2en = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
            return String(str).replace(/[۰-۹]/g, c => fa2en[c]).replace(/[٠-٩]/g, c => ar2en[c]).toLowerCase().trim();
        })(searchInput.value || '') : '';

        let filtered = allAdminUsers;

        if (adminUserActiveFilterPreset === 'edare_kol') {
            filtered = filtered.filter(u => (u.role === 'edare_kol') || (!u.role && !u.is_superuser));
        } else if (adminUserActiveFilterPreset === 'raees_herasat') {
            filtered = filtered.filter(u => u.role === 'raees_herasat');
        } else if (adminUserActiveFilterPreset === 'navahi_manategh') {
            filtered = filtered.filter(u => u.role === 'navahi_manategh');
        } else if (adminUserActiveFilterPreset === 'superuser') {
            filtered = filtered.filter(u => u.is_superuser || u.role === 'superuser');
        } else if (adminUserActiveFilterPreset === 'inactive') {
            filtered = filtered.filter(u => !u.is_active);
        } else if (adminUserActiveFilterPreset === 'expired_password') {
            filtered = filtered.filter(u => u.is_password_expired);
        } else if (adminUserActiveFilterPreset === 'totp_enabled') {
            filtered = filtered.filter(u => u.totp_enabled);
        } else if (adminUserActiveFilterPreset === 'locked') {
            filtered = filtered.filter(u => u.is_locked);
        }

        if (q) {
            filtered = filtered.filter(u => {
                const norm = function(str) {
                    if (!str) return '';
                    const fa2en = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
                    const ar2en = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
                    return String(str).replace(/[۰-۹]/g, c => fa2en[c]).replace(/[٠-٩]/g, c => ar2en[c]).toLowerCase().trim();
                };
                const name = norm(u.full_name || '');
                const uname = norm(u.username || '');
                const title = norm(u.role_title || '');
                const id = String(u.id || '');
                return name.includes(q) || uname.includes(q) || title.includes(q) || id.includes(q);
            });
        }

        filteredAdminUsers = filtered;
        renderAdminUsersPage();
    }

    function renderAdminUsersPage() {
        const totalItems = filteredAdminUsers.length;
        const totalPages = Math.ceil(totalItems / adminUsersPageSize) || 1;

        if (adminUsersCurrentPage < 1) adminUsersCurrentPage = 1;
        if (adminUsersCurrentPage > totalPages) adminUsersCurrentPage = totalPages;

        const usersBox = document.getElementById('users-pagination-box');
        const usersInfo = document.getElementById('users-pagination-info');
        const usersControls = document.getElementById('users-pagination-controls');

        if (totalItems <= adminUsersPageSize) {
            if (usersBox) usersBox.style.display = 'none';
            renderUsersTable(filteredAdminUsers);
            return;
        }

        if (usersBox) usersBox.style.display = 'flex';

        const startIdx = (adminUsersCurrentPage - 1) * adminUsersPageSize;
        const endIdx = Math.min(startIdx + adminUsersPageSize, totalItems);
        const pageItems = filteredAdminUsers.slice(startIdx, endIdx);

        renderUsersTable(pageItems);

        if (usersInfo) {
            const startFa = toPersianNum(startIdx + 1);
            const endFa = toPersianNum(endIdx);
            const totalFa = toPersianNum(totalItems);
            usersInfo.textContent = `نمایش کاربر ${startFa} تا ${endFa} از ${totalFa}`;
        }

        if (usersControls) {
            usersControls.innerHTML = buildPaginationHTML(adminUsersCurrentPage, totalPages);
        }
    }

    function renderUsersTableSkeleton(count = 5) {
        const tbody = document.getElementById('adv-users-tbody');
        if (!tbody) return;
        let html = '';
        for (let i = 0; i < count; i++) {
            html += `
                <tr class="skeleton-tr" aria-hidden="true">
                    <td><div class="skeleton-shimmer" style="width:16px; height:16px; border-radius:4px; margin:0 auto;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:24px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:90px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:120px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:80px; height:20px; border-radius:10px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:70px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:60px; height:20px; border-radius:10px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:110px; height:16px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:70px; height:26px; border-radius:6px;"></div></td>
                </tr>
            `;
        }
        tbody.innerHTML = html;
    }

    async function fetchAdminUsers() {
        const tbody = document.getElementById('adv-users-tbody');
        if (!tbody) return;
        renderUsersTableSkeleton(5);

        try {
            const res = await adminFetch('/api/admin/users');
            if (res.status === 403) {
                tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:20px; color:var(--color-danger);">دسترسی به بخش مدیریت کاربران محدود به پشتیبانی سامانه است.</td></tr>';
                return false;
            }
            if (!res.ok) throw new Error('خطا در دریافت کاربران');

            allAdminUsers = (await res.json()).filter(u => !pendingUserDeletions.has(u.id));
            applyAdminUsersFilter();

            const totalEl = document.getElementById('adv-users-total');
            const activeEl = document.getElementById('adv-users-active');
            const superEl = document.getElementById('adv-users-super');
            if (totalEl) totalEl.textContent = toPersianNum(allAdminUsers.length);
            if (activeEl) activeEl.textContent = toPersianNum(allAdminUsers.filter(u => u.is_active).length);
            if (superEl) superEl.textContent = toPersianNum(allAdminUsers.filter(u => u.is_superuser).length);
            return true;
        } catch (e) {

            tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:20px; color:var(--color-danger);">خطا: ${escapeHTML(e.message)}</td></tr>`;
            return false;
        }
    }

    function validatePasswordComplexity(pwd) {
        if (!pwd || pwd.length < 12) {
            return 'رمز عبور باید حداقل ۱۲ کاراکتر باشد.';
        }
        if (!/[A-Z]/.test(pwd)) {
            return 'رمز عبور باید حداقل شامل یک حرف بزرگ انگلیسی (A-Z) باشد.';
        }
        if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(pwd)) {
            return 'رمز عبور باید حداقل شامل یک نماد یا کاراکتر خاص (!@#$%^&*...) باشد.';
        }
        return null;
    }

    let selectedAdminUserIds = new Set();

    function updateAdminUsersBulkToolbar() {
        const toolbar = document.getElementById('adminUsersBulkToolbar');
        const countEl = document.getElementById('adminUsersBulkCount');
        const selectAllCheckbox = document.getElementById('selectAllAdminUsers');
        const size = selectedAdminUserIds.size;

        if (countEl) countEl.textContent = toPersianNum(size);
        if (toolbar) toolbar.style.display = size > 0 ? 'flex' : 'none';

        const visibleCheckboxes = Array.from(document.querySelectorAll('.user-bulk-checkbox:not(:disabled)'));
        if (selectAllCheckbox && visibleCheckboxes.length > 0) {
            const checkedCount = visibleCheckboxes.filter(cb => cb.checked).length;
            selectAllCheckbox.checked = checkedCount === visibleCheckboxes.length;
            selectAllCheckbox.indeterminate = checkedCount > 0 && checkedCount < visibleCheckboxes.length;
        } else if (selectAllCheckbox) {
            selectAllCheckbox.checked = false;
            selectAllCheckbox.indeterminate = false;
        }
    }

    const selectAllAdminUsers = document.getElementById('selectAllAdminUsers');
    selectAllAdminUsers?.addEventListener('change', () => {
        const checked = selectAllAdminUsers.checked;
        const checkboxes = document.querySelectorAll('.user-bulk-checkbox:not(:disabled)');
        checkboxes.forEach(cb => {
            cb.checked = checked;
            const id = parseInt(cb.getAttribute('data-id'), 10);
            if (checked) {
                selectedAdminUserIds.add(id);
            } else {
                selectedAdminUserIds.delete(id);
            }
        });
        updateAdminUsersBulkToolbar();
    });

    document.getElementById('btnAdminBulkCancel')?.addEventListener('click', () => {
        selectedAdminUserIds.clear();
        document.querySelectorAll('.user-bulk-checkbox').forEach(cb => { cb.checked = false; });
        updateAdminUsersBulkToolbar();
    });

    function promptBulkDeletePhrase() {
        return new Promise((resolve) => {
            const modal = document.getElementById('modal-bulk-delete-phrase');
            const input = document.getElementById('bulkDeletePhraseInput');
            const btnConfirm = document.getElementById('btnConfirmBulkDeletePhrase');
            const btnCancel = document.getElementById('btnCancelBulkDeletePhrase');
            const btnClose = document.getElementById('btn-close-bulk-delete-modal');

            if (!modal || !input || !btnConfirm) {
                resolve(true);
                return;
            }

            function normalizePhrase(s) {
                if (!s) return '';
                return s
                    .replace(/[\u200c\u200b\s]+/g, ' ')
                    .replace(/ي/g, 'ی')
                    .replace(/ك/g, 'ک')
                    .replace(/ة/g, 'ه')
                    .trim();
            }

            const targetPhrase = normalizePhrase('بله از حذف این حساب ها اطمینان دارم');

            input.value = '';
            btnConfirm.disabled = true;
            btnConfirm.style.opacity = '0.5';
            btnConfirm.style.cursor = 'not-allowed';
            modal.style.display = 'flex';

            let resolved = false;

            function cleanup(res) {
                if (resolved) return;
                resolved = true;
                modal.style.display = 'none';
                input.removeEventListener('input', onInput);
                input.removeEventListener('keydown', onKeyDown);
                btnConfirm.removeEventListener('click', onConfirm);
                btnCancel?.removeEventListener('click', onCancel);
                btnClose?.removeEventListener('click', onCancel);
                modal.removeEventListener('click', onBackdrop);
                resolve(res);
            }

            function onInput() {
                const val = normalizePhrase(input.value);
                const isMatch = val === targetPhrase;
                btnConfirm.disabled = !isMatch;
                btnConfirm.style.opacity = isMatch ? '1' : '0.5';
                btnConfirm.style.cursor = isMatch ? 'pointer' : 'not-allowed';
            }

            function onKeyDown(e) {
                if (e.key === 'Enter' && !btnConfirm.disabled) {
                    e.preventDefault();
                    cleanup(true);
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cleanup(false);
                }
            }

            function onConfirm() {
                if (!btnConfirm.disabled) {
                    cleanup(true);
                }
            }

            function onCancel() {
                cleanup(false);
            }

            function onBackdrop(e) {
                if (e.target === modal) {
                    cleanup(false);
                }
            }

            input.addEventListener('input', onInput);
            input.addEventListener('keydown', onKeyDown);
            btnConfirm.addEventListener('click', onConfirm);
            btnCancel?.addEventListener('click', onCancel);
            btnClose?.addEventListener('click', onCancel);
            modal.addEventListener('click', onBackdrop);

            setTimeout(() => {
                input.focus();
            }, 60);
        });
    }

    async function executeAdminBulkAction(action, title, description, confirmText = 'تأیید و اعمال گروهی', variant = 'danger', iconType = 'shield-alert', buttonEl = null) {
        const userIds = Array.from(selectedAdminUserIds);
        if (userIds.length === 0) return;

        const countFa = toPersianNum(userIds.length);
        const fullDesc = `${description}\n(تعداد کاربران انتخاب‌شده: ${countFa} کاربر)`;

        const confirmed = await showConfirmDialog({
            title,
            description: fullDesc,
            confirmText,
            cancelText: 'انصراف',
            variant,
            iconType
        });
        if (!confirmed) return;

        if (action === 'delete') {
            const phraseConfirmed = await promptBulkDeletePhrase();
            if (!phraseConfirmed) return;
        }

        window.AdminActionButton?.setLoading(buttonEl, true);
        try {
            const res = await adminFetch('/api/admin/users/bulk-action', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, user_ids: userIds })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                showToast(data.message || 'خطا در اجرای عملیات گروهی بر روی کاربران.', 3500, 'error');
                return;
            }
            selectedAdminUserIds.clear();
            updateAdminUsersBulkToolbar();
            cachedForwardingRecipients = null;
            showToast(data.message || 'عملیات گروهی با موفقیت اعمال گردید.', 3500, 'success');
            fetchAdminUsers();
        } catch (e) {
            showToast('خطا در برقراری ارتباط با سرور جهت اعمال عملیات گروهی.', 3500, 'error');
        } finally {
            window.AdminActionButton?.setLoading(buttonEl, false);
        }
    }

    document.getElementById('btnAdminBulkActivate')?.addEventListener('click', (e) => {
        executeAdminBulkAction('activate', 'فعالسازی حساب‌های کاربری', 'آیا از فعال‌سازی مجدد حساب مدیران انتخابی اطمینان دارید؟ دسترسی آنها به پنل برقرار خواهد شد.', 'بله، فعالسازی حساب‌ها', 'primary', 'check-circle', e.currentTarget);
    });

    document.getElementById('btnAdminBulkDeactivate')?.addEventListener('click', (e) => {
        executeAdminBulkAction('deactivate', 'غیرفعالسازی حساب‌های کاربری', 'آیا از غیرفعال‌سازی و مسدودسازی حساب مدیران انتخابی اطمینان دارید؟ تمام نشست‌های فعال آنها فوراً خاتمه خواهد یافت.', 'بله، غیرفعالسازی حساب‌ها', 'danger', 'shield-alert', e.currentTarget);
    });

    document.getElementById('btnAdminBulkExpirePwd')?.addEventListener('click', (e) => {
        executeAdminBulkAction('expire_pwd', 'منقضی کردن اعتبار رمز عبور', 'آیا از منقضی کردن اعتبار رمز عبور مدیران انتخابی اطمینان دارید؟ کاربران در ورود بعدی ملزم به تغییر رمز خواهند بود.', 'بله، منقضی کردن رمزها', 'danger', 'shield-alert', e.currentTarget);
    });

    document.getElementById('btnAdminBulkExtendPwd')?.addEventListener('click', (e) => {
        executeAdminBulkAction('extend_pwd', 'تمدید اعتبار رمز عبور', 'آیا از رفع وضعیت انقضا و تمدید ۳۰ روزه اعتبار رمز عبور مدیران انتخابی اطمینان دارید؟', 'بله، تمدید اعتبار', 'warning', 'key', e.currentTarget);
    });

    document.getElementById('btnAdminBulkLiftBan')?.addEventListener('click', (e) => {
        executeAdminBulkAction('lift_ban', 'رفع محدودیت و بازنشانی خطاها', 'آیا از رفع قفل موقت ورود و بازنشانی خطاهای تلاش ناموفق برای کاربران انتخابی اطمینان دارید؟', 'بله، رفع محدودیت', 'secondary', 'shield-alert', e.currentTarget);
    });

    document.getElementById('btnAdminBulkDelete')?.addEventListener('click', (e) => {
        executeAdminBulkAction('delete', 'حذف حساب‌های کاربری', 'آیا از حذف دائم حساب‌های کاربری مدیران انتخابی اطمینان دارید؟ این عملیات غیرقابل بازگشت است.', 'بله، حذف دائم حساب‌ها', 'danger', 'trash', e.currentTarget);
    });

    function renderUsersTable(users) {
        const tbody = document.getElementById('adv-users-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        if (!users || users.length === 0) {
            tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:20px; color:var(--text-muted);">هیچ کاربری یافت نشد.</td></tr>';
            updateAdminUsersBulkToolbar();
            return;
        }

        const fragment = document.createDocumentFragment();

        users.forEach(u => {
            const tr = document.createElement('tr');
            const isSelf = currentAdmin && currentAdmin.username === u.username;
            const isSelected = selectedAdminUserIds.has(u.id);

            let lockoutBadge = '';
            if (u.is_locked) {
                lockoutBadge = `<span class="badge-2 badge-2-warning" data-tooltip="قفل موقت ورود به دلیل تلاش‌های ناموفق (باقی‌مانده: ${escapeHTML(u.lockout_remaining || '۱۵ دقیقه')})"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg><span>قفل موقت (${escapeHTML(u.lockout_remaining || '')})</span></span>`;
            }

            const isSuper = u.is_superuser;
            const actionButtons = `
                <button type="button" class="btn-action btn-submit btn-icon-only" data-action="edit-user" data-id="${u.id}" data-tooltip="ویرایش مشخصات مدیر" aria-label="ویرایش مشخصات مدیر">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20H20.5M18 10L14 6M18 10L21 7L17 3L14 6M18 10L17 11M14 6L7.5 12.5M5 15L4 16V20H8L14 14"/></svg>
                </button>
                <button type="button" class="btn-action btn-secondary btn-icon-only" data-action="reset-pwd" data-id="${u.id}" data-user="${escapeHTML(u.username)}" data-tooltip="تغییر رمز عبور" aria-label="تغییر رمز عبور">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 10V14M10.2676 11L13.7317 13M13.7314 11L10.2673 13"/><path d="M6.73241 10V14M4.99999 11L8.46409 13M8.46386 11L4.99976 13"/><path d="M17.2681 10V14M15.5356 11L18.9997 13M18.9995 11L15.5354 13"/><path d="M22 12C22 15.7712 22 17.6569 20.8284 18.8284C19.6569 20 17.7712 20 14 20H10C6.22876 20 4.34315 20 3.17157 18.8284C2 17.6569 2 15.7712 2 12C2 8.22876 2 6.34315 3.17157 5.17157C4.34315 4 6.22876 4 10 4H14C17.7712 4 19.6569 4 20.8284 5.17157C21.4816 5.82475 21.7706 6.69989 21.8985 8"/></svg>
                </button>
                ${u.is_password_expired ? `
                <button type="button" class="btn-action btn-warning btn-icon-only" data-action="extend-pwd" data-id="${u.id}" data-user="${escapeHTML(u.username)}" data-tooltip="حذف انقضا و تمدید ۳۰ روزه اعتبار رمز عبور" aria-label="حذف انقضای رمز عبور">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 4H10C6.22876 4 4.34315 4 3.17157 5.17157C2 6.34315 2 8.22876 2 12C2 15.7712 2 17.6569 3.17157 18.8284C4.34315 20 6.22876 20 10 20H12M15 4.00093C18.1143 4.01004 19.7653 4.10848 20.8284 5.17157C22 6.34315 22 8.22876 22 12C22 15.7712 22 17.6569 20.8284 18.8284C19.7653 19.8915 18.1143 19.99 15 19.9991"/>
                        <circle cx="8" cy="12" r="1" fill="currentColor"/>
                        <circle cx="12" cy="12" r="1" fill="currentColor"/>
                        <path d="M15 2V22"/>
                    </svg>
                </button>
                ` : (!isSelf ? `
                <button type="button" class="btn-action btn-danger btn-icon-only" data-action="expire-pwd" data-id="${u.id}" data-user="${escapeHTML(u.username)}" data-tooltip="منقضی کردن اعتبار رمز عبور (اجبار به تغییر رمز)" aria-label="منقضی کردن اعتبار رمز">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M15.75 2C15.75 1.58579 15.4142 1.25 15 1.25C14.5858 1.25 14.25 1.58579 14.25 2V22C14.25 22.4142 14.5858 22.75 15 22.75C15.4142 22.75 15.75 22.4142 15.75 22V19.9944C18.3859 19.9668 19.8541 19.8028 20.8284 18.8284C22 17.6569 22 15.7712 22 12C22 8.22876 22 6.34315 20.8284 5.17157C19.8541 4.19724 18.3859 4.03321 15.75 4.00559V2Z" fill="currentColor"/>
                        <path fill-rule="evenodd" clip-rule="evenodd" d="M3.17157 18.8284C4.34315 20 6.22876 20 10 20H13V12V4H10C6.22876 4 4.34315 4 3.17157 5.17157C2 6.34315 2 8.22876 2 12C2 15.7712 2 17.6569 3.17157 18.8284ZM13 12C13 11.4477 12.5523 11 12 11C11.4477 11 11 11.4477 11 12C11 12.5523 11.4477 13 12 13C12.5523 13 13 12.5523 13 12ZM9 12C9 12.5523 8.55228 13 8 13C7.44772 13 7 12.5523 7 12C7 11.4477 7.44772 11 8 11C8.55228 11 9 11.4477 9 12Z" fill="currentColor"/>
                    </svg>
                </button>
                ` : '')}
                <button type="button" class="btn-action ${u.is_locked ? 'btn-warning is-locked-pulse' : 'btn-secondary'} btn-icon-only btn-lift-ban" data-action="lift-ban" data-id="${u.id}" data-user="${escapeHTML(u.username)}" data-tooltip="${u.is_locked ? `رفع قفل موقت ورود (${escapeHTML(u.lockout_remaining || '۱۵ دقیقه')})` : 'رفع محدودیت و بازنشانی خطاهای ورود'}" aria-label="رفع قفل موقت ورود">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="16" r="2"/><path d="M11 22H8C5.17157 22 3.75736 22 2.87868 21.1213C2 20.2426 2 18.8284 2 16C2 13.1716 2 11.7574 2.87868 10.8787C3.75736 10 5.17157 10 8 10H16C18.8284 10 20.2426 10 21.1213 10.8787C22 11.7574 22 13.1716 22 16C22 18.8284 22 20.2426 21.1213 21.1213C20.2426 22 18.8284 22 16 22H15"/><path d="M6 10V8C6 7.65929 6.0284 7.32521 6.08296 7M17.811 6.5C17.1449 3.91216 14.7958 2 12 2C10.223 2 8.62643 2.7725 7.52779 4"/></svg>
                </button>
                ${!isSuper ? `
                <button type="button" class="btn-action btn-danger btn-icon-only" data-action="delete-user" data-id="${u.id}" data-user="${escapeHTML(u.username)}" data-tooltip="حذف حساب کاربری مدیر" aria-label="حذف حساب کاربری مدیر">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10V17M8 10V17M19 9H22M19 14H22M19 19H21M16 6V16.2C16 17.8802 16 18.7202 15.673 19.362C15.3854 19.9265 14.9265 20.3854 14.362 20.673C13.7202 21 12.8802 21 11.2 21H8.8C7.11984 21 6.27976 21 5.63803 20.673C5.07354 20.3854 4.6146 19.9265 4.32698 19.362C4 18.7202 4 17.8802 4 16.2V6M2 6H18M14 6L13.7294 5.18807C13.4671 4.40125 13.3359 4.00784 13.0927 3.71698C12.8779 3.46013 12.6021 3.26132 12.2905 3.13878C11.9376 3 11.523 3 10.6936 3H9.30643C8.47705 3 8.06236 3 7.70951 3.13878C7.39792 3.26132 7.12208 3.46013 6.90729 3.71698C6.66405 4.00784 6.53292 4.40125 6.27064 5.18807L6 6"></path></svg>
                </button>
                ` : ''}
            `;

            let pwdBadges = '';
            if (u.must_change_password) {
                pwdBadges += `<span class="badge-2 badge-2-warning" data-tooltip="الزام به تغییر رمز در ورود بعدی"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="5.5"></circle><path d="m21 2-9.6 9.6"></path><path d="m15.5 7.5 2.5 2.5"></path><path d="m18 5 2 2"></path></svg><span>الزام تغییر رمز</span></span>`;
            }
            if (u.is_password_expired) {
                pwdBadges += `<span class="badge-2 badge-2-destructive" data-tooltip="اعتبار ۳۰ روزه منقضی شده است"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg><span>منقضی شده</span></span>`;
            }

            let roleBadge = '';
            const userRole = u.role || (u.is_superuser ? 'superuser' : 'edare_kol');
            if (userRole === 'superuser') {
                roleBadge = '<span class="badge-2 badge-2-superuser"><span class="badge-2-dot" aria-hidden="true"></span><span>مدیر ارشد سامانه</span></span>';
            } else if (userRole === 'raees_herasat') {
                roleBadge = '<span class="badge-2 badge-2-chief"><span class="badge-2-dot" aria-hidden="true"></span><span>رئیس حراست</span></span>';
            } else if (userRole === 'navahi_manategh') {
                roleBadge = '<span class="badge-2 badge-2-primary"><span class="badge-2-dot" aria-hidden="true"></span><span>نواحی و مناطق</span></span>';
            } else {
                roleBadge = '<span class="badge-2 badge-2-info"><span class="badge-2-dot" aria-hidden="true"></span><span>اداره کل</span></span>';
            }

            tr.innerHTML = `
                <td class="bulk-td" style="width: 40px; text-align: center;">
                    <input type="checkbox" class="user-bulk-checkbox" data-id="${u.id}" ${isSelected ? 'checked' : ''} ${isSelf ? 'disabled data-tooltip="امکان انتخاب حساب کاربری خودتان وجود ندارد"' : ''}>
                </td>
                <td><strong>#${toPersianNum(u.id)}</strong></td>
                <td><div style="display:inline-flex; align-items:center; gap:8px;"><svg viewBox="0 0 32 32" width="20" height="20" fill="none" style="flex-shrink:0; color:#38bdf8;" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="rgba(56, 189, 248, 0.14)" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></circle><circle cx="16" cy="14.695" r="4.565" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8"></circle><path d="M16 31a14.928 14.928 0 0 0 9.4-3.323 9.773 9.773 0 0 0-18.808 0A14.928 14.928 0 0 0 16 31Z" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8"></path></svg><strong style="color:var(--text-main); font-weight:600;">${escapeHTML(u.full_name || '-')}</strong></div></td>
                <td><span class="ltr" style="font-family:Tahoma,sans-serif; color:var(--text-muted);">${escapeHTML(u.username)}</span> ${isSelf ? '<span class="badge-2 badge-2-sm badge-2-primary" style="margin-right:6px;"><span class="badge-2-dot" aria-hidden="true"></span><span>حساب شما</span></span>' : ''}</td>
                <td>${escapeHTML(u.role_title)}</td>
                <td>${roleBadge}</td>
                <td>
                    <div style="display:flex; flex-direction:column; gap:5px; align-items:flex-start;">
                        ${lockoutBadge}
                        ${u.is_active ? '<span class="badge-2 badge-2-success"><span class="badge-2-dot" aria-hidden="true"></span><span>فعال</span></span>' : '<span class="badge-2 badge-2-destructive"><span class="badge-2-dot" aria-hidden="true"></span><span>غیرفعال</span></span>'}
                        ${u.totp_enabled ? '<span class="badge-2 badge-2-success" data-tooltip="احراز هویت دومرحله‌ای فعال است"><svg viewBox="0 0 31.694 31.694" fill="currentColor"><path d="M23.112,9.35c-4.473,2.742-7.697,6.205-9.006,7.744l-3.361-2.633c-0.089-0.064-1.934,1.574-1.885,1.625l6.121,6.223 c0.045,0.051,0.107,0.074,0.174,0.074c0.012,0,0.031,0,0.047-0.004c0.08-0.018,0.148-0.072,0.178-0.152 c0.986-2.521,4.242-7.799,8.4-11.627c0.074-0.07,0.1-0.18,0.059-0.275C23.838,10.324,23.174,9.312,23.112,9.35z"/><path d="M27.126,3.842c-9.268,0-10.836-3.518-10.85-3.551C16.208,0.119,16.04,0.004,15.85,0c0,0-0.004,0-0.008,0 c-0.184,0-0.354,0.115-0.428,0.283C15.403,0.32,13.801,3.842,4.568,3.842c-0.258,0-0.462,0.209-0.462,0.461v15.764 c0,6.453,11.084,11.383,11.553,11.59c0.062,0.027,0.121,0.037,0.188,0.037c0.061,0,0.127-0.01,0.186-0.037 c0.473-0.207,11.555-5.137,11.555-11.59V4.303C27.586,4.051,27.381,3.842,27.126,3.842z M25.038,19.15 c0,5.049-8.678,8.912-9.047,9.072c-0.045,0.023-0.098,0.031-0.145,0.031c-0.051,0-0.098-0.008-0.146-0.031 c-0.365-0.16-9.046-4.023-9.046-9.072V6.811c0-0.199,0.161-0.363,0.362-0.363c7.229,0,8.482-2.756,8.494-2.783 c0.057-0.133,0.189-0.223,0.334-0.223c0.002,0,0.006,0,0.006,0c0.148,0.002,0.279,0.092,0.332,0.229 c0.012,0.025,1.24,2.777,8.494,2.777c0.201,0,0.361,0.164,0.361,0.363L25.038,19.15L25.038,19.15z"/></svg><span>۲FA فعال</span></span>' : ''}
                        ${pwdBadges}
                    </div>
                </td>
                <td class="ltr" style="text-align:right;">${formatJalaliDateTime(u.created_at, false)}</td>
                <td>
                    <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                        ${actionButtons}
                    </div>
                </td>
            `;

            fragment.appendChild(tr);
        });

        tbody.appendChild(fragment);
        updateAdminUsersBulkToolbar();

        if (!tbody._delegated) {
            tbody._delegated = true;
            tbody.addEventListener('change', (e) => {
                if (e.target.classList.contains('user-bulk-checkbox')) {
                    const id = parseInt(e.target.getAttribute('data-id'), 10);
                    if (e.target.checked) {
                        selectedAdminUserIds.add(id);
                    } else {
                        selectedAdminUserIds.delete(id);
                    }
                    updateAdminUsersBulkToolbar();
                }
            });
            tbody.addEventListener('click', (e) => {
                const b = e.target.closest('button[data-action]');
                if (!b) return;
                const action = b.dataset.action;
                if (action === 'edit-user') {
                    const targetId = parseInt(b.getAttribute('data-id'), 10);
                    const targetUser = allAdminUsers.find(u => u.id === targetId);
                    if (targetUser) openEditUserModal(targetUser);
                } else if (action === 'reset-pwd') {
                    openResetPwdModal(b.getAttribute('data-id'), b.getAttribute('data-user'));
                } else if (action === 'extend-pwd') {
                    extendUserPassword(b.getAttribute('data-id'), b.getAttribute('data-user'), b);
                } else if (action === 'expire-pwd') {
                    expireUserPassword(b.getAttribute('data-id'), b.getAttribute('data-user'), b);
                } else if (action === 'lift-ban') {
                    liftUserLockout(b.getAttribute('data-id'), b.getAttribute('data-user'), b);
                } else if (action === 'delete-user') {
                    deleteUser(b.getAttribute('data-id'), b.getAttribute('data-user'), b);
                }
            });
        }
    }

    async function extendUserPassword(userId, username, buttonEl = null) {
        const confirmed = await showConfirmDialog({
            title: 'حذف انقضا و تمدید مهلت رمز عبور',
            description: `آیا از رفع وضعیت انقضا و تمدید ۳۰ روزه اعتبار رمز عبور حساب کاربری «${escapeHTML(username)}» اطمینان دارید؟ کاربر تا ۳۰ روز آینده ملزم به تغییر رمز نخواهد بود.`,
            confirmText: 'بله، تمدید اعتبار',
            cancelText: 'انصراف'
        });
        if (!confirmed) return;

        window.AdminActionButton?.setLoading(buttonEl, true);
        try {
            const res = await adminFetch('/api/admin/users/extend-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: parseInt(userId, 10), username: username })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                showToast(data.message || 'خطا در تمدید مهلت رمز عبور کاربر.', 3000, 'error');
                return;
            }
            showToast(data.message || 'مهلت اعتبار رمز عبور با موفقیت تمدید شد.', 3000, 'success');
            fetchAdminUsers();
        } catch (e) {
            showToast('خطا در برقراری ارتباط با سرور جهت تمدید مهلت رمز عبور.', 3000, 'error');
        } finally {
            window.AdminActionButton?.setLoading(buttonEl, false);
        }
    }

    async function expireUserPassword(userId, username, buttonEl = null) {
        const confirmed = await showConfirmDialog({
            title: 'منقضی کردن اعتبار رمز عبور',
            description: `آیا از منقضی کردن اعتبار رمز عبور حساب «${escapeHTML(username)}» اطمینان دارید؟ کاربر در ورود بعدی ملزم به تعیین رمز جدید خواهد شد.`,
            confirmText: 'بله، منقضی کن',
            cancelText: 'انصراف',
            variant: 'danger',
            iconType: 'shield-alert'
        });
        if (!confirmed) return;

        window.AdminActionButton?.setLoading(buttonEl, true);
        try {
            const res = await adminFetch('/api/admin/users/expire-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: parseInt(userId, 10), username: username })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                showToast(data.message || 'خطا در منقضی کردن رمز عبور کاربر.', 3000, 'error');
                return;
            }
            showToast(data.message || 'رمز عبور با موفقیت منقضی شد.', 3000, 'success');
            fetchAdminUsers();
        } catch (e) {
            showToast('خطا در برقراری ارتباط با سرور جهت منقضی کردن رمز عبور.', 3000, 'error');
        } finally {
            window.AdminActionButton?.setLoading(buttonEl, false);
        }
    }

    async function liftUserLockout(userId, username, buttonEl = null) {
        const confirmed = await showConfirmDialog({
            title: 'رفع قفل موقت ورود',
            description: `آیا از رفع مسدودی موقت و بازنشانی خطاهای ورود حساب کاربری «${username}» اطمینان دارید؟ پس از این اقدام، کاربر می‌تواند مجدداً وارد سامانه شود.`,
            confirmText: 'بله، رفع قفل',
            cancelText: 'انصراف'
        });
        if (!confirmed) return;

        window.AdminActionButton?.setLoading(buttonEl, true);
        try {
            const res = await adminFetch('/api/admin/users/lift-lockout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: parseInt(userId, 10), username: username })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'خطا در رفع قفل کاربر');
            showToast(data.message || 'قفل ورود با موفقیت برداشته شد.', 3000, 'success');
            fetchAdminUsers();
        } catch (e) {
            showToast(e.message, 3000, 'error');
        } finally {
            window.AdminActionButton?.setLoading(buttonEl, false);
        }
    }

    async function deleteUser(userId, username, buttonEl = null) {
        const confirmed = await showConfirmDialog({
            title: 'حذف حساب کاربری مدیر',
            description: `آیا از حذف دائم حساب کاربری «${username}» اطمینان دارید؟ این عملیات غیرقابل بازگشت است و دسترسی کاربر فوراً قطع خواهد شد.`,
            confirmText: 'بله، حذف حساب کاربری',
            cancelText: 'انصراف',
            variant: 'danger',
            iconType: 'user-x'
        });
        if (!confirmed) {
            return;
        }

        const idNum = parseInt(userId, 10);
        await window.AdminActionButton?.playDelete(buttonEl);

        const rowEl = buttonEl?.closest('tr');
        if (rowEl) {
            rowEl.classList.add('row-deleting');
            await new Promise(resolve => setTimeout(resolve, 220));
        }

        const savedIndex = allAdminUsers.findIndex(u => u.id === idNum);
        const savedUser = savedIndex >= 0 ? allAdminUsers[savedIndex] : null;
        if (savedIndex >= 0) allAdminUsers.splice(savedIndex, 1);
        pendingUserDeletions.add(idNum);
        selectedAdminUserIds.delete(idNum);
        updateAdminUsersBulkToolbar();
        applyAdminUsersFilter();

        let undone = false;
        let committing = false;
        let deleteTimer = null;

        const restoreUser = () => {
            if (undone || committing) return;
            undone = true;
            clearTimeout(deleteTimer);
            pendingUserDeletions.delete(idNum);
            if (savedUser) {
                if (savedIndex >= 0 && savedIndex <= allAdminUsers.length) {
                    allAdminUsers.splice(savedIndex, 0, savedUser);
                } else {
                    allAdminUsers.unshift(savedUser);
                }
            }
            applyAdminUsersFilter();
            showToast('حذف کاربر لغو شد.', 2500, 'info');
        };

        showToast({
            title: 'کاربر حذف شد',
            description: `کاربر «${username}» حذف شد.`,
            type: 'info',
            duration: 6000,
            action: { label: 'بازگشت', onClick: restoreUser }
        });

        deleteTimer = setTimeout(async () => {
            if (undone) return;
            committing = true;
            try {
                const res = await adminFetch('/api/admin/users/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ user_id: idNum })
                });
                if (!res.ok) {
                    const err = await res.text();
                    throw new Error(err || 'خطا در حذف کاربر');
                }
                pendingUserDeletions.delete(idNum);
                showToast(`کاربر "${username}" با موفقیت حذف گردید`, 'success');
            } catch (e) {
                pendingUserDeletions.delete(idNum);
                undone = true;
                if (savedUser) {
                    if (savedIndex >= 0 && savedIndex <= allAdminUsers.length) {
                        allAdminUsers.splice(savedIndex, 0, savedUser);
                    } else {
                        allAdminUsers.unshift(savedUser);
                    }
                }
                applyAdminUsersFilter();
                showToast('خطای ارتباط با سرور در حذف کاربر.', 3500, 'error');
            }
        }, 6000);
    }

    const modalCreateUser = document.getElementById('modal-create-user');
    const modalEditUser = document.getElementById('modal-edit-user');
    const modalResetPassword = document.getElementById('modal-reset-password');
    const btnOpenCreateUser = document.getElementById('btn-open-create-user-modal');
    const btnCloseCreateUser = document.getElementById('btn-close-create-user-modal');
    const btnCancelCreateUser = document.getElementById('btn-cancel-create-user');
    const formCreateUser = document.getElementById('form-create-user');

    const btnCloseEditUser = document.getElementById('btn-close-edit-user-modal');
    const btnCancelEditUser = document.getElementById('btn-cancel-edit-user');
    const formEditUser = document.getElementById('form-edit-user');
    let editActiveRadioCtrl = null;
    const editActiveRadioEl = document.getElementById('edit_active_radio_group');
    if (editActiveRadioEl) {
        editActiveRadioCtrl = initRadioGroupBase(editActiveRadioEl);
    }

    const btnCloseResetPwd = document.getElementById('btn-close-reset-pwd-modal');
    const btnCancelResetPwd = document.getElementById('btn-cancel-reset-pwd');
    const formResetPwd = document.getElementById('form-reset-password');

    const toggleNewPasswordBtn = document.getElementById('toggleNewPasswordBtn');
    const newPasswordInput = document.getElementById('new_password');
    const eyeShowNew = document.getElementById('eye-icon-show-new');
    const eyeHideNew = document.getElementById('eye-icon-hide-new');

    if (toggleNewPasswordBtn && newPasswordInput) {
        toggleNewPasswordBtn.addEventListener('click', () => {
            const isPassword = newPasswordInput.type === 'password';
            newPasswordInput.type = isPassword ? 'text' : 'password';
            if (eyeShowNew && eyeHideNew) {
                eyeShowNew.classList.toggle('d-none', isPassword);
                eyeHideNew.classList.toggle('d-none', !isPassword);
            }
        });
    }

    const toggleNewPasswordConfirmBtn = document.getElementById('toggleNewPasswordConfirmBtn');
    const newPasswordConfirmInput = document.getElementById('new_password_confirm');
    const eyeShowNewConfirm = document.getElementById('eye-icon-show-new-confirm');
    const eyeHideNewConfirm = document.getElementById('eye-icon-hide-new-confirm');

    if (toggleNewPasswordConfirmBtn && newPasswordConfirmInput) {
        toggleNewPasswordConfirmBtn.addEventListener('click', () => {
            const isPassword = newPasswordConfirmInput.type === 'password';
            newPasswordConfirmInput.type = isPassword ? 'text' : 'password';
            if (eyeShowNewConfirm && eyeHideNewConfirm) {
                eyeShowNewConfirm.classList.toggle('d-none', isPassword);
                eyeHideNewConfirm.classList.toggle('d-none', !isPassword);
            }
        });
    }

    function resetNewUserPasswordToggles() {
        if (newPasswordInput) newPasswordInput.type = 'password';
        if (eyeShowNew) eyeShowNew.classList.remove('d-none');
        if (eyeHideNew) eyeHideNew.classList.add('d-none');

        if (newPasswordConfirmInput) newPasswordConfirmInput.type = 'password';
        if (eyeShowNewConfirm) eyeShowNewConfirm.classList.remove('d-none');
        if (eyeHideNewConfirm) eyeHideNewConfirm.classList.add('d-none');
    }

    btnOpenCreateUser?.addEventListener('click', () => {
        formCreateUser?.reset();
        resetNewUserPasswordToggles();
        resetPasswordStrengthWidgets(modalCreateUser);
        syncAllAdminCustomSelects();
        const status = document.getElementById('create-user-status');
        if (status) status.style.display = 'none';
        if (modalCreateUser) modalCreateUser.style.display = 'flex';
    });

    const closeCreateUserModal = () => {
        if (modalCreateUser) modalCreateUser.style.display = 'none';
        resetNewUserPasswordToggles();
        resetPasswordStrengthWidgets(modalCreateUser);
    };
    btnCloseCreateUser?.addEventListener('click', closeCreateUserModal);
    btnCancelCreateUser?.addEventListener('click', closeCreateUserModal);

    function openEditUserModal(user) {
        if (!user) return;
        formEditUser?.reset();
        const idInput = document.getElementById('edit_user_id');
        const userInput = document.getElementById('edit_username');
        const nameInput = document.getElementById('edit_full_name');
        const roleInput = document.getElementById('edit_role_title');
        const roleSelect = document.getElementById('edit_role');
        const activeContainer = document.getElementById('edit_active_container');
        const statusEl = document.getElementById('edit-user-status');

        if (idInput) idInput.value = user.id;
        if (userInput) userInput.value = user.username;
        if (nameInput) nameInput.value = user.full_name || '';
        if (roleInput) roleInput.value = user.role_title || '';
        if (roleSelect) {
            roleSelect.value = user.role || (user.is_superuser ? 'superuser' : 'edare_kol');
        }

        const isSelf = currentAdmin && currentAdmin.username === user.username;
        if (isSelf) {
            if (activeContainer) activeContainer.style.display = 'none';
            if (editActiveRadioCtrl) editActiveRadioCtrl.setValue('true');
        } else {
            if (activeContainer) activeContainer.style.display = 'block';
            if (editActiveRadioCtrl) editActiveRadioCtrl.setValue(user.is_active ? 'true' : 'false');
        }
        syncAllAdminCustomSelects();
        if (typeof syncAllFloatingLabels === 'function') syncAllFloatingLabels();

        if (statusEl) statusEl.style.display = 'none';

        const lockoutBanner = document.getElementById('edit-lockout-banner');
        const lockoutText = document.getElementById('edit-lockout-text');
        const btnModalLift = document.getElementById('btn-modal-lift-lockout');
        if (lockoutBanner) {
            if (user.is_locked) {
                lockoutBanner.style.display = 'flex';
                if (lockoutText) lockoutText.textContent = `حساب کاربری به دلیل تلاش‌های ناموفق ورود مسدود است (${user.lockout_remaining || '۱۵ دقیقه'}).`;
                if (btnModalLift) {
                    btnModalLift.onclick = async () => {
                        await liftUserLockout(user.id, user.username);
                        user.is_locked = false;
                        lockoutBanner.style.display = 'none';
                    };
                }
            } else {
                lockoutBanner.style.display = 'none';
            }
        }

        const iconContainer = document.getElementById('edit_2fa_icon_container');
        const iconActive = document.getElementById('edit_2fa_icon_active');
        const iconInactive = document.getElementById('edit_2fa_icon_inactive');
        const badge2FA = document.getElementById('edit_2fa_badge');
        const text2FA = document.getElementById('edit_2fa_status_text');
        const disableBtn2FA = document.getElementById('btn-edit-disable-2fa');

        const update2FAState = (has2FA) => {
            if (has2FA) {
                if (iconContainer) {
                    iconContainer.style.background = 'rgba(16, 185, 129, 0.15)';
                    iconContainer.style.color = '#34d399';
                }
                if (iconActive) iconActive.style.display = 'block';
                if (iconInactive) iconInactive.style.display = 'none';
                if (badge2FA) badge2FA.className = 'badge-2fa-has';
                if (text2FA) text2FA.textContent = 'این کاربر احراز هویت دو مرحله ای دارد';
                if (disableBtn2FA) {
                    disableBtn2FA.style.display = 'inline-flex';
                    disableBtn2FA.disabled = false;
                }
            } else {
                if (iconContainer) {
                    iconContainer.style.background = 'rgba(244, 63, 94, 0.15)';
                    iconContainer.style.color = '#f43f5e';
                }
                if (iconActive) iconActive.style.display = 'none';
                if (iconInactive) iconInactive.style.display = 'block';
                if (badge2FA) badge2FA.className = 'badge-2fa-none';
                if (text2FA) text2FA.textContent = 'این کاربر احراز هویت دو مرحله ای ندارد';
                if (disableBtn2FA) disableBtn2FA.style.display = 'none';
            }
        };

        update2FAState(!!user.totp_enabled);

        if (disableBtn2FA) {
            disableBtn2FA.onclick = async () => {
                const confirmed = await showConfirmDialog({
                    title: 'غیرفعال‌سازی احراز هویت دومرحله‌ای',
                    description: `آیا از غیرفعال‌سازی احراز هویت دومرحله‌ای حساب «${user.username}» اطمینان دارید؟`,
                    confirmText: 'بله، غیرفعال کن',
                    cancelText: 'انصراف',
                    variant: 'danger',
                    iconType: 'shield-alert'
                });
                if (!confirmed) return;

                disableBtn2FA.disabled = true;
                try {
                    const res = await adminFetch('/api/admin/users/disable-2fa', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ user_id: user.id, username: user.username })
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.message || 'خطا در غیرفعال‌سازی احراز هویت دومرحله‌ای');

                    user.totp_enabled = false;
                    const match = allAdminUsers.find(u => u.id === user.id);
                    if (match) match.totp_enabled = false;

                    update2FAState(false);
                    showToast(data.message || 'احراز هویت دومرحله‌ای با موفقیت غیرفعال شد.', 3500, 'success');
                    applyAdminUsersFilter();

                    if (currentAdmin && currentAdmin.id === user.id) {
                        currentAdmin2FAEnabled = false;
                        const statusBadge = document.getElementById('current-admin-2fa-status');
                        if (statusBadge) statusBadge.textContent = 'غیرفعال';
                    }
                } catch (err) {
                    showToast(err.message || 'خطا در غیرفعال‌سازی ۲FA', 3500, 'error');
                    disableBtn2FA.disabled = false;
                }
            };
        }

        if (modalEditUser) {

            const card = modalEditUser.querySelector('.modal-card') || modalEditUser;
            promoteTemporarily(card, 'transform, opacity', 250);
            modalEditUser.style.display = 'flex';
            setTimeout(() => {
                if (editActiveRadioCtrl) editActiveRadioCtrl.refresh();
            }, 50);
        }
    }

    const closeEditUserModal = () => { if (modalEditUser) modalEditUser.style.display = 'none'; };
    btnCloseEditUser?.addEventListener('click', closeEditUserModal);
    btnCancelEditUser?.addEventListener('click', closeEditUserModal);

    formEditUser?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitBtn = document.getElementById('btn-submit-edit-user');
        const btnText = submitBtn?.querySelector('.btn-text');
        const btnSpinner = submitBtn?.querySelector('.btn-spinner');
        const statusEl = document.getElementById('edit-user-status');

        const userId = parseInt(document.getElementById('edit_user_id')?.value, 10);
        const fullName = document.getElementById('edit_full_name')?.value.trim();
        const roleTitle = document.getElementById('edit_role_title')?.value.trim();
        const role = document.getElementById('edit_role')?.value || 'edare_kol';
        const activeHidden = document.getElementById('edit_user_active_val');
        const isActive = editActiveRadioCtrl ? editActiveRadioCtrl.getValue() === 'true' : (activeHidden ? activeHidden.value === 'true' : true);

        if (submitBtn) submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال ذخیره...';
        if (btnSpinner) btnSpinner.classList.remove('d-none');
        if (statusEl) statusEl.style.display = 'none';

        try {
            const res = await adminFetch('/api/admin/users/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_id: userId,
                    full_name: fullName,
                    role_title: roleTitle,
                    role: role,
                    is_active: isActive
                })
            });

            if (res.ok) {
                cachedForwardingRecipients = null;
                showToast(`اطلاعات کاربر "${fullName}" با موفقیت بروزرسانی شد`);
                closeEditUserModal();
                fetchAdminUsers();
                if (currentAdmin && currentAdmin.id === userId) {
                    await checkAdminProfile();
                }
            } else {
                const err = await res.text();
                if (statusEl) {
                    statusEl.textContent = err || 'خطا در ویرایش کاربر.';
                    statusEl.style.display = 'block';
                }
            }
        } catch (err) {
            if (statusEl) {
                statusEl.textContent = 'خطای ارتباط با سرور.';
                statusEl.style.display = 'block';
            }
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            if (btnText) btnText.textContent = 'ذخیره تغییرات';
            if (btnSpinner) btnSpinner.classList.add('d-none');
        }
    });

    formCreateUser?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitBtn = document.getElementById('btn-submit-create-user');
        const btnText = submitBtn?.querySelector('.btn-text');
        const btnSpinner = submitBtn?.querySelector('.btn-spinner');
        const statusEl = document.getElementById('create-user-status');

        const passwordVal = document.getElementById('new_password')?.value.trim();
        const passwordConfirmVal = document.getElementById('new_password_confirm')?.value.trim();

        if (passwordVal !== passwordConfirmVal) {
            if (statusEl) {
                statusEl.textContent = 'کلمه عبور با تکرار آن مطابقت ندارد.';
                statusEl.style.display = 'block';
            }
            return;
        }

        const pwdError = validatePasswordComplexity(passwordVal);
        if (pwdError) {
            if (statusEl) {
                statusEl.textContent = pwdError;
                statusEl.style.display = 'block';
            }
            return;
        }

        if (submitBtn) submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال ثبت...';
        if (btnSpinner) btnSpinner.classList.remove('d-none');
        if (statusEl) statusEl.style.display = 'none';

        const payload = {
            full_name: document.getElementById('new_full_name')?.value.trim(),
            username: document.getElementById('new_username')?.value.trim(),
            password: passwordVal,
            role_title: document.getElementById('new_role_title')?.value.trim(),
            role: document.getElementById('new_role')?.value || 'edare_kol',
            must_change_password: document.getElementById('create_must_change_pwd')?.checked || false
        };

        try {
            const res = await adminFetch('/api/admin/users/create', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                showToast(`کاربر "${payload.full_name || payload.username}" با موفقیت ثبت شد`);
                closeCreateUserModal();
                fetchAdminUsers();
            } else {
                const err = await res.text();
                if (statusEl) {
                    statusEl.textContent = err || 'خطا در ثبت کاربر.';
                    statusEl.style.display = 'block';
                }
            }
        } catch (err) {
            if (statusEl) {
                statusEl.textContent = 'خطای ارتباط با سرور.';
                statusEl.style.display = 'block';
            }
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            if (btnText) btnText.textContent = 'ثبت کاربر';
            if (btnSpinner) btnSpinner.classList.add('d-none');
        }
    });

    function openResetPwdModal(userId, username) {
        formResetPwd?.reset();
        const idInput = document.getElementById('reset_pwd_user_id');
        const labelEl = document.getElementById('reset_pwd_username_label');
        const statusEl = document.getElementById('reset-pwd-status');

        if (idInput) idInput.value = userId;
        if (labelEl) labelEl.textContent = username;
        if (statusEl) statusEl.style.display = 'none';
        if (modalResetPassword) {

            const card = modalResetPassword.querySelector('.modal-card') || modalResetPassword;
            promoteTemporarily(card, 'transform, opacity', 250);
            modalResetPassword.style.display = 'flex';
        }
    }

    const closeResetPwdModal = () => {
        if (modalResetPassword) {
            modalResetPassword.style.display = 'none';
            resetPasswordWrappers(modalResetPassword);
        }
    };
    btnCloseResetPwd?.addEventListener('click', closeResetPwdModal);
    btnCancelResetPwd?.addEventListener('click', closeResetPwdModal);

    formResetPwd?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitBtn = document.getElementById('btn-submit-reset-pwd');
        const btnText = submitBtn?.querySelector('.btn-text');
        const btnSpinner = submitBtn?.querySelector('.btn-spinner');
        const statusEl = document.getElementById('reset-pwd-status');

        const userId = parseInt(document.getElementById('reset_pwd_user_id')?.value, 10);
        const newPassword = document.getElementById('reset_new_password')?.value.trim();
        const mustChangePwd = document.getElementById('reset_must_change_pwd')?.checked || false;

        const pwdError = validatePasswordComplexity(newPassword);
        if (pwdError) {
            if (statusEl) {
                statusEl.textContent = pwdError;
                statusEl.style.display = 'block';
            }
            return;
        }

        if (submitBtn) submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال تغییر...';
        if (btnSpinner) btnSpinner.classList.remove('d-none');
        if (statusEl) statusEl.style.display = 'none';

        try {
            const res = await adminFetch('/api/admin/users/reset-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_id: userId,
                    new_password: newPassword,
                    must_change_password: mustChangePwd
                })
            });

            if (res.ok) {
                showToast('رمز عبور با موفقیت بروزرسانی شد');
                closeResetPwdModal();
                fetchAdminUsers();
            } else {
                const err = await res.text();
                if (statusEl) {
                    statusEl.textContent = err || 'خطا در تغییر پسورد.';
                    statusEl.style.display = 'block';
                }
            }
        } catch (err) {
            if (statusEl) {
                statusEl.textContent = 'خطای ارتباط با سرور.';
                statusEl.style.display = 'block';
            }
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            if (btnText) btnText.textContent = 'ثبت رمز جدید';
            if (btnSpinner) btnSpinner.classList.add('d-none');
        }
    });

    const modalChangeMyPwd = document.getElementById('modal-change-my-password');
    const btnOpenChangeMyPwd = document.getElementById('btnOpenChangeMyPwd');
    const btnCloseChangeMyPwd = document.getElementById('btn-close-change-my-pwd-modal');
    const btnCancelChangeMyPwd = document.getElementById('btn-cancel-change-my-pwd');
    const formChangeMyPwd = document.getElementById('form-change-my-password');

    btnOpenChangeMyPwd?.addEventListener('click', () => {
        formChangeMyPwd?.reset();
        const status = document.getElementById('change-my-pwd-status');
        if (status) status.style.display = 'none';
        if (modalChangeMyPwd) {

            const card = modalChangeMyPwd.querySelector('.modal-card') || modalChangeMyPwd;
            promoteTemporarily(card, 'transform, opacity', 250);
            modalChangeMyPwd.style.display = 'flex';
        }
    });

    const closeChangeMyPwdModal = () => {
        if (modalChangeMyPwd) {
            modalChangeMyPwd.style.display = 'none';
            resetPasswordWrappers(modalChangeMyPwd);
        }
    };
    btnCloseChangeMyPwd?.addEventListener('click', closeChangeMyPwdModal);
    btnCancelChangeMyPwd?.addEventListener('click', closeChangeMyPwdModal);

    formChangeMyPwd?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const curPwd = document.getElementById('my_current_password')?.value.trim();
        const newPwd = document.getElementById('my_new_password')?.value.trim();
        const confPwd = document.getElementById('my_confirm_password')?.value.trim();
        const statusEl = document.getElementById('change-my-pwd-status');
        const submitBtn = document.getElementById('btn-submit-change-my-pwd');
        const btnText = submitBtn?.querySelector('.btn-text');
        const btnSpinner = submitBtn?.querySelector('.btn-spinner');

        if (newPwd !== confPwd) {
            if (statusEl) {
                statusEl.textContent = 'کلمه عبور جدید با تکرار آن مطابقت ندارد.';
                statusEl.style.display = 'block';
            }
            return;
        }

        const pwdError = validatePasswordComplexity(newPwd);
        if (pwdError) {
            if (statusEl) {
                statusEl.textContent = pwdError;
                statusEl.style.display = 'block';
            }
            return;
        }

        if (submitBtn) submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال ذخیره...';
        if (btnSpinner) btnSpinner.classList.remove('d-none');
        if (statusEl) statusEl.style.display = 'none';

        try {
            const res = await adminFetch('/api/admin/change-my-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ current_password: curPwd, new_password: newPwd })
            });

            if (res.ok) {
                showToast('کلمه عبور شما با موفقیت تغییر یافت');
                closeChangeMyPwdModal();
                if (currentAdmin) {
                    currentAdmin.must_change_password = false;
                    currentAdmin.is_password_expired = false;
                }
            } else {
                const err = await res.text();
                if (statusEl) {
                    statusEl.textContent = err || 'خطا در تغییر رمز عبور.';
                    statusEl.style.display = 'block';
                }
            }
        } catch (err) {
            if (statusEl) {
                statusEl.textContent = 'خطای ارتباط با سرور.';
                statusEl.style.display = 'block';
            }
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            if (btnText) btnText.textContent = 'تغییر کلمه عبور';
            if (btnSpinner) btnSpinner.classList.add('d-none');
        }
    });

    const modalForceChangePwd = document.getElementById('modal-force-change-password');
    const formForceChangePwd = document.getElementById('form-force-change-password');
    const btnForcePwdLogout = document.getElementById('btn-force-pwd-logout');

    btnForcePwdLogout?.addEventListener('click', async () => {
        try {
            await adminFetch('/api/admin/logout', { method: 'POST' });
        } catch (e) { }
        document.cookie = 'herasat_admin_session=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
        location.reload();
    });

    formForceChangePwd?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const curPwd = document.getElementById('force_current_password')?.value.trim();
        const newPwd = document.getElementById('force_new_password')?.value.trim();
        const confPwd = document.getElementById('force_confirm_password')?.value.trim();
        const statusEl = document.getElementById('force-change-pwd-status');
        const submitBtn = document.getElementById('btn-submit-force-change-pwd');
        const btnText = submitBtn?.querySelector('.btn-text');
        const btnSpinner = submitBtn?.querySelector('.btn-spinner');

        if (newPwd !== confPwd) {
            if (statusEl) {
                statusEl.textContent = 'کلمه عبور جدید با تکرار آن مطابقت ندارد.';
                statusEl.style.display = 'block';
            }
            return;
        }

        const pwdError = validatePasswordComplexity(newPwd);
        if (pwdError) {
            if (statusEl) {
                statusEl.textContent = pwdError;
                statusEl.style.display = 'block';
            }
            return;
        }

        if (submitBtn) submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال ثبت...';
        if (btnSpinner) btnSpinner.classList.remove('d-none');
        if (statusEl) statusEl.style.display = 'none';

        try {
            const res = await adminFetch('/api/admin/change-my-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ current_password: curPwd, new_password: newPwd })
            });

            if (res.ok) {
                showToast('کلمه عبور با موفقیت تغییر یافت و ثبت گردید');
                if (modalForceChangePwd) {
                    modalForceChangePwd.style.display = 'none';
                    resetPasswordWrappers(modalForceChangePwd);
                }
                if (currentAdmin) {
                    currentAdmin.must_change_password = false;
                    currentAdmin.is_password_expired = false;
                    check2FAEnforcementNotice();
                }
            } else {
                const err = await res.text();
                if (statusEl) {
                    statusEl.textContent = err || 'خطا در تغییر رمز عبور.';
                    statusEl.style.display = 'block';
                }
            }
        } catch (err) {
            if (statusEl) {
                statusEl.textContent = 'خطای ارتباط با سرور.';
                statusEl.style.display = 'block';
            }
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            if (btnText) btnText.textContent = 'ثبت کلمه عبور جدید و ورود';
            if (btnSpinner) btnSpinner.classList.add('d-none');
        }
    });


    function resetPasswordWrappers(container) {
        if (!container) return;
        container.querySelectorAll('.password-wrapper').forEach(wrapper => {
            const input = wrapper.querySelector('input');
            if (input) input.type = 'password';
            const eyeShow = wrapper.querySelector('.eye-icon-show');
            const eyeHide = wrapper.querySelector('.eye-icon-hide');
            if (eyeShow) eyeShow.classList.remove('d-none');
            if (eyeHide) eyeHide.classList.add('d-none');
        });
        resetPasswordStrengthWidgets(container);
    }

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.password-wrapper .btn-toggle-pw');
        if (!btn) return;
        if (btn.id === 'toggleNewPasswordBtn' || btn.id === 'toggleNewPasswordConfirmBtn' || btn.id === 'togglePasswordBtn') return;
        e.preventDefault();
        const wrapper = btn.closest('.password-wrapper');
        if (!wrapper) return;
        const input = wrapper.querySelector('input');
        if (!input) return;
        const isPassword = input.type === 'password';
        input.type = isPassword ? 'text' : 'password';
        const eyeShow = btn.querySelector('.eye-icon-show');
        const eyeHide = btn.querySelector('.eye-icon-hide');
        if (eyeShow && eyeHide) {
            eyeShow.classList.toggle('d-none', isPassword);
            eyeHide.classList.toggle('d-none', !isPassword);
        }
    });

    const modalConcurrentAlert = document.getElementById('modal-concurrent-alert');
    const btnAckConcurrentLogout = document.getElementById('btn-ack-concurrent-logout');
    const modalConfirmTakeover = document.getElementById('modal-confirm-takeover');
    const btnConfirmTakeover = document.getElementById('btn-confirm-takeover');
    const btnCancelTakeover = document.getElementById('btn-cancel-takeover');
    const takeoverActiveIp = document.getElementById('takeover-active-ip');
    const takeoverActiveUa = document.getElementById('takeover-active-ua');
    const takeoverActiveTime = document.getElementById('takeover-active-time');

    let isKickoutHandled = false;
    let pendingTakeoverPayload = null;
    let cooldownTimerInterval = null;

    function showTakeoverConfirmationModal(payload, activeSession, takeoverToken) {
        pendingTakeoverPayload = {
            username: payload.username,
            takeover_token: takeoverToken || '',
            force_takeover: true
        };
        if (takeoverActiveIp) takeoverActiveIp.textContent = activeSession?.ip || 'نامشخص';
        if (takeoverActiveUa) takeoverActiveUa.textContent = activeSession?.user_agent || 'نامشخص';
        if (takeoverActiveTime) {
            try {
                const d = new Date(activeSession?.last_active);
                takeoverActiveTime.textContent = isNaN(d.getTime()) ? (activeSession?.last_active || '-') : d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            } catch (_) {
                takeoverActiveTime.textContent = activeSession?.last_active || '-';
            }
        }
        if (modalConfirmTakeover) {
            modalConfirmTakeover.style.display = 'flex';
        }
    }

    btnCancelTakeover?.addEventListener('click', () => {
        if (modalConfirmTakeover) modalConfirmTakeover.style.display = 'none';
        pendingTakeoverPayload = null;
        loadAdminCaptcha();
    });

    btnConfirmTakeover?.addEventListener('click', async () => {
        if (!pendingTakeoverPayload) return;
        const payloadToSubmit = pendingTakeoverPayload;
        if (modalConfirmTakeover) modalConfirmTakeover.style.display = 'none';

        const loginBtn = document.getElementById('loginBtn');
        const btnText = loginBtn?.querySelector('.btn-text');
        const btnSpinner = loginBtn?.querySelector('.btn-spinner');

        if (loginBtn) loginBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال انتقال نشست...';
        if (btnSpinner) btnSpinner.classList.remove('d-none');
        if (loginMessage) loginMessage.style.display = 'none';

        try {
            const response = await adminFetch('/api/admin/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payloadToSubmit),
                skipGlobalError: true
            });

            if (response.ok) {
                const data = await response.clone().json().catch(() => null);
                if (data && data.status === 'mfa_required') {
                    showMFAStep(data.mfa_token);
                    return;
                }
                if (data && data.csrf_token) {
                    sessionStorage.setItem('herasat_csrf', data.csrf_token);
                }
                sessionStorage.removeItem('2fa_prompt_shown');
                const profileEstablished = await checkAdminProfile(true);
                if (!profileEstablished) {
                    if (loginMessage) {
                        loginMessage.textContent = 'احراز هویت انجام شد اما برقراری نشست کاری با سرور با خطا مواجه شد. لطفاً مجدداً وارد شوید.';
                        loginMessage.style.display = 'block';
                    }
                    loadAdminCaptcha();
                    return;
                }
                if (loginSection) {
                    loginSection.classList.add('d-none');
                    loginSection.style.display = 'none';
                }
                if (dashboardSection) {
                    dashboardSection.classList.remove('d-none');
                    dashboardSection.style.display = 'block';
                }
                startSessionTimer();
                startBackgroundPolling();
                switchMainTab('reports');
                runWhenIdle(fetchNotifications);
            } else if (response.status === 429) {
                const coolData = await response.clone().json().catch(() => null);
                startTakeoverCooldownTimer(coolData?.retry_after_seconds || 60, coolData?.message);
            } else {
                const errData = await response.clone().json().catch(() => null);
                let fallback = 'خطا در احراز هویت و انتقال نشست.';
                if (response.status >= 500) {
                    fallback = 'خطای داخلی سرور رخ داده است. لطفاً چند لحظه دیگر تلاش فرمایید.';
                } else if (response.status === 403) {
                    fallback = 'حساب کاربری شما غیرفعال شده یا دسترسی مجاز نمی‌باشد.';
                } else if (response.status === 401) {
                    fallback = 'نام کاربری یا رمز عبور اشتباه است.';
                }
                loginMessage.textContent = (errData && errData.message) || fallback;
                loginMessage.style.display = 'block';
                loadAdminCaptcha();
            }
        } catch (_) {
            loginMessage.textContent = 'خطای ارتباط با سرور.';
            loginMessage.style.display = 'block';
            loadAdminCaptcha();
        } finally {
            if (loginBtn) loginBtn.disabled = false;
            if (btnText) btnText.textContent = 'ورود به سیستم';
            if (btnSpinner) btnSpinner.classList.add('d-none');
        }
    });

    function startTakeoverCooldownTimer(seconds, customMessage) {
        if (cooldownTimerInterval) clearInterval(cooldownTimerInterval);
        let rem = seconds;
        const loginBtn = document.getElementById('loginBtn');
        if (loginBtn) loginBtn.disabled = true;

        function updateMsg() {
            if (loginMessage) {
                loginMessage.textContent = `نشست این حساب به‌تازگی منتقل شده است. جهت جلوگیری از اختلال و حفظ امنیت، لطفاً ${rem} ثانیه دیگر مجدداً تلاش کنید.`;
                loginMessage.style.display = 'block';
            }
        }
        updateMsg();

        cooldownTimerInterval = setInterval(() => {
            rem--;
            if (rem <= 0) {
                clearInterval(cooldownTimerInterval);
                cooldownTimerInterval = null;
                if (loginBtn) loginBtn.disabled = false;
                if (loginMessage) {
                    loginMessage.textContent = 'اکنون می‌توانید مجدداً اقدام به ورود یا انتقال نشست نمایید.';
                }
                loadAdminCaptcha();
            } else {
                updateMsg();
            }
        }, 1000);
    }

    window.triggerConcurrentLoginAlert = function (customMsg) {
        handleAuthFailure('concurrent_login', customMsg || 'یک ورود جدید با حساب کاربری شما در دستگاه دیگری انجام شد و شما از این سامانه خارج شدید.');
    };

    function triggerConcurrentLoginAlert(customMsg) {
        window.triggerConcurrentLoginAlert(customMsg);
    }

    btnAckConcurrentLogout?.addEventListener('click', () => {
        if (modalConcurrentAlert) modalConcurrentAlert.style.display = 'none';
        handleAuthFailure('concurrent_login', 'یک ورود جدید با حساب کاربری شما در دستگاه دیگری انجام شد و شما از این سامانه خارج شدید.');
    });

    let allAuditLogs = [];
    let filteredAuditLogs = [];
    let auditCurrentPage = 1;
    const auditPageSize = 25;

    const auditFilterSearch = document.getElementById('audit-filter-search');
    const auditFilterAction = document.getElementById('audit-filter-action');
    const auditFilterUser = document.getElementById('audit-filter-user');
    const auditClearFiltersBtn = document.getElementById('audit-clear-filters');

    function populateAuditUsersDropdown(logs) {
        if (!auditFilterUser) return;
        const currentVal = auditFilterUser.value;
        const users = Array.from(new Set(logs.map(l => l.admin_username).filter(Boolean))).sort();

        let html = '<option value="all">همه کاربران اداری</option>';
        users.forEach(u => {
            html += `<option value="${escapeHTML(u)}">${escapeHTML(u)}</option>`;
        });
        auditFilterUser.innerHTML = html;
        if (users.includes(currentVal)) {
            auditFilterUser.value = currentVal;
        }
        if (typeof initAdminCustomSelect === 'function') {
            initAdminCustomSelect('audit-filter-user', ADMIN_FILTER_DESCRIPTIONS['audit-filter-user']);
        }
    }

    function applyAuditFiltersAndPagination(resetPage = false) {
        if (resetPage) auditCurrentPage = 1;

        const searchQuery = auditFilterSearch?.value.trim().toLowerCase() || '';
        const actionQuery = auditFilterAction?.value || 'all';
        const userQuery = auditFilterUser?.value || 'all';

        filteredAuditLogs = allAuditLogs.filter(l => {

            if (searchQuery) {
                const inIp = (l.ip_address || '').toLowerCase().includes(searchQuery);
                const inUser = (l.admin_username || '').toLowerCase().includes(searchQuery);
                const inTitle = (l.admin_title || '').toLowerCase().includes(searchQuery);
                const inAction = (l.action || '').toLowerCase().includes(searchQuery);
                const inTarget = l.target_report_id ? String(l.target_report_id).includes(searchQuery) : false;
                const inTracking = (l.target_tracking_code || '').toLowerCase().includes(searchQuery);
                if (!inIp && !inUser && !inTitle && !inAction && !inTarget && !inTracking) return false;
            }

            if (actionQuery !== 'all') {
                if (l.action !== actionQuery) return false;
            }

            if (userQuery !== 'all') {
                if (l.admin_username !== userQuery) return false;
            }

            if (auditActiveShamsiDateRange && auditActiveShamsiDateRange.startKey && auditActiveShamsiDateRange.endKey) {
                const lKey = l._jalaliDateKey || (l.created_at ? getJalaliDateKeyFromDate(parseTimestamp(l.created_at)) : 0);
                if (lKey < auditActiveShamsiDateRange.startKey || lKey > auditActiveShamsiDateRange.endKey) return false;
            } else if (auditActiveShamsiDateRange && auditActiveShamsiDateRange.startKey) {
                const lKey = l._jalaliDateKey || (l.created_at ? getJalaliDateKeyFromDate(parseTimestamp(l.created_at)) : 0);
                if (lKey < auditActiveShamsiDateRange.startKey) return false;
            }

            return true;
        });

        const totalItems = filteredAuditLogs.length;
        const totalPages = Math.ceil(totalItems / auditPageSize) || 1;
        if (auditCurrentPage > totalPages) auditCurrentPage = totalPages;
        if (auditCurrentPage < 1) auditCurrentPage = 1;

        const startIdx = (auditCurrentPage - 1) * auditPageSize;
        const endIdx = startIdx + auditPageSize;
        const pageItems = filteredAuditLogs.slice(startIdx, endIdx);

        renderAuditTable(pageItems);

        const paginationInfo = document.getElementById('audit-pagination-info');
        if (paginationInfo) {
            if (totalItems === 0) {
                paginationInfo.textContent = 'لاگ ۰ از ۰';
            } else {
                const fromNum = startIdx + 1;
                const toNum = Math.min(endIdx, totalItems);
                paginationInfo.textContent = `نمایش لاگ ${toPersianNum(fromNum)} تا ${toPersianNum(toNum)} از ${toPersianNum(totalItems)}`;
            }
        }

        const auditControls = document.getElementById('audit-pagination-controls');
        if (auditControls) {
            auditControls.innerHTML = buildPaginationHTML(auditCurrentPage, totalPages);
        }
    }

    function initAuditActionSearchBar() {
        const wrapper = document.getElementById('auditActionSearchWrapper');
        const input = document.getElementById('audit-filter-search');
        const dropdown = document.getElementById('auditActionSearchDropdown');
        const list = document.getElementById('auditActionSearchList');
        const titleEl = document.getElementById('auditActionSearchDropdownTitle');
        const countEl = document.getElementById('auditActionSearchCount');
        const iconSearch = document.getElementById('auditActionIconSearch');
        const iconSend = document.getElementById('auditActionIconSend');
        const iconBox = document.getElementById('auditSearchIconBox');
        const kbdBadge = document.getElementById('auditSearchKbdBadge');
        const toggleBtn = document.getElementById('auditExpandableSearchToggle');
        const clearBtn = document.getElementById('auditExpandableSearchClear');
        const iconSearchToggle = toggleBtn ? toggleBtn.querySelector('.icon-search') : null;
        const iconCloseToggle = toggleBtn ? toggleBtn.querySelector('.icon-close') : null;

        if (!wrapper || !input || !dropdown || !list) return;

        let activeIndex = -1;
        let currentItems = [];

        function openSearch() {
            wrapper.classList.add('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.add('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.remove('d-none');
            if (toggleBtn) {
                toggleBtn.setAttribute('aria-label', 'بستن جستجو');
                toggleBtn.setAttribute('data-tooltip', 'بستن جستجو (Esc)');
            }
            if (input.value.trim().length > 0 && clearBtn) {
                clearBtn.classList.remove('d-none');
            }
            setTimeout(() => {
                input.focus();
            }, 60);
        }

        function closeSearch(clearValue = true) {
            if (clearValue && input.value) {
                input.value = '';
                if (typeof applyAuditFiltersAndPagination === 'function') {
                    applyAuditFiltersAndPagination(true);
                }
            }
            wrapper.classList.remove('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.remove('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.add('d-none');
            if (toggleBtn) {
                toggleBtn.setAttribute('aria-label', 'جستجو در لاگ‌ها');
                toggleBtn.setAttribute('data-tooltip', 'جستجو در لاگ‌های امنیتی');
            }
            if (clearBtn) clearBtn.classList.add('d-none');
            if (kbdBadge) kbdBadge.style.opacity = '1';
            closeDropdown();
            input.blur();
        }

        if (toggleBtn) {
            toggleBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (wrapper.classList.contains('is-open')) {
                    if (input.value.trim().length > 0) {
                        closeSearch(true);
                    } else {
                        closeSearch(false);
                    }
                } else {
                    openSearch();
                    openDropdown();
                }
            });
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                input.value = '';
                clearBtn.classList.add('d-none');
                if (kbdBadge) kbdBadge.style.opacity = '1';
                input.focus();
                computeAndRender();
                if (typeof applyAuditFiltersAndPagination === 'function') {
                    applyAuditFiltersAndPagination(true);
                }
            });
        }

        const defaultActions = [
            {
                id: 'act-audit-login',
                title: 'ورود کاربران اداری (LOGIN)',
                desc: 'فیلتر سریع رویدادهای ورود به سامانه نظارتی',
                tag: 'احراز هویت',
                iconBoxClass: 'action-icon-blue',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"></path><polyline points="10 17 15 12 10 7"></polyline><line x1="15" y1="12" x2="3" y2="12"></line></svg>',
                run: () => {
                    if (auditFilterAction) auditFilterAction.value = 'LOGIN';
                    syncAllAdminCustomSelects();
                    applyAuditFiltersAndPagination(true);
                }
            },
            {
                id: 'act-audit-logout',
                title: 'خروج کاربران اداری (LOGOUT)',
                desc: 'فیلتر رویدادهای خروج رسمی از حساب کاربری',
                tag: 'نشست',
                iconBoxClass: 'action-icon-slate',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>',
                run: () => {
                    if (auditFilterAction) auditFilterAction.value = 'LOGOUT';
                    syncAllAdminCustomSelects();
                    applyAuditFiltersAndPagination(true);
                }
            },
            {
                id: 'act-audit-reports',
                title: 'بررسی و پاسخ پرونده‌ها',
                desc: 'فیلتر مشاهده پرونده و ثبت پاسخ‌های نظارتی',
                tag: 'پرونده‌ها',
                iconBoxClass: 'action-icon-amber',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>',
                run: () => {
                    if (auditFilterAction) auditFilterAction.value = 'RESPOND_REPORT';
                    syncAllAdminCustomSelects();
                    applyAuditFiltersAndPagination(true);
                }
            },
            {
                id: 'act-audit-users',
                title: 'مدیریت و دسترسی کاربران',
                desc: 'فیلتر ایجاد، حذف، تغییر رمز و فعال‌سازی حساب',
                tag: 'کاربران',
                iconBoxClass: 'action-icon-purple',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>',
                run: () => {
                    if (auditFilterAction) auditFilterAction.value = 'CREATE_ADMIN_USER';
                    syncAllAdminCustomSelects();
                    applyAuditFiltersAndPagination(true);
                }
            },
            {
                id: 'act-audit-revokes',
                title: 'ابطال نشست‌های امنیتی',
                desc: 'فیلتر لغو نشست‌های دستگاه و نشست‌های فعال دیگر',
                tag: 'امنیت',
                iconBoxClass: 'action-icon-rose',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg>',
                run: () => {
                    if (auditFilterAction) auditFilterAction.value = 'REVOKE_SESSION';
                    syncAllAdminCustomSelects();
                    applyAuditFiltersAndPagination(true);
                }
            },
            {
                id: 'act-audit-clear',
                title: 'بازنشانی فیلترها و لاگ‌ها',
                desc: 'حذف تمامی فیلترها و نمایش کامل لاگ‌های امنیتی',
                tag: 'بازنشانی',
                iconBoxClass: 'action-icon-blue',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>',
                run: () => {
                    if (auditClearFiltersBtn) auditClearFiltersBtn.click();
                }
            }
        ];

        function normalizeQuery(str) {
            if (!str) return '';
            const fa2en = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
            const ar2en = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
            return String(str).replace(/[۰-۹]/g, c => fa2en[c]).replace(/[٠-٩]/g, c => ar2en[c]).toLowerCase().trim();
        }

        function renderItems(items, title) {
            currentItems = items;
            activeIndex = -1;
            list.innerHTML = '';
            if (titleEl) titleEl.textContent = title;
            if (countEl) countEl.textContent = toPersianDigits(items.length);

            if (items.length === 0) {
                const emptyDiv = document.createElement('div');
                emptyDiv.className = 'action-search-empty';
                emptyDiv.innerHTML = '<svg class="action-empty-icon" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg><span>رویدادی منطبق با جستجو یافت نشد</span>';
                list.appendChild(emptyDiv);
                return;
            }

            items.forEach((item, idx) => {
                const row = document.createElement('div');
                row.className = 'action-search-item';
                row.setAttribute('role', 'option');
                row.setAttribute('id', `audit-action-item-${idx}`);
                row.dataset.index = String(idx);

                const mainCol = document.createElement('div');
                mainCol.className = 'action-search-item-main';

                const iconBox = document.createElement('span');
                iconBox.className = `action-item-icon-box ${item.iconBoxClass || 'action-icon-blue'}`;
                iconBox.innerHTML = item.iconSvg || '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle></svg>';

                const texts = document.createElement('div');
                texts.className = 'action-item-texts';

                const title = document.createElement('span');
                title.className = 'action-item-title';
                title.textContent = item.title;

                const desc = document.createElement('span');
                desc.className = 'action-item-desc';
                desc.textContent = item.desc;

                texts.appendChild(title);
                texts.appendChild(desc);
                mainCol.appendChild(iconBox);
                mainCol.appendChild(texts);

                const meta = document.createElement('div');
                meta.className = 'action-item-meta';

                if (item.short) {
                    const kbd = document.createElement('kbd');
                    kbd.className = 'action-kbd-shortcut';
                    kbd.textContent = item.short;
                    meta.appendChild(kbd);
                }

                if (item.tag) {
                    const tag = document.createElement('span');
                    tag.className = 'action-end-tag';
                    tag.textContent = item.tag;
                    meta.appendChild(tag);
                }

                row.appendChild(mainCol);
                row.appendChild(meta);

                row.addEventListener('click', (e) => {
                    e.stopPropagation();
                    executeItem(item);
                });

                list.appendChild(row);
            });
        }

        function updateSelection() {
            const rows = list.querySelectorAll('.action-search-item');
            rows.forEach((r, idx) => {
                if (idx === activeIndex) {
                    r.classList.add('is-selected');
                    r.scrollIntoView({ block: 'nearest' });
                    input.setAttribute('aria-activedescendant', r.id);
                } else {
                    r.classList.remove('is-selected');
                }
            });
            if (activeIndex === -1) {
                input.removeAttribute('aria-activedescendant');
            }
        }

        function executeItem(item) {
            closeDropdown();
            if (typeof item.run === 'function') {
                item.run();
            }
        }

        function openDropdown() {
            dropdown.style.display = 'block';
            input.setAttribute('aria-expanded', 'true');
            computeAndRender();
        }

        function closeDropdown() {
            dropdown.style.display = 'none';
            input.setAttribute('aria-expanded', 'false');
            activeIndex = -1;
            updateSelection();
        }

        function computeAndRender() {
            const rawVal = input.value || '';
            const q = normalizeQuery(rawVal);

            if (rawVal.trim().length > 0) {
                if (iconSearch) iconSearch.classList.add('d-none');
                if (iconSend) iconSend.classList.remove('d-none');
                if (iconBox) iconBox.classList.add('is-active');
                if (kbdBadge) kbdBadge.style.opacity = '0';
                if (clearBtn) clearBtn.classList.remove('d-none');
            } else {
                if (iconSearch) iconSearch.classList.remove('d-none');
                if (iconSend) iconSend.classList.add('d-none');
                if (iconBox) iconBox.classList.remove('is-active');
                if (kbdBadge) kbdBadge.style.opacity = '1';
                if (clearBtn) clearBtn.classList.add('d-none');
            }

            if (!q) {
                renderItems(defaultActions, 'پیشنهادات و فیلترهای سریع لاگ');
                return;
            }

            const matchedActions = defaultActions.filter(act => {
                const normTitle = normalizeQuery(act.title);
                const normDesc = normalizeQuery(act.desc);
                return normTitle.includes(q) || normDesc.includes(q);
            });

            const matchedLogs = [];
            if (Array.isArray(allAuditLogs)) {
                for (let i = 0; i < allAuditLogs.length; i++) {
                    const l = allAuditLogs[i];
                    if (!l) continue;
                    const ip = normalizeQuery(l.ip_address || '');
                    const u = normalizeQuery(l.admin_username || '');
                    const title = normalizeQuery(l.admin_title || '');
                    const act = normalizeQuery(l.action || '');
                    const tid = l.target_report_id ? String(l.target_report_id) : '';
                    const track = normalizeQuery(l.target_tracking_code || '');

                    if (ip.includes(q) || u.includes(q) || title.includes(q) || act.includes(q) || tid.includes(q) || track.includes(q)) {
                        const actName = (ADMIN_FILTER_DESCRIPTIONS['audit-filter-action'] && ADMIN_FILTER_DESCRIPTIONS['audit-filter-action'][l.action]) ? ADMIN_FILTER_DESCRIPTIONS['audit-filter-action'][l.action] : l.action;
                        const iconColor = l.action === 'LOGIN' ? 'action-icon-blue' : (l.action.includes('REVOKE') || l.action.includes('DELETE') ? 'action-icon-rose' : 'action-icon-amber');
                        matchedLogs.push({
                            id: `log-${l.id || i}`,
                            title: `${l.admin_username || 'سیستم'} · ${actName}`,
                            desc: `IP: ${l.ip_address || '-'} ${l.target_tracking_code ? `· رهگیری: ${toPersianDigits(l.target_tracking_code)}` : (l.target_report_id ? `· پرونده #${toPersianDigits(l.target_report_id)}` : '')}`,
                            tag: l.admin_title || 'رویداد',
                            short: 'انتخاب',
                            iconBoxClass: iconColor,
                            iconSvg: '<svg viewBox="0 0 31.694 31.694" width="16" height="16" fill="currentColor"><path d="M23.112,9.35c-4.473,2.742-7.697,6.205-9.006,7.744l-3.361-2.633c-0.089-0.064-1.934,1.574-1.885,1.625l6.121,6.223 c0.045,0.051,0.107,0.074,0.174,0.074c0.012,0,0.031,0,0.047-0.004c0.08-0.018,0.148-0.072,0.178-0.152 c0.986-2.521,4.242-7.799,8.4-11.627c0.074-0.07,0.1-0.18,0.059-0.275C23.838,10.324,23.174,9.312,23.112,9.35z"/><path d="M27.126,3.842c-9.268,0-10.836-3.518-10.85-3.551C16.208,0.119,16.04,0.004,15.85,0c0,0-0.004,0-0.008,0 c-0.184,0-0.354,0.115-0.428,0.283C15.403,0.32,13.801,3.842,4.568,3.842c-0.258,0-0.462,0.209-0.462,0.461v15.764 c0,6.453,11.084,11.383,11.553,11.59c0.062,0.027,0.121,0.037,0.188,0.037c0.061,0,0.127-0.01,0.186-0.037 c0.473-0.207,11.555-5.137,11.555-11.59V4.303C27.586,4.051,27.381,3.842,27.126,3.842z M25.038,19.15 c0,5.049-8.678,8.912-9.047,9.072c-0.045,0.023-0.098,0.031-0.145,0.031c-0.051,0-0.098-0.008-0.146-0.031 c-0.365-0.16-9.046-4.023-9.046-9.072V6.811c0-0.199,0.161-0.363,0.362-0.363c7.229,0,8.482-2.756,8.494-2.783 c0.057-0.133,0.189-0.223,0.334-0.223c0.002,0,0.006,0,0.006,0c0.148,0.002,0.279,0.092,0.332,0.229 c0.012,0.025,1.24,2.777,8.494,2.777c0.201,0,0.361,0.164,0.361,0.363L25.038,19.15L25.038,19.15z"/></svg>',
                            run: () => {
                                input.value = l.target_tracking_code || l.ip_address || l.admin_username || '';
                                if (clearBtn) clearBtn.classList.remove('d-none');
                                applyAuditFiltersAndPagination(true);
                            }
                        });
                        if (matchedLogs.length >= 6) break;
                    }
                }
            }

            const combined = [...matchedActions, ...matchedLogs];
            renderItems(combined, `یافته‌ها در لاگ‌ها برای «${rawVal.trim()}»`);
        }

        input.addEventListener('focus', () => {
            if (!wrapper.classList.contains('is-open')) openSearch();
            openDropdown();
        });

        input.addEventListener('click', () => {
            if (!wrapper.classList.contains('is-open')) openSearch();
            if (dropdown.style.display === 'none') openDropdown();
        });

        input.addEventListener('input', () => {
            computeAndRender();
        });

        input.addEventListener('keydown', (e) => {
            if (dropdown.style.display !== 'none' && currentItems.length > 0) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    activeIndex = (activeIndex + 1) % currentItems.length;
                    updateSelection();
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    activeIndex = (activeIndex - 1 + currentItems.length) % currentItems.length;
                    updateSelection();
                    return;
                }
                if (e.key === 'Enter') {
                    if (activeIndex >= 0 && activeIndex < currentItems.length) {
                        e.preventDefault();
                        executeItem(currentItems[activeIndex]);
                        return;
                    }
                    closeDropdown();
                    return;
                }
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                closeDropdown();
                if (input.value.trim() !== '') {
                    input.value = '';
                    if (typeof applyAuditFiltersAndPagination === 'function') applyAuditFiltersAndPagination(true);
                }
                closeSearch(false);
            }
        });

        document.addEventListener('click', (e) => {
            if (!wrapper.contains(e.target)) {
                closeDropdown();
                if (wrapper.classList.contains('is-open') && input.value.trim() === '') {
                    closeSearch(false);
                }
            }
        });

        if (input.value.trim().length > 0) {
            wrapper.classList.add('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.add('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.remove('d-none');
            if (clearBtn) clearBtn.classList.remove('d-none');
            if (kbdBadge) kbdBadge.style.opacity = '0';
        }

        window.closeAuditSearch = closeSearch;
    }

    initAuditActionSearchBar();

    function initUserActionSearchBar() {
        const wrapper = document.getElementById('userActionSearchWrapper');
        const input = document.getElementById('user-filter-search');
        const dropdown = document.getElementById('userActionSearchDropdown');
        const list = document.getElementById('userActionSearchList');
        const titleEl = document.getElementById('userActionSearchDropdownTitle');
        const countEl = document.getElementById('userActionSearchCount');
        const iconSearch = document.getElementById('userActionIconSearch');
        const iconSend = document.getElementById('userActionIconSend');
        const iconBox = document.getElementById('userSearchIconBox');
        const kbdBadge = document.getElementById('userSearchKbdBadge');
        const toggleBtn = document.getElementById('userExpandableSearchToggle');
        const clearBtn = document.getElementById('userExpandableSearchClear');
        const iconSearchToggle = toggleBtn ? toggleBtn.querySelector('.icon-search') : null;
        const iconCloseToggle = toggleBtn ? toggleBtn.querySelector('.icon-close') : null;

        if (!wrapper || !input || !dropdown || !list) return;

        let activeIndex = -1;
        let currentItems = [];

        function openSearch() {
            wrapper.classList.add('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.add('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.remove('d-none');
            if (toggleBtn) {
                toggleBtn.setAttribute('aria-label', 'بستن جستجو');
                toggleBtn.setAttribute('data-tooltip', 'بستن جستجو (Esc)');
            }
            if (input.value.trim().length > 0 && clearBtn) {
                clearBtn.classList.remove('d-none');
            }
            setTimeout(() => {
                input.focus();
            }, 60);
        }

        function closeSearch(clearValue = true) {
            if (clearValue && input.value) {
                input.value = '';
                adminUserActiveFilterPreset = 'all';
                applyAdminUsersFilter();
            }
            wrapper.classList.remove('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.remove('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.add('d-none');
            if (toggleBtn) {
                toggleBtn.setAttribute('aria-label', 'جستجو در کاربران اداری');
                toggleBtn.setAttribute('data-tooltip', 'جستجو در کاربران اداری');
            }
            if (clearBtn) clearBtn.classList.add('d-none');
            if (kbdBadge) kbdBadge.style.opacity = '1';
            closeDropdown();
            input.blur();
        }

        if (toggleBtn) {
            toggleBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (wrapper.classList.contains('is-open')) {
                    if (input.value.trim().length > 0 || adminUserActiveFilterPreset !== 'all') {
                        closeSearch(true);
                    } else {
                        closeSearch(false);
                    }
                } else {
                    openSearch();
                    openDropdown();
                }
            });
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                input.value = '';
                adminUserActiveFilterPreset = 'all';
                clearBtn.classList.add('d-none');
                if (kbdBadge) kbdBadge.style.opacity = '1';
                input.focus();
                computeAndRender();
                applyAdminUsersFilter();
            });
        }

        const defaultActions = [
            {
                id: 'act-user-edare-kol',
                title: 'ادمین‌های اداره کل',
                desc: 'فیلتر مدیران و کارشناسان شاغل در اداره کل آموزش و پرورش',
                tag: 'اداره کل',
                iconBoxClass: 'action-icon-indigo',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>',
                run: () => {
                    adminUserActiveFilterPreset = 'edare_kol';
                    input.value = '';
                    if (clearBtn) clearBtn.classList.add('d-none');
                    applyAdminUsersFilter();
                }
            },
            {
                id: 'act-user-navahi',
                title: 'ادمین‌های نواحی و مناطق',
                desc: 'فیلتر کارشناسان و بازرسان مستقر در شهرستان‌ها و نواحی استان',
                tag: 'نواحی و مناطق',
                iconBoxClass: 'action-icon-cyan',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"></polygon><line x1="9" y1="3" x2="9" y2="18"></line><line x1="15" y1="6" x2="15" y2="21"></line></svg>',
                run: () => {
                    adminUserActiveFilterPreset = 'navahi_manategh';
                    input.value = '';
                    if (clearBtn) clearBtn.classList.add('d-none');
                    applyAdminUsersFilter();
                }
            },
            {
                id: 'act-user-super',
                title: 'ادمین‌های ارشد سامانه',
                desc: 'فیلتر مدیران با دسترسی کامل و اختیارات سیستمی',
                tag: 'مدیر ارشد',
                iconBoxClass: 'action-icon-rose',
                iconSvg: '<svg viewBox="0 0 31.694 31.694" width="16" height="16" fill="currentColor"><path d="M23.112,9.35c-4.473,2.742-7.697,6.205-9.006,7.744l-3.361-2.633c-0.089-0.064-1.934,1.574-1.885,1.625l6.121,6.223 c0.045,0.051,0.107,0.074,0.174,0.074c0.012,0,0.031,0,0.047-0.004c0.08-0.018,0.148-0.072,0.178-0.152 c0.986-2.521,4.242-7.799,8.4-11.627c0.074-0.07,0.1-0.18,0.059-0.275C23.838,10.324,23.174,9.312,23.112,9.35z"/><path d="M27.126,3.842c-9.268,0-10.836-3.518-10.85-3.551C16.208,0.119,16.04,0.004,15.85,0c0,0-0.004,0-0.008,0 c-0.184,0-0.354,0.115-0.428,0.283C15.403,0.32,13.801,3.842,4.568,3.842c-0.258,0-0.462,0.209-0.462,0.461v15.764 c0,6.453,11.084,11.383,11.553,11.59c0.062,0.027,0.121,0.037,0.188,0.037c0.061,0,0.127-0.01,0.186-0.037 c0.473-0.207,11.555-5.137,11.555-11.59V4.303C27.586,4.051,27.381,3.842,27.126,3.842z M25.038,19.15 c0,5.049-8.678,8.912-9.047,9.072c-0.045,0.023-0.098,0.031-0.145,0.031c-0.051,0-0.098-0.008-0.146-0.031 c-0.365-0.16-9.046-4.023-9.046-9.072V6.811c0-0.199,0.161-0.363,0.362-0.363c7.229,0,8.482-2.756,8.494-2.783 c0.057-0.133,0.189-0.223,0.334-0.223c0.002,0,0.006,0,0.006,0c0.148,0.002,0.279,0.092,0.332,0.229 c0.012,0.025,1.24,2.777,8.494,2.777c0.201,0,0.361,0.164,0.361,0.363L25.038,19.15L25.038,19.15z"/></svg>',
                run: () => {
                    adminUserActiveFilterPreset = 'superuser';
                    input.value = '';
                    if (clearBtn) clearBtn.classList.add('d-none');
                    applyAdminUsersFilter();
                }
            },
            {
                id: 'act-user-inactive',
                title: 'کاربران غیرفعال و مسدود',
                desc: 'فیلتر حساب‌های مسدود شده یا غیرفعال سازمانی',
                tag: 'غیرفعال',
                iconBoxClass: 'action-icon-slate',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="8.5" cy="7" r="4"></circle><line x1="18" y1="8" x2="23" y2="13"></line><line x1="23" y1="8" x2="18" y2="13"></line></svg>',
                run: () => {
                    adminUserActiveFilterPreset = 'inactive';
                    input.value = '';
                    if (clearBtn) clearBtn.classList.add('d-none');
                    applyAdminUsersFilter();
                }
            },
            {
                id: 'act-user-expired-pwd',
                title: 'رمزهای عبور منقضی شده',
                desc: 'فیلتر حساب‌هایی که مهلت اعتبار ۳۰ روزه رمز آن‌ها به پایان رسیده',
                tag: 'منقضی شده',
                iconBoxClass: 'action-icon-amber',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
                run: () => {
                    adminUserActiveFilterPreset = 'expired_password';
                    input.value = '';
                    if (clearBtn) clearBtn.classList.add('d-none');
                    applyAdminUsersFilter();
                }
            },
            {
                id: 'act-user-2fa',
                title: 'کاربران دارای ۲FA فعال',
                desc: 'فیلتر کاربرانی که احراز هویت دو مرحله‌ای TOTP را فعال دارند',
                tag: '۲FA فعال',
                iconBoxClass: 'action-icon-emerald',
                iconSvg: '<svg viewBox="0 0 31.694 31.694" width="16" height="16" fill="currentColor"><path d="M23.112,9.35c-4.473,2.742-7.697,6.205-9.006,7.744l-3.361-2.633c-0.089-0.064-1.934,1.574-1.885,1.625l6.121,6.223 c0.045,0.051,0.107,0.074,0.174,0.074c0.012,0,0.031,0,0.047-0.004c0.08-0.018,0.148-0.072,0.178-0.152 c0.986-2.521,4.242-7.799,8.4-11.627c0.074-0.07,0.1-0.18,0.059-0.275C23.838,10.324,23.174,9.312,23.112,9.35z"/><path d="M27.126,3.842c-9.268,0-10.836-3.518-10.85-3.551C16.208,0.119,16.04,0.004,15.85,0c0,0-0.004,0-0.008,0 c-0.184,0-0.354,0.115-0.428,0.283C15.403,0.32,13.801,3.842,4.568,3.842c-0.258,0-0.462,0.209-0.462,0.461v15.764 c0,6.453,11.084,11.383,11.553,11.59c0.062,0.027,0.121,0.037,0.188,0.037c0.061,0,0.127-0.01,0.186-0.037 c0.473-0.207,11.555-5.137,11.555-11.59V4.303C27.586,4.051,27.381,3.842,27.126,3.842z M25.038,19.15 c0,5.049-8.678,8.912-9.047,9.072c-0.045,0.023-0.098,0.031-0.145,0.031c-0.051,0-0.098-0.008-0.146-0.031 c-0.365-0.16-9.046-4.023-9.046-9.072V6.811c0-0.199,0.161-0.363,0.362-0.363c7.229,0,8.482-2.756,8.494-2.783 c0.057-0.133,0.189-0.223,0.334-0.223c0.002,0,0.006,0,0.006,0c0.148,0.002,0.279,0.092,0.332,0.229 c0.012,0.025,1.24,2.777,8.494,2.777c0.201,0,0.361,0.164,0.361,0.363L25.038,19.15L25.038,19.15z"/></svg>',
                run: () => {
                    adminUserActiveFilterPreset = 'totp_enabled';
                    input.value = '';
                    if (clearBtn) clearBtn.classList.add('d-none');
                    applyAdminUsersFilter();
                }
            },
            {
                id: 'act-user-locked',
                title: 'حساب‌های دارای قفل موقت ورود',
                desc: 'فیلتر کاربرانی که به دلیل تلاش‌های ناموفق حساب آن‌ها موقتاً قفل است',
                tag: 'قفل موقت',
                iconBoxClass: 'action-icon-rose',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>',
                run: () => {
                    adminUserActiveFilterPreset = 'locked';
                    input.value = '';
                    if (clearBtn) clearBtn.classList.add('d-none');
                    applyAdminUsersFilter();
                }
            },
            {
                id: 'act-user-all',
                title: 'همه کاربران اداری (بازنشانی)',
                desc: 'نمایش تمامی مدیران، کارشناسان و کاربران اداری',
                tag: 'بازنشانی',
                iconBoxClass: 'action-icon-blue',
                iconSvg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path></svg>',
                run: () => {
                    adminUserActiveFilterPreset = 'all';
                    input.value = '';
                    if (clearBtn) clearBtn.classList.add('d-none');
                    applyAdminUsersFilter();
                }
            }
        ];

        function normalizeQuery(str) {
            if (!str) return '';
            const fa2en = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
            const ar2en = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
            return String(str).replace(/[۰-۹]/g, c => fa2en[c]).replace(/[٠-٩]/g, c => ar2en[c]).toLowerCase().trim();
        }

        function renderItems(items, title) {
            currentItems = items;
            activeIndex = -1;
            list.innerHTML = '';
            if (titleEl) titleEl.textContent = title;
            if (countEl) countEl.textContent = toPersianDigits(items.length);

            if (items.length === 0) {
                const emptyDiv = document.createElement('div');
                emptyDiv.className = 'action-search-empty';
                emptyDiv.innerHTML = '<svg class="action-empty-icon" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg><span>کاربری منطبق با جستجو یافت نشد</span>';
                list.appendChild(emptyDiv);
                return;
            }

            items.forEach((item, idx) => {
                const row = document.createElement('div');
                row.className = 'action-search-item';
                row.setAttribute('role', 'option');
                row.setAttribute('id', `user-action-item-${idx}`);
                row.dataset.index = String(idx);

                const mainCol = document.createElement('div');
                mainCol.className = 'action-search-item-main';

                const iconBox = document.createElement('span');
                iconBox.className = `action-item-icon-box ${item.iconBoxClass || 'action-icon-blue'}`;
                iconBox.innerHTML = item.iconSvg || '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle></svg>';

                const texts = document.createElement('div');
                texts.className = 'action-item-texts';

                const title = document.createElement('span');
                title.className = 'action-item-title';
                title.textContent = item.title;

                const desc = document.createElement('span');
                desc.className = 'action-item-desc';
                desc.textContent = item.desc;

                texts.appendChild(title);
                texts.appendChild(desc);
                mainCol.appendChild(iconBox);
                mainCol.appendChild(texts);

                const meta = document.createElement('div');
                meta.className = 'action-item-meta';

                if (item.short) {
                    const kbd = document.createElement('kbd');
                    kbd.className = 'action-kbd-shortcut';
                    kbd.textContent = item.short;
                    meta.appendChild(kbd);
                }

                if (item.tag) {
                    const tag = document.createElement('span');
                    tag.className = 'action-end-tag';
                    tag.textContent = item.tag;
                    meta.appendChild(tag);
                }

                row.appendChild(mainCol);
                row.appendChild(meta);

                row.addEventListener('click', (e) => {
                    e.stopPropagation();
                    executeItem(item);
                });

                list.appendChild(row);
            });
        }

        function updateSelection() {
            const rows = list.querySelectorAll('.action-search-item');
            rows.forEach((r, idx) => {
                if (idx === activeIndex) {
                    r.classList.add('is-selected');
                    r.scrollIntoView({ block: 'nearest' });
                    input.setAttribute('aria-activedescendant', r.id);
                } else {
                    r.classList.remove('is-selected');
                }
            });
            if (activeIndex === -1) {
                input.removeAttribute('aria-activedescendant');
            }
        }

        function executeItem(item) {
            closeDropdown();
            if (typeof item.run === 'function') {
                item.run();
            }
        }

        function openDropdown() {
            dropdown.style.display = 'block';
            input.setAttribute('aria-expanded', 'true');
            computeAndRender();
        }

        function closeDropdown() {
            dropdown.style.display = 'none';
            input.setAttribute('aria-expanded', 'false');
            activeIndex = -1;
            updateSelection();
        }

        function computeAndRender() {
            const rawVal = input.value || '';
            const q = normalizeQuery(rawVal);

            if (rawVal.trim().length > 0) {
                if (iconSearch) iconSearch.classList.add('d-none');
                if (iconSend) iconSend.classList.remove('d-none');
                if (iconBox) iconBox.classList.add('is-active');
                if (kbdBadge) kbdBadge.style.opacity = '0';
                if (clearBtn) clearBtn.classList.remove('d-none');
            } else {
                if (iconSearch) iconSearch.classList.remove('d-none');
                if (iconSend) iconSend.classList.add('d-none');
                if (iconBox) iconBox.classList.remove('is-active');
                if (kbdBadge) kbdBadge.style.opacity = '1';
                if (clearBtn) clearBtn.classList.add('d-none');
            }

            if (!q) {
                renderItems(defaultActions, 'فیلترها و پیشنهادات کاربران اداری');
                return;
            }

            const matchedActions = defaultActions.filter(act => {
                const normTitle = normalizeQuery(act.title);
                const normDesc = normalizeQuery(act.desc);
                return normTitle.includes(q) || normDesc.includes(q);
            });

            const matchedUsers = [];
            if (Array.isArray(allAdminUsers)) {
                for (let i = 0; i < allAdminUsers.length; i++) {
                    const u = allAdminUsers[i];
                    if (!u) continue;
                    const name = normalizeQuery(u.full_name || '');
                    const uname = normalizeQuery(u.username || '');
                    const title = normalizeQuery(u.role_title || '');
                    const id = String(u.id || '');

                    if (name.includes(q) || uname.includes(q) || title.includes(q) || id.includes(q)) {
                        matchedUsers.push({
                            id: `user-match-${u.id || i}`,
                            title: `${u.full_name || u.username} (${u.username})`,
                            desc: `سمت: ${u.role_title || '-'} · شناسه: #${toPersianDigits(u.id)}`,
                            tag: u.is_superuser ? 'مدیر ارشد' : (u.role === 'raees_herasat' ? 'رئیس حراست' : (u.role === 'navahi_manategh' ? 'نواحی' : 'اداره کل')),
                            short: 'انتخاب',
                            iconBoxClass: u.is_superuser ? 'action-icon-rose' : (u.role === 'raees_herasat' ? 'action-icon-purple' : 'action-icon-blue'),
                            iconSvg: '<svg viewBox="0 0 32 32" width="16" height="16" fill="none" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="rgba(56, 189, 248, 0.14)" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></circle><circle cx="16" cy="14.695" r="4.565" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8"></circle><path d="M16 31a14.928 14.928 0 0 0 9.4-3.323 9.773 9.773 0 0 0-18.808 0A14.928 14.928 0 0 0 16 31Z" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8"></path></svg>',
                            run: () => {
                                input.value = u.username;
                                adminUserActiveFilterPreset = 'all';
                                if (clearBtn) clearBtn.classList.remove('d-none');
                                applyAdminUsersFilter();
                            }
                        });
                        if (matchedUsers.length >= 8) break;
                    }
                }
            }

            const combined = [...matchedActions, ...matchedUsers];
            renderItems(combined, `یافته‌ها در کاربران برای «${rawVal.trim()}»`);
        }

        input.addEventListener('focus', () => {
            if (!wrapper.classList.contains('is-open')) openSearch();
            openDropdown();
        });

        input.addEventListener('click', () => {
            if (!wrapper.classList.contains('is-open')) openSearch();
            if (dropdown.style.display === 'none') openDropdown();
        });

        input.addEventListener('input', () => {
            applyAdminUsersFilter();
            computeAndRender();
        });

        input.addEventListener('keydown', (e) => {
            if (dropdown.style.display !== 'none' && currentItems.length > 0) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    activeIndex = (activeIndex + 1) % currentItems.length;
                    updateSelection();
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    activeIndex = (activeIndex - 1 + currentItems.length) % currentItems.length;
                    updateSelection();
                    return;
                }
                if (e.key === 'Enter') {
                    if (activeIndex >= 0 && activeIndex < currentItems.length) {
                        e.preventDefault();
                        executeItem(currentItems[activeIndex]);
                        return;
                    }
                    closeDropdown();
                    return;
                }
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                closeDropdown();
                if (input.value.trim() !== '' || adminUserActiveFilterPreset !== 'all') {
                    input.value = '';
                    adminUserActiveFilterPreset = 'all';
                    applyAdminUsersFilter();
                }
                closeSearch(false);
            }
        });

        document.addEventListener('click', (e) => {
            if (!wrapper.contains(e.target)) {
                closeDropdown();
                if (wrapper.classList.contains('is-open') && input.value.trim() === '' && adminUserActiveFilterPreset === 'all') {
                    closeSearch(false);
                }
            }
        });

        if (input.value.trim().length > 0) {
            wrapper.classList.add('is-open');
            if (iconSearchToggle) iconSearchToggle.classList.add('d-none');
            if (iconCloseToggle) iconCloseToggle.classList.remove('d-none');
            if (clearBtn) clearBtn.classList.remove('d-none');
            if (kbdBadge) kbdBadge.style.opacity = '0';
        }

        window.closeUserSearch = closeSearch;
    }

    initUserActionSearchBar();

    mountRefreshButton('btn-refresh-users', fetchAdminUsers);
    mountRefreshButton('btn-refresh-audit', fetchAuditLogs);

    auditFilterSearch?.addEventListener('input', debounce(() => {
        requestAnimationFrame(() => applyAuditFiltersAndPagination(true));
    }, 300));
    auditFilterAction?.addEventListener('change', () => applyAuditFiltersAndPagination(true));
    auditFilterUser?.addEventListener('change', () => applyAuditFiltersAndPagination(true));

    auditClearFiltersBtn?.addEventListener('click', () => {
        if (typeof window.closeAuditSearch === 'function') {
            window.closeAuditSearch(true);
        } else {
            if (auditFilterSearch) auditFilterSearch.value = '';
        }
        if (auditFilterAction) auditFilterAction.value = 'all';
        if (auditFilterUser) auditFilterUser.value = 'all';
        if (typeof window.resetAuditShamsiDateRangePicker === 'function') {
            window.resetAuditShamsiDateRangePicker();
        } else {
            auditActiveShamsiDateRange = null;
        }
        syncAllAdminCustomSelects();
        applyAuditFiltersAndPagination(true);
    });

    const auditPaginationControls = document.getElementById('audit-pagination-controls');
    if (auditPaginationControls && !auditPaginationControls._delegated) {
        auditPaginationControls._delegated = true;
        auditPaginationControls.addEventListener('click', (e) => {
            const btn = e.target.closest('.pagination-btn');
            if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;

            const action = btn.getAttribute('data-action');
            const pageStr = btn.getAttribute('data-page');
            const totalItems = filteredAuditLogs.length;
            const totalPages = Math.ceil(totalItems / auditPageSize) || 1;

            if (action === 'prev') {
                if (auditCurrentPage > 1) {
                    auditCurrentPage--;
                    applyAuditFiltersAndPagination(false);
                }
            } else if (action === 'next') {
                if (auditCurrentPage < totalPages) {
                    auditCurrentPage++;
                    applyAuditFiltersAndPagination(false);
                }
            } else if (pageStr) {
                const targetPage = parseInt(pageStr, 10);
                if (!isNaN(targetPage) && targetPage >= 1 && targetPage <= totalPages && targetPage !== auditCurrentPage) {
                    auditCurrentPage = targetPage;
                    applyAuditFiltersAndPagination(false);
                }
            }
        });
    }

    const usersPaginationControls = document.getElementById('users-pagination-controls');
    if (usersPaginationControls && !usersPaginationControls._delegated) {
        usersPaginationControls._delegated = true;
        usersPaginationControls.addEventListener('click', (e) => {
            const btn = e.target.closest('.pagination-btn');
            if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;

            const action = btn.getAttribute('data-action');
            const pageStr = btn.getAttribute('data-page');
            const totalItems = filteredAdminUsers.length;
            const totalPages = Math.ceil(totalItems / adminUsersPageSize) || 1;

            if (action === 'prev') {
                if (adminUsersCurrentPage > 1) {
                    adminUsersCurrentPage--;
                    renderAdminUsersPage();
                }
            } else if (action === 'next') {
                if (adminUsersCurrentPage < totalPages) {
                    adminUsersCurrentPage++;
                    renderAdminUsersPage();
                }
            } else if (pageStr) {
                const targetPage = parseInt(pageStr, 10);
                if (!isNaN(targetPage) && targetPage >= 1 && targetPage <= totalPages && targetPage !== adminUsersCurrentPage) {
                    adminUsersCurrentPage = targetPage;
                    renderAdminUsersPage();
                }
            }
        });
    }

    const auditTbody = document.getElementById('adv-audit-tbody');
    if (auditTbody && !auditTbody._delegated) {
        auditTbody._delegated = true;
        auditTbody.addEventListener('click', async (e) => {
            const copyBtn = e.target.closest('[data-copy-tracking]');
            if (copyBtn) {
                const code = copyBtn.getAttribute('data-copy-tracking');
                if (code) {
                    try {
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            await navigator.clipboard.writeText(code);
                        } else {
                            const temp = document.createElement('textarea');
                            temp.value = code;
                            document.body.appendChild(temp);
                            temp.select();
                            document.execCommand('copy');
                            document.body.removeChild(temp);
                        }
                        showToast('کد رهگیری کپی شد');
                    } catch (err) {
                        showToast('خطا در کپی');
                    }
                }
            }
        });
    }

    function renderAuditTableSkeleton(count = 6) {
        const tbody = document.getElementById('adv-audit-tbody');
        if (!tbody) return;
        let html = '';
        for (let i = 0; i < count; i++) {
            html += `
                <tr class="skeleton-tr" aria-hidden="true">
                    <td><div class="skeleton-shimmer" style="width:24px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:85px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:95px; height:20px; border-radius:10px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:180px; height:16px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:90px; height:16px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:65px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:110px; height:16px; border-radius:4px;"></div></td>
                </tr>
            `;
        }
        tbody.innerHTML = html;
    }

    async function fetchAuditLogs() {
        const tbody = document.getElementById('adv-audit-tbody');
        if (!tbody) return;
        renderAuditTableSkeleton(6);

        try {
            const res = await adminFetch('/api/admin/audit-logs');
            if (res.status === 403) {
                tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--color-danger);">دسترسی به لاگ‌های بازرسی محدود به پشتیبانی سامانه است.</td></tr>';
                return false;
            }
            if (!res.ok) throw new Error('خطا در دریافت لاگ‌ها');

            allAuditLogs = await res.json();
            populateAuditUsersDropdown(allAuditLogs);
            applyAuditFiltersAndPagination(true);
            return true;
        } catch (e) {

            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--color-danger);">خطا: ${escapeHTML(e.message)}</td></tr>`;
            return false;
        }
    }

    function renderAuditTable(logs) {
        const tbody = document.getElementById('adv-audit-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        if (!logs || logs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">هیچ لاگ بازرسی با فیلترهای انتخابی یافت نشد.</td></tr>';
            return;
        }

        const fragment = document.createDocumentFragment();

        logs.forEach(l => {
            const tr = document.createElement('tr');
            const trackingCell = l.target_tracking_code ? `
                <div class="audit-tracking-cell">
                    <code class="audit-tracking-code ltr">${escapeHTML(l.target_tracking_code)}</code>
                    <button type="button" class="btn-mini-copy" data-copy-tracking="${escapeHTML(l.target_tracking_code)}" data-tooltip="کپی کد رهگیری" aria-label="کپی کد رهگیری">
                        <svg viewBox="0 0 52 52" width="13" height="13" fill="currentColor" aria-hidden="true">
                            <path d="M44,2H18c-2.2,0-4,1.8-4,4v2h24c2.2,0,4,1.8,4,4v28h2c2.2,0,4-1.8,4-4V6C48,3.8,46.2,2,44,2z"/>
                            <path d="M38,16c0-2.2-1.8-4-4-4H8c-2.2,0-4,1.8-4,4v30c0,2.2,1.8,4,4,4h26c2.2,0,4-1.8,4-4V16z M20,23 c0,0.6-0.4,1-1,1h-8c-0.6,0-1-0.4-1-1v-2c0-0.6,0.4-1,1-1h8c0.6,0,1,0.4,1,1V23z M28,39c0,0.6-0.4,1-1,1H11c-0.6,0-1-0.4-1-1v-2 c0-0.6,0.4-1,1-1h16c0.6,0,1,0.4,1,1V39z M32,31c0,0.6-0.4,1-1,1H11c-0.6,0-1-0.4-1-1v-2c0-0.6,0.4-1,1-1h20c0.6,0,1,0.4,1,1V31z"/>
                        </svg>
                    </button>
                </div>
            ` : (l.target_report_id ? `<span class="ltr" style="font-family:Tahoma,sans-serif; color:var(--text-muted); font-size:12px;">#${toPersianNum(l.target_report_id)}</span>` : '<span style="color:var(--text-subtle);">-</span>');

            tr.innerHTML = `
                <td>#${toPersianNum(l.id)}</td>
                <td class="ltr" style="text-align:right;">${formatJalaliDateTime(l.created_at, true)}</td>
                <td><strong class="ltr" style="font-family:Tahoma,sans-serif; color:var(--text-main);">${escapeHTML(l.admin_username)}</strong></td>
                <td>${escapeHTML(l.admin_title)}</td>
                <td><span class="badge-action-audit">${escapeHTML(l.action)}</span></td>
                <td>${trackingCell}</td>
                <td class="ltr" style="font-family:monospace; color:var(--text-muted);">${escapeHTML(l.ip_address)}</td>
            `;
            fragment.appendChild(tr);
        });

        tbody.appendChild(fragment);
        tbody._delegated = true;
    }

    function renderSystemStatusSkeleton() {
        const ids = [
            'sys-db-status', 'sys-db-conns', 'sys-db-idle', 'sys-db-inuse',
            'sys-db-tz', 'sys-db-time', 'sys-active-sessions',
            'sys-total-reports', 'sys-unread-reports', 'sys-total-users', 'sys-total-logs'
        ];
        ids.forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.innerHTML = '<span class="skeleton-shimmer" style="display:inline-block; width:54px; height:16px; border-radius:4px; vertical-align:middle;"></span>';
            }
        });
    }

    mountRefreshButton('btn-refresh-system-status', fetchSystemStatus, null);

    async function fetchSystemStatus() {
        renderSystemStatusSkeleton();
        try {
            const res = await adminFetch('/api/admin/system-status');
            if (res.status === 403) return false;
            if (!res.ok) throw new Error('خطا در دریافت وضعیت سامانه');

            const data = await res.json();

            const dbStatusEl = document.getElementById('sys-db-status');
            const dbConnsEl = document.getElementById('sys-db-conns');
            const dbIdleEl = document.getElementById('sys-db-idle');
            const dbInUseEl = document.getElementById('sys-db-inuse');
            const dbTzEl = document.getElementById('sys-db-tz');
            const dbTimeEl = document.getElementById('sys-db-time');
            const activeSessEl = document.getElementById('sys-active-sessions');
            const totalRepEl = document.getElementById('sys-total-reports');
            const unreadRepEl = document.getElementById('sys-unread-reports');
            const totalUsersEl = document.getElementById('sys-total-users');
            const totalLogsEl = document.getElementById('sys-total-logs');

            if (dbStatusEl) dbStatusEl.textContent = data.db_status;
            if (dbConnsEl) dbConnsEl.textContent = toPersianNum(data.db_open_conns);
            if (dbIdleEl) dbIdleEl.textContent = toPersianNum(data.db_idle_conns);
            if (dbInUseEl) dbInUseEl.textContent = toPersianNum(data.db_in_use_conns);
            if (dbTzEl) dbTzEl.textContent = data.db_timezone || 'Asia/Tehran';
            if (dbTimeEl) dbTimeEl.textContent = formatJalaliDateTime(data.db_time, true);
            if (activeSessEl) activeSessEl.textContent = toPersianNum(data.active_sessions);
            if (totalRepEl) totalRepEl.textContent = toPersianNum(data.total_reports);
            if (unreadRepEl) unreadRepEl.textContent = toPersianNum(data.unread_reports);
            if (totalUsersEl) totalUsersEl.textContent = toPersianNum(data.total_users);
            if (totalLogsEl) totalLogsEl.textContent = toPersianNum(data.total_audit_logs);

            showToast('وضعیت سلامت سامانه بروزرسانی شد');
            return true;
        } catch (e) {
            const ids = [
                'sys-db-status', 'sys-db-conns', 'sys-db-idle', 'sys-db-inuse',
                'sys-db-tz', 'sys-db-time', 'sys-active-sessions',
                'sys-total-reports', 'sys-unread-reports', 'sys-total-users', 'sys-total-logs'
            ];
            ids.forEach(id => {
                const el = document.getElementById(id);
                if (el && el.querySelector('.skeleton-shimmer')) el.textContent = '---';
            });
            showToast('خطا در دریافت تله‌متری سیستم');
            return false;
        }
    }

    mountRefreshButton('btn-refresh-active-sessions', fetchActiveSessions);

    let allActiveSessions = [];

    function renderSessionsTableSkeleton(count = 5) {
        const tbody = document.getElementById('adv-sessions-tbody');
        if (!tbody) return;
        let html = '';
        for (let i = 0; i < count; i++) {
            html += `
                <tr class="skeleton-tr" aria-hidden="true">
                    <td><div class="skeleton-shimmer" style="width:24px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:80px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:110px; height:18px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:75px; height:20px; border-radius:10px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:85px; height:16px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:90px; height:16px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:105px; height:16px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:105px; height:16px; border-radius:4px;"></div></td>
                    <td><div class="skeleton-shimmer" style="width:70px; height:26px; border-radius:6px;"></div></td>
                </tr>
            `;
        }
        tbody.innerHTML = html;
    }

    async function fetchActiveSessions() {
        const tbody = document.getElementById('adv-sessions-tbody');
        if (!tbody) return;
        renderSessionsTableSkeleton(5);

        try {
            const res = await adminFetch('/api/admin/sessions');
            if (res.status === 403) {
                tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:20px; color:var(--color-danger);">دسترسی به اطلاعات نشست‌ها محدود به پشتیبانی سامانه است.</td></tr>';
                return false;
            }
            if (!res.ok) throw new Error('خطا در دریافت نشست‌های فعال');

            allActiveSessions = await res.json();
            renderSessionsTable(allActiveSessions);

            const totalEl = document.getElementById('adv-sess-total');
            const superEl = document.getElementById('adv-sess-super');
            const ipsEl = document.getElementById('adv-sess-ips');

            if (totalEl) totalEl.textContent = toPersianNum(allActiveSessions.length);
            if (superEl) superEl.textContent = toPersianNum(allActiveSessions.filter(s => s.is_superuser).length);
            const uniqueIPs = new Set(allActiveSessions.map(s => s.ip)).size;
            if (ipsEl) ipsEl.textContent = toPersianNum(uniqueIPs);

            showToast('لیست نشست‌های فعال بروزرسانی شد');
            return true;
        } catch (e) {

            tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:20px; color:var(--color-danger);">خطا: ${escapeHTML(e.message)}</td></tr>`;
            return false;
        }
    }

    function renderSessionsTable(sessions) {
        const tbody = document.getElementById('adv-sessions-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';

        if (!sessions || sessions.length === 0) {
            tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:20px; color:var(--text-muted);">هیچ نشست فعالی در حافظه سرور یافت نشد.</td></tr>';
            return;
        }

        const fragment = document.createDocumentFragment();

        sessions.forEach(s => {
            const tr = document.createElement('tr');
            const isSelf = currentAdmin && currentAdmin.username === s.username;

            const ttlMinutes = Math.floor(s.ttl_seconds / 60);
            const ttlSecs = s.ttl_seconds % 60;
            const ttlDisplay = `${toPersianNum(ttlMinutes)} دقیقه و ${toPersianNum(ttlSecs)} ثانیه`;

            const uaSummary = parseUserAgent(s.user_agent);

            tr.innerHTML = `
                <td>
                    <span class="badge" style="font-family:monospace; background:rgba(15,23,42,0.8); border:1px solid var(--border-subtle); color:#38bdf8;">
                        ${escapeHTML(s.session_id)}
                    </span>
                    ${isSelf ? '<div style="margin-top:4px;"><span class="badge badge-read">نشست فعلی شما</span></div>' : ''}
                </td>
                <td>
                    <strong style="color:var(--text-main); font-weight:600;">${escapeHTML(s.full_name || s.username)}</strong>
                    <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${escapeHTML(s.role_title || '-')}</div>
                </td>
                <td>
                    <span class="ltr" style="font-family:Tahoma,sans-serif; color:var(--text-muted);">${escapeHTML(s.username)}</span>
                    <div style="margin-top:3px;">
                        ${s.is_superuser ? '<span class="badge-super">پشتیبانی سامانه</span>' : '<span class="badge-standard">کارشناس</span>'}
                    </div>
                </td>
                <td>
                    <span class="ltr" style="font-family:monospace; color:#86efac; font-weight:600;">${escapeHTML(s.ip)}</span>
                </td>
                <td style="max-width: 240px;">
                    <div style="font-size:12.5px; color:#e2e8f0; font-weight:500;">${escapeHTML(uaSummary.client)}</div>
                    <div class="ltr" style="font-size:11px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:230px;" data-tooltip="${escapeHTML(s.user_agent)}">
                        ${escapeHTML(s.user_agent)}
                    </div>
                </td>
                <td class="ltr" style="text-align:right; font-size:12px;">
                    ${formatJalaliDateTime(s.created_at, true)}
                </td>
                <td class="ltr" style="text-align:right; font-size:12px;">
                    ${formatJalaliDateTime(s.last_active, true)}
                </td>
                <td>
                    <span class="badge" style="background:rgba(245,158,11,0.15); color:#fbbf24; border:1px solid rgba(245,158,11,0.3); font-weight:600; display:inline-flex; align-items:center; gap:4px;">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                        ${ttlDisplay}
                    </span>
                </td>
                <td>
                    ${isSelf ? `
                        <span style="font-size:12px; color:var(--text-muted);">غیرقابل لغو</span>
                    ` : `
                        <button type="button" class="btn-action btn-danger" data-action="terminate-session" data-token="${escapeHTML(s.token)}" data-user="${escapeHTML(s.username)}" style="font-size:12px; padding:5px 10px;">
                            خاتمه نشست
                        </button>
                    `}
                </td>
            `;

            fragment.appendChild(tr);
        });

        tbody.appendChild(fragment);

        if (!tbody._delegated) {
            tbody._delegated = true;
            tbody.addEventListener('click', (e) => {
                const b = e.target.closest('button[data-action="terminate-session"]');
                if (!b) return;
                const token = b.getAttribute('data-token');
                const username = b.getAttribute('data-user');
                terminateSession(token, username, b);
            });
        }
    }

    async function terminateSession(token, username, buttonEl = null) {
        const confirmed = await showConfirmDialog({
            title: 'قطع دسترسی و خاتمه فوری نشست',
            description: `آیا از قطع دسترسی و خاتمه فوری نشست کاربر «${username}» اطمینان دارید؟ نشست کاربر بلافاصله باطل شده و از سامانه خارج می‌گردد.`,
            confirmText: 'بله، خاتمه نشست',
            cancelText: 'انصراف',
            variant: 'danger',
            iconType: 'shield-alert'
        });
        if (!confirmed) {
            return;
        }

        window.AdminActionButton?.setLoading(buttonEl, true);
        try {
            const res = await adminFetch('/api/admin/sessions/terminate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: token })
            });

            if (res.ok) {
                showToast(`نشست کاربر "${username}" با موفقیت قطع و لغو گردید`);
                fetchActiveSessions();
            } else {
                const err = await res.text();
                showToast(`خطا: ${err}`);
            }
        } catch (e) {
            showToast('خطای ارتباط با سرور.');
        } finally {
            window.AdminActionButton?.setLoading(buttonEl, false);
        }
    }

    function parseUserAgent(ua) {
        if (!ua) return { client: 'نامشخص' };
        let browser = 'مرورگر ناشناس';
        let os = 'سیستم‌عامل ناشناس';

        if (ua.includes('Windows NT 10.0')) os = 'ویندوز ۱۰ / ۱۱';
        else if (ua.includes('Windows')) os = 'ویندوز';
        else if (ua.includes('Linux')) os = 'لینوکس';
        else if (ua.includes('Macintosh') || ua.includes('Mac OS')) os = 'macOS';
        else if (ua.includes('Android')) os = 'اندروید';
        else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';

        if (ua.includes('Edg/')) browser = 'Microsoft Edge';
        else if (ua.includes('Chrome/') && !ua.includes('Edg/')) browser = 'Google Chrome';
        else if (ua.includes('Firefox/')) browser = 'Mozilla Firefox';
        else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Apple Safari';

        return { client: `${browser} روی ${os}` };
    }

    let allNotifications = [];
    let previousNotifUnreadCount = -1;
    const btnNotifBell = document.getElementById('btnNotifBell');
    const notifDropdown = document.getElementById('notifDropdown');
    const notifBadgeCount = document.getElementById('notifBadgeCount');
    const notifUnreadTag = document.getElementById('notifUnreadTag');
    const notifListContainer = document.getElementById('notifListContainer');
    const btnMarkAllNotifsRead = document.getElementById('btnMarkAllNotifsRead');

    async function fetchNotifications() {
        if (!dashboardSection || dashboardSection.style.display === 'none' || dashboardSection.classList.contains('d-none') || !currentAdmin) return false;

        try {
            const res = await adminFetch('/api/admin/notifications');
            if (res.status === 401) {
                forceLogoutOnConnectionDrop();
                return false;
            }
            if (!res.ok) return false;

            const data = await res.json();
            allNotifications = data.notifications || [];
            const unreadCount = data.unread_count || 0;

            if (notifBadgeCount) {
                if (unreadCount > 0) {
                    notifBadgeCount.textContent = toPersianNum(unreadCount);
                    notifBadgeCount.classList.remove('d-none');
                } else {
                    notifBadgeCount.textContent = '۰';
                    notifBadgeCount.classList.add('d-none');
                }
            }

            if (notifUnreadTag) {
                notifUnreadTag.textContent = `${toPersianNum(unreadCount)} جدید`;
            }

            if (previousNotifUnreadCount !== -1 && unreadCount > previousNotifUnreadCount) {
                if (btnNotifBell) {
                    btnNotifBell.classList.remove('bell-shake');
                    void btnNotifBell.offsetWidth;
                    btnNotifBell.classList.add('bell-shake');
                }
                fetchReports(true, false).catch(err => { console.error('Reports refresh failed:', err); });
            }
            previousNotifUnreadCount = unreadCount;

            if (notifDropdown && notifDropdown.style.display === 'block') {
                renderNotificationsList(allNotifications);
            }
            return true;
        } catch (e) {
            console.error('Failed to fetch notifications', e);
            return false;
        }
    }

    function renderNotificationsList(notifs) {
        if (!notifListContainer) return;
        notifListContainer.innerHTML = '';

        if (!notifs || notifs.length === 0) {
            notifListContainer.innerHTML = `
                <div class="notif-empty-state">
                    <div class="notif-empty-icon">
                        <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                            <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                        </svg>
                    </div>
                    <div class="notif-empty-text">هیچ اعلانی در سیستم ثبت نشده است.</div>
                </div>
            `;
            return;
        }

        if (notifListContainer && !notifListContainer._perfDelegated) {
            notifListContainer._perfDelegated = true;
            notifListContainer.addEventListener('click', async (e) => {
                const item = e.target.closest('.notif-item');
                if (!item) return;

                const notifId = parseInt(item.getAttribute('data-id'), 10);
                const targetReportId = item.getAttribute('data-report-id');
                const isUnread = item.classList.contains('unread');

                if (isUnread && !isNaN(notifId)) {
                    try {
                        await adminFetch('/api/admin/notifications/mark-read', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ id: notifId })
                        });
                        item.classList.remove('unread');
                        item.querySelector('.notif-dot-unread')?.remove();
                        const nObj = allNotifications.find(n => n.id === notifId);
                        if (nObj) nObj.is_read = true;
                        fetchNotifications();
                    } catch (err) { }
                }

                if (notifDropdown) {
                    notifDropdown.style.display = 'none';
                    notifDropdown.classList.remove('is-open');
                }

                if (targetReportId) {
                    const repIdNum = parseInt(targetReportId, 10);
                    if (!isNaN(repIdNum)) {
                        switchMainTab('reports');
                        viewReport(repIdNum);
                    }
                }
            });
        }

        const fragment = document.createDocumentFragment();

        notifs.forEach(n => {
            const item = document.createElement('div');
            item.className = `notif-item ${!n.is_read ? 'unread' : ''}`;
            item.setAttribute('data-id', n.id);
            if (n.target_report_id) {
                item.setAttribute('data-report-id', n.target_report_id);
            }

            const isReply = n.notif_type === 'new_reply';
            const isForward = n.notif_type === 'report_forwarded';
            const isRegionalResponse = n.notif_type === 'regional_response';
            let iconHTML = '';
            if (isRegionalResponse) {
                iconHTML = `
                    <div class="notif-icon-box notif-icon-regional" style="background: rgba(99, 102, 241, 0.15); color: #818cf8;">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                            <circle cx="9" cy="7" r="4"></circle>
                            <polyline points="16 11 18 13 22 9"></polyline>
                        </svg>
                    </div>
                `;
            } else if (isForward) {
                iconHTML = `
                    <div class="notif-icon-box notif-icon-forward" style="background: rgba(14, 165, 233, 0.15); color: #38bdf8;">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
                            <polyline points="16 6 12 2 8 6"></polyline>
                            <line x1="12" y1="2" x2="12" y2="15"></line>
                        </svg>
                    </div>
                `;
            } else if (isReply) {
                iconHTML = `
                    <div class="notif-icon-box notif-icon-reply">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                        </svg>
                    </div>
                `;
            } else {
                iconHTML = `
                    <div class="notif-icon-box notif-icon-report">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                            <polyline points="14 2 14 8 20 8"></polyline>
                        </svg>
                    </div>
                `;
            }

            item.innerHTML = `
                ${iconHTML}
                <div class="notif-content">
                    <div class="notif-item-header">
                        <div class="notif-item-title">${escapeHTML(n.title)}</div>
                        ${!n.is_read ? '<span class="notif-dot-unread" data-tooltip="خوانده‌نشده"></span>' : ''}
                    </div>
                    <div class="notif-item-msg">${escapeHTML(n.message)}</div>
                    <div class="notif-item-meta">
                        <span>${formatJalaliDateTime(n.created_at, true)}</span>
                        ${n.target_tracking_code ? `<span class="ltr font-mono" style="color: #38bdf8;">${escapeHTML(n.target_tracking_code)}</span>` : ''}
                    </div>
                </div>
            `;

            fragment.appendChild(item);
        });

        notifListContainer.appendChild(fragment);
    }

    if (btnNotifBell) {
        btnNotifBell.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!notifDropdown) return;
            const isShown = notifDropdown.style.display === 'block';
            if (isShown) {
                notifDropdown.style.display = 'none';
                notifDropdown.classList.remove('is-open');
            } else {
                notifDropdown.style.display = 'block';
                notifDropdown.classList.add('is-open');
                renderNotificationsList(allNotifications);
                fetchNotifications();
            }
        });
    }

    document.addEventListener('click', (e) => {
        if (notifDropdown && notifDropdown.style.display === 'block') {
            if (!notifDropdown.contains(e.target) && !btnNotifBell.contains(e.target)) {
                notifDropdown.style.display = 'none';
                notifDropdown.classList.remove('is-open');
            }
        }
    });

    const btnUserMenu = document.getElementById('btnUserMenu');
    const userMenuDropdown = document.getElementById('userMenuDropdown');

    if (btnUserMenu && userMenuDropdown) {
        btnUserMenu.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = userMenuDropdown.style.display === 'block';
            if (isOpen) {
                userMenuDropdown.style.display = 'none';
                btnUserMenu.classList.remove('is-active');
            } else {
                userMenuDropdown.style.display = 'block';
                btnUserMenu.classList.add('is-active');
                if (notifDropdown) {
                    notifDropdown.style.display = 'none';
                    notifDropdown.classList.remove('is-open');
                }
            }
        });

        document.addEventListener('click', (e) => {
            if (userMenuDropdown.style.display === 'block') {
                if (!userMenuDropdown.contains(e.target) && !btnUserMenu.contains(e.target)) {
                    userMenuDropdown.style.display = 'none';
                    btnUserMenu.classList.remove('is-active');
                }
            }
        });

        userMenuDropdown.querySelectorAll('.user-menu-item').forEach(item => {
            item.addEventListener('click', () => {
                userMenuDropdown.style.display = 'none';
                btnUserMenu.classList.remove('is-active');
            });
        });
    }

    mountRefreshButton('btn-refresh-notifications', fetchNotifications);

    if (btnMarkAllNotifsRead) {
        btnMarkAllNotifsRead.addEventListener('click', async (e) => {
            e.stopPropagation();
            window.AdminActionButton?.setLoading(btnMarkAllNotifsRead, true);
            try {
                const res = await adminFetch('/api/admin/notifications/mark-all-read', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' }
                });
                if (res.ok) {
                    showToast('تمامی اعلان‌ها خوانده شدند');
                    await fetchNotifications();
                }
            } catch (e) {
                showToast('خطا در علامت‌گذاری اعلان‌ها');
            } finally {
                window.AdminActionButton?.setLoading(btnMarkAllNotifsRead, false);
            }
        });
    }

    let cachedForwardingRecipients = null;
    let selectedRecipientUsernames = new Set();
    let currentForwardReportId = null;

    const modalForward = document.getElementById('modal-forward-report');
    const btnCloseForward = document.getElementById('btn-close-forward-modal');
    const btnCancelForward = document.getElementById('btn-cancel-forward');
    const formForward = document.getElementById('form-forward-report');
    const forwardSearchInput = document.getElementById('forward-search-input');
    const btnSelectAllRecipients = document.getElementById('btn-select-all-recipients');
    const btnDeselectAllRecipients = document.getElementById('btn-deselect-all-recipients');
    const forwardSelectedCount = document.getElementById('forward-selected-count');
    const forwardRecipientsContainer = document.getElementById('forward-recipients-container');
    const forwardStatusMsg = document.getElementById('forward-status-msg');
    const forwardModalTrackingCode = document.getElementById('forward-modal-tracking-code');

    function closeForwardModal() {
        if (modalForward) modalForward.style.display = 'none';
        selectedRecipientUsernames.clear();
        currentForwardReportId = null;
        if (forwardSearchInput) forwardSearchInput.value = '';
        if (forwardStatusMsg) forwardStatusMsg.style.display = 'none';
    }

    btnCloseForward?.addEventListener('click', closeForwardModal);
    btnCancelForward?.addEventListener('click', closeForwardModal);
    modalForward?.addEventListener('click', (e) => {
        if (e.target === modalForward) closeForwardModal();
    });

    async function fetchForwardingRecipients() {
        try {
            const res = await adminFetch('/api/admin/forwarding-recipients');
            if (res.ok) {
                cachedForwardingRecipients = await res.json();
                return cachedForwardingRecipients;
            }
        } catch (e) {
            console.error('Failed to fetch forwarding recipients:', e);
        }
        return [];
    }

    function updateSelectedRecipientsCounter() {
        if (forwardSelectedCount) {
            forwardSelectedCount.textContent = toPersianNum(selectedRecipientUsernames.size);
        }
    }

    function renderRecipientList(searchTerm = '') {
        if (!forwardRecipientsContainer) return;
        forwardRecipientsContainer.innerHTML = '';

        if (!cachedForwardingRecipients || cachedForwardingRecipients.length === 0) {
            forwardRecipientsContainer.innerHTML = `
                <div style="text-align:center; padding:25px; color:var(--text-muted); font-size:13px;">
                    هیچ کارشناس واجد شرایطی جهت ارجاع خبر در سامانه تعریف نشده است.
                </div>
            `;
            return;
        }

        const normSearch = normalizePersianForSearch(searchTerm.trim());
        const filtered = cachedForwardingRecipients.filter(u => {
            if (!normSearch) return true;
            const normName = normalizePersianForSearch(u.full_name || '');
            const normTitle = normalizePersianForSearch(u.role_title || '');
            return normName.includes(normSearch) || normTitle.includes(normSearch);
        });

        if (filtered.length === 0) {
            forwardRecipientsContainer.innerHTML = `
                <div style="text-align:center; padding:20px; color:var(--text-muted); font-size:13px;">
                    کارشناسی با مشخصات جستجو شده یافت نشد.
                </div>
            `;
            return;
        }

        const fragment = document.createDocumentFragment();

        filtered.forEach(u => {
            const item = document.createElement('label');
            const isChecked = selectedRecipientUsernames.has(u.username);
            item.className = `forward-recipient-item ${isChecked ? 'selected' : ''}`;
            item.style.display = 'flex';
            item.style.alignItems = 'center';
            item.style.justifyContent = 'space-between';
            item.style.padding = '10px 14px';
            item.style.margin = '4px 0';
            item.style.borderRadius = 'var(--radius-md, 8px)';
            item.style.border = '1px solid var(--border-subtle, rgba(255,255,255,0.08))';
            item.style.background = isChecked ? 'rgba(56, 189, 248, 0.12)' : 'rgba(255,255,255,0.02)';
            item.style.cursor = 'pointer';
            item.style.transition = 'all 0.15s ease';

            const isEdareKol = u.role === 'edare_kol';
            const badgeLabel = isEdareKol ? 'اداره کل' : 'نواحی و مناطق';
            const badgeStyle = isEdareKol
                ? 'font-size: 11px; padding: 2px 8px; border-radius: 10px; background: rgba(99, 102, 241, 0.15); color: #a5b4fc; border: 1px solid rgba(165, 180, 252, 0.32);'
                : 'font-size: 11px; padding: 2px 8px; border-radius: 10px; background: rgba(14, 165, 233, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3);';

            item.innerHTML = `
                <div style="display: flex; align-items: center; gap: 12px;">
                    <input type="checkbox" class="recipient-checkbox" value="${escapeHTML(u.username)}" ${isChecked ? 'checked' : ''} style="width: 17px; height: 17px; accent-color: var(--color-primary, #0ea5e9); cursor: pointer;">
                    <div>
                        <div class="recipient-fullname" style="font-weight: 600; font-size: 13.5px; color: var(--text-main);">
                            ${escapeHTML(u.full_name || 'کارشناس حراست')}
                        </div>
                        <div class="recipient-roletitle" style="font-size: 11.5px; color: var(--text-muted); margin-top: 2px;">
                            ${escapeHTML(u.role_title || (isEdareKol ? 'اداره کل' : 'ناحیه / منطقه'))}
                        </div>
                    </div>
                </div>
                <span class="badge-regional-pill" style="${badgeStyle}">
                    ${badgeLabel}
                </span>
            `;

            const cb = item.querySelector('.recipient-checkbox');
            cb.addEventListener('change', (e) => {
                if (cb.checked) {
                    selectedRecipientUsernames.add(u.username);
                    item.classList.add('selected');
                    item.style.background = 'rgba(56, 189, 248, 0.12)';
                } else {
                    selectedRecipientUsernames.delete(u.username);
                    item.classList.remove('selected');
                    item.style.background = 'rgba(255,255,255,0.02)';
                }
                updateSelectedRecipientsCounter();
            });

            fragment.appendChild(item);
        });

        forwardRecipientsContainer.appendChild(fragment);
    }

    forwardSearchInput?.addEventListener('input', () => {
        renderRecipientList(forwardSearchInput.value);
    });

    btnSelectAllRecipients?.addEventListener('click', () => {
        if (!cachedForwardingRecipients) return;
        const normSearch = normalizePersianForSearch(forwardSearchInput ? forwardSearchInput.value.trim() : '');
        cachedForwardingRecipients.forEach(u => {
            if (!normSearch) {
                selectedRecipientUsernames.add(u.username);
            } else {
                const normName = normalizePersianForSearch(u.full_name || '');
                const normTitle = normalizePersianForSearch(u.role_title || '');
                if (normName.includes(normSearch) || normTitle.includes(normSearch)) {
                    selectedRecipientUsernames.add(u.username);
                }
            }
        });
        renderRecipientList(forwardSearchInput ? forwardSearchInput.value : '');
        updateSelectedRecipientsCounter();
    });

    btnDeselectAllRecipients?.addEventListener('click', () => {
        selectedRecipientUsernames.clear();
        renderRecipientList(forwardSearchInput ? forwardSearchInput.value : '');
        updateSelectedRecipientsCounter();
    });

    function renderRecipientListSkeleton(count = 4) {
        if (!forwardRecipientsContainer) return;
        let html = '';
        for (let i = 0; i < count; i++) {
            html += `
                <div class="recipient-select-item" style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-bottom:1px solid rgba(255,255,255,0.05); pointer-events:none;">
                    <div style="display:flex; align-items:center; gap:10px;">
                        <div class="skeleton-shimmer" style="width:16px; height:16px; border-radius:4px;"></div>
                        <div style="display:flex; flex-direction:column; gap:6px;">
                            <div class="skeleton-shimmer" style="width:120px; height:14px; border-radius:4px;"></div>
                            <div class="skeleton-shimmer" style="width:80px; height:11px; border-radius:4px;"></div>
                        </div>
                    </div>
                    <div class="skeleton-shimmer" style="width:75px; height:20px; border-radius:10px;"></div>
                </div>
            `;
        }
        forwardRecipientsContainer.innerHTML = html;
    }

    async function openForwardModal(reportId, trackingCode) {
        currentForwardReportId = reportId;
        selectedRecipientUsernames.clear();
        updateSelectedRecipientsCounter();

        if (forwardModalTrackingCode) {
            forwardModalTrackingCode.textContent = trackingCode || `#${reportId}`;
        }
        if (forwardStatusMsg) forwardStatusMsg.style.display = 'none';
        if (forwardSearchInput) forwardSearchInput.value = '';

        if (modalForward) {

            const card = modalForward.querySelector('.modal-card') || modalForward;
            promoteTemporarily(card, 'transform, opacity', 250);
            modalForward.style.display = 'flex';
        }

        if (!cachedForwardingRecipients) {
            renderRecipientListSkeleton(4);
        }

        await fetchForwardingRecipients();
        renderRecipientList();
    }

    formForward?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!currentForwardReportId) return;

        if (selectedRecipientUsernames.size === 0) {
            if (forwardStatusMsg) {
                forwardStatusMsg.textContent = 'لطفاً حداقل یک کارشناس از نواحی و مناطق را برای ارجاع خبر انتخاب فرمایید.';
                forwardStatusMsg.className = 'response-box text-danger';
                forwardStatusMsg.style.display = 'block';
            } else {
                showToast('لطفاً حداقل یک کارشناس را انتخاب فرمایید', 3000, 'error');
            }
            return;
        }

        const submitBtn = document.getElementById('btn-submit-forward');
        const btnText = submitBtn?.querySelector('.btn-text');
        const btnSpinner = submitBtn?.querySelector('.btn-spinner');

        if (submitBtn) submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'در حال ثبت ارجاع...';
        if (btnSpinner) btnSpinner.classList.remove('d-none');
        if (forwardStatusMsg) forwardStatusMsg.style.display = 'none';

        try {
            const res = await adminFetch('/api/admin/report/forward', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    report_id: currentForwardReportId,
                    recipient_usernames: Array.from(selectedRecipientUsernames)
                })
            });

            if (res.ok) {
                const count = selectedRecipientUsernames.size;
                showToast(`خبر با موفقیت به ${toPersianNum(count)} کارشناس ارجاع داده شد`, 3000, 'success');
                closeForwardModal();
            } else {
                const err = await res.text();
                if (forwardStatusMsg) {
                    forwardStatusMsg.textContent = err || 'خطا در ارجاع خبر.';
                    forwardStatusMsg.className = 'response-box text-danger';
                    forwardStatusMsg.style.display = 'block';
                } else {
                    showToast(err || 'خطا در ارجاع خبر', 3500, 'error');
                }
            }
        } catch (err) {
            if (forwardStatusMsg) {
                forwardStatusMsg.textContent = 'خطای ارتباط با سرور.';
                forwardStatusMsg.className = 'response-box text-danger';
                forwardStatusMsg.style.display = 'block';
            } else {
                showToast('خطای ارتباط با سرور', 3500, 'error');
            }
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            if (btnText) btnText.textContent = 'تایید و ارجاع خبر';
            if (btnSpinner) btnSpinner.classList.add('d-none');
        }
    });

    const modalHistory = document.getElementById('modal-forward-history');
    const btnCloseHistory = document.getElementById('btn-close-history-modal');
    const btnCloseHistoryFooter = document.getElementById('btn-close-history-footer');
    const historyModalTrackingCode = document.getElementById('history-modal-tracking-code');
    const forwardHistoryBody = document.getElementById('forward-history-body');

    function closeHistoryModal() {
        if (modalHistory) modalHistory.style.display = 'none';
        if (forwardHistoryBody) forwardHistoryBody.innerHTML = '';
    }

    btnCloseHistory?.addEventListener('click', closeHistoryModal);
    btnCloseHistoryFooter?.addEventListener('click', closeHistoryModal);
    modalHistory?.addEventListener('click', (e) => {
        if (e.target === modalHistory) closeHistoryModal();
    });

    function renderForwardHistorySkeleton() {
        if (!forwardHistoryBody) return;
        forwardHistoryBody.innerHTML = `
            <div class="skeleton-flowchart-container" aria-hidden="true">
                <div class="skeleton-flowchart-node">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div class="skeleton-shimmer" style="width: 120px; height: 18px; border-radius: 6px;"></div>
                        <div class="skeleton-shimmer" style="width: 70px; height: 20px; border-radius: 10px;"></div>
                    </div>
                    <div class="skeleton-shimmer" style="width: 80%; height: 14px; border-radius: 4px;"></div>
                    <div class="skeleton-shimmer" style="width: 50%; height: 13px; border-radius: 4px;"></div>
                </div>
                <div class="skeleton-flowchart-connector"></div>
                <div class="skeleton-flowchart-node">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div class="skeleton-shimmer" style="width: 130px; height: 18px; border-radius: 6px;"></div>
                        <div class="skeleton-shimmer" style="width: 75px; height: 20px; border-radius: 10px;"></div>
                    </div>
                    <div class="skeleton-shimmer" style="width: 85%; height: 14px; border-radius: 4px;"></div>
                    <div class="skeleton-shimmer" style="width: 60%; height: 13px; border-radius: 4px;"></div>
                </div>
            </div>
        `;
    }

    async function openForwardHistoryModal(reportId, trackingCode) {
        if (historyModalTrackingCode) {
            historyModalTrackingCode.textContent = trackingCode || `#${reportId}`;
        }
        if (modalHistory) modalHistory.style.display = 'flex';

        renderForwardHistorySkeleton();

        try {
            const res = await adminFetch(`/api/admin/report/forward-history?id=${reportId}`);
            if (!res.ok) {
                const err = await res.text();
                if (forwardHistoryBody) {
                    forwardHistoryBody.innerHTML = `
                        <div class="flow-empty-state" style="text-align:center; padding:35px; color:var(--color-danger, #ef4444);">
                            خطا در دریافت تاریخچه: ${escapeHTML(err)}
                        </div>
                    `;
                }
                return;
            }

            const historyList = await res.json();
            renderForwardHistoryFlowchart(historyList);
        } catch (e) {
            console.error('Failed to load or render forward history:', e);
            if (forwardHistoryBody) {
                forwardHistoryBody.innerHTML = `
                    <div class="flow-empty-state" style="text-align:center; padding:35px; color:var(--color-danger, #ef4444);">
                        خطا در پردازش تاریخچه ارجاع: ${escapeHTML(e.message || 'خطای ناشناخته')}
                    </div>
                `;
            }
        }
    }

    function renderForwardHistoryFlowchart(items) {
        if (!forwardHistoryBody) return;
        forwardHistoryBody.innerHTML = '';

        if (!items || items.length === 0) {
            forwardHistoryBody.innerHTML = `
                <div class="flow-empty-state" style="text-align:center; padding:45px 20px; color:var(--text-muted);">
                    <div style="width:54px; height:54px; border-radius:50%; background:rgba(255,255,255,0.04); display:flex; align-items:center; justify-content:center; margin:0 auto 12px; color:var(--text-muted);">
                        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6">
                            <circle cx="12" cy="12" r="10"></circle>
                            <polyline points="12 6 12 12 16 14"></polyline>
                        </svg>
                    </div>
                    <div style="font-weight:600; font-size:14.5px; color:var(--text-main); margin-bottom:6px;">تاکنون ارجاعی برای این پرونده ثبت نگردیده است</div>
                    <div style="font-size:12.5px;">گزارش در کارتابل اداره کل بررسی و در صورت نیاز به کارشناسان نواحی و مناطق ارجاع خواهد شد.</div>
                </div>
            `;
            return;
        }

        const groups = [];
        items.forEach(item => {
            const fwdAt = item.forwarded_at || '';
            const key = `${item.forwarded_by}_${fwdAt.length >= 16 ? fwdAt.substring(0, 16) : fwdAt}`;
            let group = groups.find(g => g.key === key);
            if (!group) {

                let resolvedForwarderName = item.forwarder_name || item.forwarded_by_name;
                if (!resolvedForwarderName || resolvedForwarderName === item.forwarded_by) {
                    const matchUser = (typeof allAdminUsers !== 'undefined' && Array.isArray(allAdminUsers)) ? allAdminUsers.find(u => u.username === item.forwarded_by) : null;
                    if (matchUser && matchUser.full_name) {
                        resolvedForwarderName = matchUser.full_name;
                    } else if (item.forwarder_title || item.forwarded_by_title) {
                        resolvedForwarderName = item.forwarder_title || item.forwarded_by_title;
                    } else {
                        resolvedForwarderName = 'کارشناس اداره کل';
                    }
                }

                group = {
                    key: key,
                    forwarder_name: resolvedForwarderName,
                    forwarder_title: item.forwarder_title || item.forwarded_by_title || 'اداره کل حراست',
                    forwarded_at: item.forwarded_at,
                    recipients: []
                };
                groups.push(group);
            }
            group.recipients.push(item);
        });

        const container = document.createElement('div');
        container.className = 'flowchart-wrapper';

        groups.forEach((group, idx) => {
            const groupCard = document.createElement('div');
            groupCard.className = 'flow-group-card';
            if (idx > 0) {
                groupCard.style.marginTop = '28px';
                groupCard.style.borderTop = '1px dashed var(--border-subtle, rgba(255,255,255,0.12))';
                groupCard.style.paddingTop = '24px';
            }

            const forwardDateFa = formatJalaliDateTime(group.forwarded_at, true);

            const sourceHtml = `
                <div class="flow-node-source-container">
                    <div class="flow-node flow-node-source">
                        <div class="flow-node-header">
                            <div class="flow-node-badge-role">ارجاع دهنده</div>
                        </div>
                        <div class="flow-node-body">
                            <div class="flow-node-icon-box source-icon">
                                <svg viewBox="0 0 32 32" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <circle cx="16" cy="16" r="15" fill="rgba(56, 189, 248, 0.14)" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></circle>
                                    <circle cx="16" cy="14.695" r="4.565" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8"></circle>
                                    <path d="M16 31a14.928 14.928 0 0 0 9.4-3.323 9.773 9.773 0 0 0-18.808 0A14.928 14.928 0 0 0 16 31Z" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.8"></path>
                                </svg>
                            </div>
                            <div class="flow-node-details">
                                <div class="flow-person-name">${escapeHTML(group.forwarder_name)}</div>
                                <div class="flow-person-title">${escapeHTML(group.forwarder_title)}</div>
                            </div>
                        </div>
                        <div class="flow-node-footer">
                            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="12" cy="12" r="10"></circle>
                                <polyline points="12 6 12 12 16 14"></polyline>
                            </svg>
                            <span>تاریخ و ساعت ارجاع: <strong class="font-tahoma ltr">${forwardDateFa}</strong></span>
                        </div>
                    </div>
                </div>
            `;

            const gradId = `flowArrowGrad_${idx}`;
            const connectorHtml = `
                <div class="flow-connector-wrapper">
                    <div class="flow-connector-arrow">
                        <svg viewBox="0 0 24 36" width="24" height="36" fill="none" class="flow-unified-arrow" aria-hidden="true">
                            <defs>
                                <linearGradient id="${gradId}" x1="12" y1="0" x2="12" y2="34" gradientUnits="userSpaceOnUse">
                                    <stop offset="0%" stop-color="#818cf8" stop-opacity="0.9"/>
                                    <stop offset="55%" stop-color="#38bdf8" stop-opacity="0.95"/>
                                    <stop offset="100%" stop-color="#06b6d4" stop-opacity="1"/>
                                </linearGradient>
                            </defs>
                            <path d="M 12 0 V 32 M 5.5 25.5 L 12 32 L 18.5 25.5" stroke="url(#${gradId})" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
                        </svg>
                    </div>
                    <div class="flow-connector-label">ارجاع به ${toPersianNum(group.recipients.length)} کارشناس</div>
                </div>
            `;

            let destinationsHtml = `<div class="flow-destinations-grid count-${Math.min(group.recipients.length, 4)}">`;

            group.recipients.forEach(r => {
                const isViewed = r.is_viewed;
                const viewDateFa = isViewed && r.viewed_at ? formatJalaliDateTime(r.viewed_at, true) : null;

                const seenBadge = isViewed ? `
                    <div class="flow-seen-badge seen">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                        <div class="seen-text-wrap">
                            <span class="seen-title">مشاهده شد</span>
                            <span class="seen-time font-tahoma ltr">${viewDateFa}</span>
                        </div>
                    </div>
                ` : `
                    <div class="flow-seen-badge unseen">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg>
                        <div class="seen-text-wrap">
                            <span class="seen-title">مشاهده نشده</span>
                            <span class="seen-sub">در انتظار رویت کارشناس</span>
                        </div>
                    </div>
                `;

                const isMainAdmin = currentAdmin && (currentAdmin.role === 'edare_kol' || currentAdmin.role === 'raees_herasat' || currentAdmin.role === 'superuser' || currentAdmin.is_superuser);
                const revokeBtnHtml = isMainAdmin ? `
                    <!-- [HARDEN-11] Accessible revoke forward button with aria-hidden icon -->
                    <button type="button" class="btn-revoke-forward" data-fwd-id="${r.id}" data-rep-id="${r.report_id}" data-recip-name="${escapeHTML(r.recipient_name || r.recipient_username)}" data-recip-user="${escapeHTML(r.recipient_username)}" title="حذف ارجاع و قطع دسترسی این کارشناس" aria-label="حذف ارجاع">
                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                ` : '';

                const responsePreviewHtml = r.response_text ? `
                    <div class="flow-regional-response-preview">
                        <div class="response-preview-header">
                            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                            <span>گزارش بررسی کارشناس (${r.responded_at ? formatJalaliDateTime(r.responded_at, true) : 'ثبت‌شده'}):</span>
                        </div>
                        <div class="response-preview-body">${escapeHTML(r.response_text)}</div>
                    </div>
                ` : '';

                destinationsHtml += `
                    <div class="flow-node flow-node-destination ${isViewed ? 'is-viewed' : 'is-unseen'}">
                        <div class="flow-node-header">
                            <div class="flow-node-badge-role recipient">دریافت کننده</div>
                            ${revokeBtnHtml}
                        </div>
                        <div class="flow-node-body">
                            <div class="flow-node-icon-box dest-icon ${isViewed ? 'viewed' : 'unseen'}">
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                                    <circle cx="9" cy="7" r="4"></circle>
                                    <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                                    <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                                </svg>
                            </div>
                            <div class="flow-node-details">
                                <div class="flow-person-name">${escapeHTML(r.recipient_name || 'کارشناس حراست')}</div>
                                <div class="flow-person-title">${escapeHTML(r.recipient_title || 'حراست ناحیه / منطقه')}</div>
                            </div>
                        </div>
                        ${responsePreviewHtml}
                        <div class="flow-node-footer status-footer">
                            ${seenBadge}
                        </div>
                    </div>
                `;
            });

            destinationsHtml += `</div>`;

            groupCard.innerHTML = sourceHtml + connectorHtml + destinationsHtml;
            container.appendChild(groupCard);
        });

        forwardHistoryBody.appendChild(container);
        if (typeof convertTitles === 'function') {
            convertTitles(forwardHistoryBody);
        } else if (typeof window !== 'undefined' && typeof window.convertTitles === 'function') {
            window.convertTitles(forwardHistoryBody);
        }

        if (!forwardHistoryBody._delegated) {
            forwardHistoryBody._delegated = true;
            forwardHistoryBody.addEventListener('click', async (e) => {
                const btn = e.target.closest('.btn-revoke-forward');
                if (!btn) return;
                e.stopPropagation();
                const fwdId = btn.getAttribute('data-fwd-id');
                const repId = btn.getAttribute('data-rep-id');
                const recipName = btn.getAttribute('data-recip-name') || 'این کارشناس';
                const recipUser = btn.getAttribute('data-recip-user');

                const confirmed = await showConfirmDialog({
                    title: 'حذف ارجاع پرونده',
                    description: `آیا از حذف ارجاع این پرونده به «${recipName}» اطمینان دارید؟ با این اقدام، دسترسی این کارشناس به این پرونده فوراً قطع شده و کلیه اعلان‌های مرتبط از کارتابل وی پاک خواهند شد.`,
                    confirmText: 'بله، حذف ارجاع',
                    cancelText: 'انصراف',
                    variant: 'warning',
                    iconType: 'shield-alert'
                });
                if (!confirmed) {
                    return;
                }

                btn.disabled = true;
                btn.style.opacity = '0.4';

                try {
                    const res = await adminFetch('/api/admin/report/remove-forward', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            forwarding_id: parseInt(fwdId, 10),
                            report_id: parseInt(repId, 10),
                            recipient_username: recipUser
                        })
                    });

                    if (!res.ok) {
                        const err = await res.text();
                        throw new Error(err || 'خطا در حذف ارجاع');
                    }

                    const resData = await res.json();
                    showToast(resData.message || 'ارجاع پرونده با موفقیت لغو گردید.');

                    openForwardHistoryModal(parseInt(repId, 10), historyModalTrackingCode?.textContent || '');

                    if (currentViewingReportId && currentViewingReportId === parseInt(repId, 10)) {
                        viewReport(currentViewingReportId, true);
                    }
                } catch (err) {
                    showToast(err.message || 'خطای ارتباط با سرور در حذف ارجاع', 4000, 'error');
                    btn.disabled = false;
                    btn.style.opacity = '';
                }
            });
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearInterval(timerInterval);
            stopBackgroundPolling();
            if (_sseConnection) { _sseConnection.close(); _sseConnection = null; }
        } else {
            if (dashboardSection && dashboardSection.style.display !== 'none') {
                if (typeof resumeSessionTimer === 'function') resumeSessionTimer();
                connectAdminSSE();
                adminFetch('/api/admin/me').catch(() => {});
                if (typeof fetchNotifications === 'function') fetchNotifications();
            }
        }
    });

    runWhenIdle(() => {
        if ('IntersectionObserver' in window) {
            const animObserver = new IntersectionObserver((entries) => {
                entries.forEach(e => {
                    e.target.style.animationPlayState = e.isIntersecting ? 'running' : 'paused';
                });
            });
            document.querySelectorAll('.beam, .corner-glow, .kpi-pulse-dot, .kpi-pulse-dot-item, .badge-dot-beacon, .pulsing-halo').forEach(el => animObserver.observe(el));
        }
    });

    document.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest('.btn-send-animated');
        if (!btn || btn.disabled) return;
        if (e.pointerType === 'touch') {
            btn.classList.add('is-animating');
            if (btn._touchAnimTimeout) clearTimeout(btn._touchAnimTimeout);
            btn._touchAnimTimeout = setTimeout(() => {
                btn.classList.remove('is-animating');
                btn._touchAnimTimeout = null;
            }, 1000);
        }
    }, { passive: true });

    document.addEventListener('input', (e) => {
        if (e.target && (e.target.matches('.floating-group input') || e.target.matches('.floating-group textarea'))) {
            const group = e.target.closest('.floating-group');
            if (group) {
                if (e.target.value && e.target.value.trim().length > 0) {
                    group.classList.add('is-floating');
                } else if (document.activeElement !== e.target) {
                    group.classList.remove('is-floating');
                }
            }
        }
    });

    document.addEventListener('focusin', (e) => {
        if (e.target && (e.target.matches('.floating-group input') || e.target.matches('.floating-group textarea'))) {
            const group = e.target.closest('.floating-group');
            if (group) group.classList.add('is-floating');
        }
    });

    document.addEventListener('focusout', (e) => {
        if (e.target && (e.target.matches('.floating-group input') || e.target.matches('.floating-group textarea'))) {
            const group = e.target.closest('.floating-group');
            if (group && (!e.target.value || e.target.value.trim().length === 0)) {
                group.classList.remove('is-floating');
            }
        }
    });

    function syncAllFloatingLabels() {
        document.querySelectorAll('.floating-group input, .floating-group textarea').forEach(el => {
            const group = el.closest('.floating-group');
            if (!group) return;
            if ((el.value && el.value.trim().length > 0) || document.activeElement === el) {
                group.classList.add('is-floating');
            } else {
                group.classList.remove('is-floating');
            }
        });
    }

    window.syncAllFloatingLabels = syncAllFloatingLabels;
    syncAllFloatingLabels();
    setTimeout(syncAllFloatingLabels, 300);
});
