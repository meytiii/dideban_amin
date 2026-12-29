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
            if (url !== '/health' && typeof checkHostConnection === 'function') {
                checkHostConnection();
            }
            throw err;
        })
        .finally(() => clearTimeout(timer));
}

let resolvePublicStartup;
window.__publicStartupPromise = new Promise(resolve => {
    resolvePublicStartup = resolve;
});

window.markAppReady = function () {
    const skeleton = document.getElementById('pageSkeleton') || document.getElementById('adminSkeleton');
    if (skeleton) skeleton.remove();
    if (typeof resolvePublicStartup === 'function') resolvePublicStartup();
    if (typeof window.dismissAppPreloader === 'function') window.dismissAppPreloader();
};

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

    function isMobileOrTouch() {
        if (window.innerWidth <= 768) return true;
        try {
            if (window.matchMedia && (window.matchMedia('(hover: none)').matches || window.matchMedia('(pointer: coarse)').matches)) {
                return true;
            }
        } catch (e) {}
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

try { initAppTooltips(); } catch (e) { console.error('Tooltips init failed:', e); }

document.addEventListener('DOMContentLoaded', () => {

    const toPersianNum = (n) => String(n).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);

    const formatFileSize = (bytes) => {
        if (bytes === 0) return '۰ بایت';
        const k = 1024;
        const sizes = ['بایت', 'کیلوبایت', 'مگابایت'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        const formatted = parseFloat((bytes / Math.pow(k, i)).toFixed(1));
        return `${toPersianNum(formatted)} ${sizes[i]}`;
    };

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

    const cachedJalaliDateOnly = new Intl.DateTimeFormat('fa-IR', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });

    const cachedJalaliTimeOnly = new Intl.DateTimeFormat('fa-IR', {
        timeZone: 'Asia/Tehran',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });

    const formatJalaliDateTime = (isoStr, includeSeconds = false) => {
        if (!isoStr) return 'نامشخص';
        try {
            const dateObj = parseTimestamp(isoStr);
            if (!dateObj) return 'نامشخص';
            return (includeSeconds ? cachedJalaliFormatterFull : cachedJalaliFormatterShort).format(dateObj);
        } catch (e) {
            return 'نامشخص';
        }
    };

    function populateOfficialReceipt(info) {
        if (!info) return;
        const code = info.tracking_code || '';
        const now = info.timestamp ? (parseTimestamp(info.timestamp) || new Date()) : new Date();

        const dateEl = document.getElementById('receipt-date');
        const timeEl = document.getElementById('receipt-time');
        const trackCodeEl = document.getElementById('receipt-tracking-code');
        const categoryEl = document.getElementById('receipt-category');
        const typeEl = document.getElementById('receipt-type');
        const reporterEl = document.getElementById('receipt-reporter');
        const phoneEl = document.getElementById('receipt-phone');
        const attachmentsEl = document.getElementById('receipt-attachments');
        const barcodeNumEl = document.getElementById('receipt-barcode-num');

        if (trackCodeEl) trackCodeEl.textContent = code;
        if (barcodeNumEl) barcodeNumEl.textContent = code;
        if (categoryEl) categoryEl.textContent = info.category || 'عمومی و سایر موضوعات';
        if (typeEl) typeEl.textContent = info.type || 'محرمانه';
        if (reporterEl) reporterEl.textContent = info.reporter || 'محفوظ (ثبت ناشناس)';
        if (phoneEl) phoneEl.textContent = info.phone || 'ثبت نشده';
        if (attachmentsEl) attachmentsEl.textContent = info.attachments || 'فاقد فایل پیوست';

        if (dateEl) {
            try {
                dateEl.textContent = cachedJalaliDateOnly.format(now);
            } catch (e) {
                dateEl.textContent = 'امروز';
            }
        }

        if (timeEl) {
            try {
                timeEl.textContent = cachedJalaliTimeOnly.format(now);
            } catch (e) {
                timeEl.textContent = '--:--:--';
            }
        }
    }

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
        error: 'خطا در پردازش',
        destructive: 'خطا در پردازش',
        warning: 'هشدار',
        info: 'اطلاعیه سامانه',
        default: 'پیام سیستم'
    };

    function showToast(param1, param2 = 'info', param3 = 4000) {
        if (!toastContainer) return;
        let title = '';
        let description = '';
        let type = 'info';
        let duration = 4000;

        if (typeof param1 === 'object' && param1 !== null) {
            title = param1.title || '';
            description = param1.description || param1.message || '';
            type = param1.type || param1.variant || 'info';
            duration = typeof param1.duration === 'number' ? param1.duration : 4000;
        } else {
            description = String(param1 || '');
            if (typeof param2 === 'number') {
                duration = param2;
                type = typeof param3 === 'string' && param3 ? param3 : 'info';
            } else {
                type = typeof param2 === 'string' && param2 ? param2 : 'info';
                duration = typeof param3 === 'number' ? param3 : 4000;
            }
        }

        if (type === 'error') type = 'destructive';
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

    window.addEventListener('offline', () => {
        showOfflineBanner();
    });

    window.addEventListener('online', () => {
        checkHostConnection();
    });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            checkHostConnection();
        }
    });

    setInterval(() => {
        if (document.visibilityState === 'visible' && !offlineBanner) {
            checkHostConnection();
        }
    }, 45000);

    if (!navigator.onLine) {
        showOfflineBanner();
    } else {
        checkHostConnection();
    }

    const DRAFT_KEY = 'herasat_report_draft';
    const MIN_REPORT_DESC_LENGTH = 50;
    const draftIndicator = document.getElementById('draft-saved-indicator');
    let draftSaveTimer = null;

    function saveDraft() {
        try {
            const desc = document.getElementById('description')?.value?.trim() || '';

            if (!desc) {
                clearDraft();
                return;
            }

            const draft = {
                reporter_name: document.getElementById('reporter_name')?.value || '',
                reporter_phone: document.getElementById('reporter_phone')?.value || '',
                description: document.getElementById('description')?.value || ''
            };

            sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));

            if (draftIndicator) {
                draftIndicator.classList.add('visible');
                setTimeout(() => draftIndicator.classList.remove('visible'), 1500);
            }
        } catch (e) {  }
    }

    function restoreDraft() {
        try {
            const saved = sessionStorage.getItem(DRAFT_KEY);
            if (!saved) return;
            const draft = JSON.parse(saved);

            if (!draft.description || !draft.description.trim()) {
                clearDraft();
                return;
            }

            if (draft.reporter_name) { const el = document.getElementById('reporter_name'); if (el) el.value = draft.reporter_name; }
            if (draft.reporter_phone) { const el = document.getElementById('reporter_phone'); if (el) el.value = draft.reporter_phone; }

            const catEl = document.getElementById('category');
            if (catEl) {
                catEl.value = '';
                catEl.dispatchEvent(new Event('sync-custom'));
            }

            if (draft.description) {
                const el = document.getElementById('description');
                if (el) {
                    el.value = draft.description;
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                }
            }
            showToast('پیش‌نویس قبلی شما بازیابی شد.', 'info', 3000);
        } catch (e) {  }
    }

    function clearDraft() {
        try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) {  }
    }

    function scheduleDraftSave() {
        clearTimeout(draftSaveTimer);
        draftSaveTimer = setTimeout(saveDraft, 1500);
    }

    const form = document.getElementById('reportForm');
    const fileInput = document.getElementById('evidence');
    const dropzone = document.getElementById('dropzone');
    const dropzonePrompt = document.getElementById('dropzone-prompt');
    const filePreviewCard = document.getElementById('file-preview-card');
    const filePreviewName = document.getElementById('file-preview-name');
    const filePreviewSize = document.getElementById('file-preview-size');
    const btnRemoveFile = document.getElementById('btn-remove-file');

    const submitBtn = document.getElementById('submitBtn');
    const responseBox = document.getElementById('responseMessage');
    const descTextarea = document.getElementById('description');
    const charCounter = document.getElementById('char-counter');
    const currentCharCount = document.getElementById('current-char-count');

    let currentStep = 1;
    const totalSteps = 3;
    const steps = document.querySelectorAll('.form-step');
    const nextBtns = document.querySelectorAll('.btn-next');
    const prevBtns = document.querySelectorAll('.btn-prev');
    const stepTrackers = document.querySelectorAll('.step-item');

    function makeTextareaAutoExpand(el) {
        if (!el) return;
        el.style.resize = 'none';
        el.style.overflowY = 'hidden';
        const minHeight = el.id === 'description' ? 130 : 60;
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

    function updateStepTracker() {
        const trackerContainer = document.querySelector('.step-tracker-container');
        if (trackerContainer) {
            trackerContainer.setAttribute('data-active-step', String(currentStep));
        }
        const trackerList = document.querySelector('.step-tracker');
        if (trackerList) {
            trackerList.setAttribute('data-active-step', String(currentStep));
        }

        steps.forEach((step, index) => {
            const stepNum = index + 1;
            if (stepNum === currentStep) {
                step.classList.add('active');

                step.querySelectorAll('textarea').forEach(ta => {
                    ta.style.height = 'auto';
                    ta.style.height = Math.max(ta.scrollHeight, 130) + 'px';
                });
            } else {
                step.classList.remove('active');
            }
        });

        const stepIcons = {
            1: '<svg class="step-icon" viewBox="0 0 24 24" fill="none" width="18" height="18" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M3 5C2.44772 5 2 5.44771 2 6V18C2 18.5523 2.44772 19 3 19H21C21.5523 19 22 18.5523 22 18V6C22 5.44772 21.5523 5 21 5H3ZM0 6C0 4.34315 1.34314 3 3 3H21C22.6569 3 24 4.34315 24 6V18C24 19.6569 22.6569 21 21 21H3C1.34315 21 0 19.6569 0 18V6ZM6 10.5C6 9.67157 6.67157 9 7.5 9C8.32843 9 9 9.67157 9 10.5C9 11.3284 8.32843 12 7.5 12C6.67157 12 6 11.3284 6 10.5ZM10.1756 12.7565C10.69 12.1472 11 11.3598 11 10.5C11 8.567 9.433 7 7.5 7C5.567 7 4 8.567 4 10.5C4 11.3598 4.31002 12.1472 4.82438 12.7565C3.68235 13.4994 3 14.7069 3 16C3 16.5523 3.44772 17 4 17C4.55228 17 5 16.5523 5 16C5 15.1145 5.80048 14 7.5 14C9.19952 14 10 15.1145 10 16C10 16.5523 10.4477 17 11 17C11.5523 17 12 16.5523 12 16C12 14.7069 11.3177 13.4994 10.1756 12.7565ZM13 8C12.4477 8 12 8.44772 12 9C12 9.55228 12.4477 10 13 10H19C19.5523 10 20 9.55228 20 9C20 8.44772 19.5523 8 19 8H13ZM14 12C13.4477 12 13 12.4477 13 13C13 13.5523 13.4477 14 14 14H18C18.5523 14 19 13.5523 19 13C19 12.4477 18.5523 12 18 12H14Z" fill="currentColor"/></svg>',
            2: '<svg class="step-icon" viewBox="0 0 56 56" fill="currentColor" width="18" height="18" xmlns="http://www.w3.org/2000/svg"><path d="M 15.5547 53.125 L 40.4453 53.125 C 45.2969 53.125 47.7109 50.6640 47.7109 45.7890 L 47.7109 24.5078 L 30.7422 24.5078 C 27.7422 24.5078 26.3359 23.0781 26.3359 20.0781 L 26.3359 2.8750 L 15.5547 2.8750 C 10.7266 2.8750 8.2891 5.3594 8.2891 10.2344 L 8.2891 45.7890 C 8.2891 50.6875 10.7266 53.125 15.5547 53.125 Z M 30.8125 21.2969 L 47.4531 21.2969 C 47.2891 20.3359 46.6094 19.3984 45.5078 18.2500 L 32.5703 5.1015 C 31.4922 3.9766 30.5078 3.2969 29.5234 3.1328 L 29.5234 20.0313 C 29.5234 20.875 29.9687 21.2969 30.8125 21.2969 Z M 18.9766 34.6562 C 18.0156 34.6562 17.3359 33.9766 17.3359 33.0625 C 17.3359 32.1484 18.0156 31.4687 18.9766 31.4687 L 37.0469 31.4687 C 37.9844 31.4687 38.7109 32.1484 38.7109 33.0625 C 38.7109 33.9766 37.9844 34.6562 37.0469 34.6562 Z M 18.9766 43.5859 C 18.0156 43.5859 17.3359 42.9062 17.3359 41.9922 C 17.3359 41.0781 18.0156 40.3984 18.9766 40.3984 L 37.0469 40.3984 C 37.9844 40.3984 38.7109 41.0781 38.7109 41.9922 C 38.7109 42.9062 37.9844 43.5859 37.0469 43.5859 Z"/></svg>',
            3: '<svg class="step-icon" viewBox="0 0 512 512" fill="currentColor" width="18" height="18" xmlns="http://www.w3.org/2000/svg"><path d="M477.867,187.638h-36.25l7.066-19.413c10.197-28.032-4.309-59.153-32.341-69.35L151.518,2.482 c-20.497-7.458-43.221,3.149-50.68,23.637l-27.793,76.373h-4.779c-18.825,0-34.133,15.309-34.133,34.133v51.012 C15.309,187.638,0,202.939,0,221.772v256c0,18.825,15.309,34.133,34.133,34.133h443.733c18.825,0,34.133-15.309,34.133-34.133 v-256C512,202.939,496.691,187.638,477.867,187.638z M162.133,290.226h-102.4c-4.71,0-8.533-3.814-8.533-8.533 s3.823-8.533,8.533-8.533h102.4c4.71,0,8.533,3.814,8.533,8.533S166.844,290.226,162.133,290.226z M162.133,256.093h-102.4 c-4.71,0-8.533-3.814-8.533-8.533s3.823-8.533,8.533-8.533h102.4c4.71,0,8.533,3.814,8.533,8.533S166.844,256.093,162.133,256.093 z M51.2,187.638v-51.012c0-9.412,7.654-17.067,17.067-17.067H202.88h29.636l17.69,24.431l7.194,9.933l24.414,33.715H51.2z M341.069,170.64c-1.263,3.473-4.54,5.623-8.021,5.623c-0.964,0-1.954-0.171-2.918-0.521l-48.683-17.715l-17.852-24.653 l72.371,26.334C340.395,161.321,342.682,166.22,341.069,170.64z M409.583,150.902c-1.254,3.465-4.531,5.615-8.013,5.615 c-0.973,0-1.954-0.162-2.918-0.512L142.046,62.599c-4.429-1.604-6.707-6.502-5.094-10.931c1.604-4.437,6.519-6.707,10.931-5.103 l256.597,93.406C408.917,141.575,411.196,146.473,409.583,150.902z"/></svg>'
        };

        for (let i = 1; i <= totalSteps; i++) {
            const tracker = document.getElementById(`tracker-${i}`);
            const connector = document.getElementById(`connector-${i}`);
            const circle = tracker?.querySelector('.step-circle');

            if (i < currentStep) {
                tracker?.classList.add('completed');
                tracker?.classList.remove('active');
                tracker?.removeAttribute('aria-current');
                tracker?.setAttribute('tabindex', '0');
                tracker?.setAttribute('role', 'button');
                tracker?.setAttribute('aria-label', `بازگشت به مرحله ${toPersianNum(i)}`);
                if (circle) circle.innerHTML = '<span class="step-check-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg></span>';
                if (connector) connector.classList.add('completed');
            } else if (i === currentStep) {
                tracker?.classList.add('active');
                tracker?.classList.remove('completed');
                tracker?.setAttribute('aria-current', 'step');
                tracker?.removeAttribute('tabindex');
                tracker?.removeAttribute('role');
                tracker?.removeAttribute('aria-label');
                if (circle) circle.innerHTML = stepIcons[i] || '';
                if (connector) connector.classList.remove('completed');
            } else {
                tracker?.classList.remove('active', 'completed');
                tracker?.removeAttribute('aria-current');
                tracker?.removeAttribute('tabindex');
                tracker?.removeAttribute('role');
                tracker?.removeAttribute('aria-label');
                if (circle) circle.innerHTML = stepIcons[i] || '';
                if (connector) connector.classList.remove('completed');
            }
        }

        window.scrollTo({ top: 0, behavior: getScrollBehavior() });

        if (currentStep === 3) {
            const submitCaptchaImg = document.getElementById('submit-captcha-img');
            if (!submitCaptchaImg || !submitCaptchaImg.src || !submitCaptchaImg.src.startsWith('data:')) {
                loadCaptcha('submit-captcha-img', 'submit_captcha_id', 'submit_captcha_answer');
            }
        }

        const activeStep = document.getElementById(`step-${currentStep}`);
        if (activeStep) {
            const firstInput = activeStep.querySelector('input:not([type=hidden]):not([type=file]), select, textarea');
            if (firstInput) setTimeout(() => firstInput.focus(), 100);
        }
    }

    function validateCurrentStep() {
        const activeStepEl = document.getElementById(`step-${currentStep}`);
        if (!activeStepEl) return true;

        if (currentStep === 2) {
            const categorySelect = document.getElementById('category');
            if (!categorySelect || !categorySelect.value) {
                const trigger = document.getElementById('categoryDropdownTrigger');
                if (trigger) {
                    trigger.focus();
                    trigger.classList.add('error-pulse');
                    setTimeout(() => trigger.classList.remove('error-pulse'), 1200);
                }
                showToast('لطفاً موضوع گزارش را از منوی موضوعات انتخاب فرمایید.', 'warning');
                return false;
            }

            const descInput = document.getElementById('description');
            const descVal = descInput?.value?.trim() || '';
            if (!descVal) {
                if (descInput) {
                    descInput.focus();
                    descInput.classList.add('error-pulse');
                    setTimeout(() => descInput.classList.remove('error-pulse'), 1200);
                }
                showToast('لطفاً شرح کامل گزارش را وارد فرمایید.', 'warning');
                return false;
            }

            if (descVal.length < MIN_REPORT_DESC_LENGTH) {
                if (descInput) {
                    descInput.focus();
                    descInput.classList.add('error-pulse');
                    setTimeout(() => descInput.classList.remove('error-pulse'), 1200);
                }
                showToast(`متن شرح گزارش بسیار کوتاه است؛ لطفاً حداقل ۵۰ کاراکتر شرح و جزئیات وارد فرمایید (تعداد فعلی: ${toPersianNum(descVal.length)} کاراکتر).`, 'warning');
                return false;
            }
        }

        const inputs = activeStepEl.querySelectorAll('input:not(.native-select-hidden), select:not(.native-select-hidden), textarea');

        for (let input of inputs) {
            if (!input.checkValidity()) {
                input.focus();
                input.classList.add('error-pulse');
                setTimeout(() => input.classList.remove('error-pulse'), 1200);

                let msg = 'لطفاً فیلد مورد نظر را به درستی تکمیل فرمایید.';
                if (input.id === 'description') {
                    msg = 'لطفاً شرح کامل گزارش را وارد فرمایید.';
                } else if (input.id === 'captcha_answer') {
                    msg = 'لطفاً کد امنیتی را وارد فرمایید.';
                } else {
                    const label = activeStepEl.querySelector(`label[for="${input.id}"]`);
                    if (label) {
                        const labelText = label.textContent.replace('*', '').replace('(اختیاری)', '').trim();
                        msg = `لطفاً ${labelText} را تکمیل فرمایید.`;
                    }
                }
                showToast(msg, 'warning');
                return false;
            }
        }

        return true;
    }

    function initCategoryDropdown() {
        const dropdown = document.getElementById('categoryCustomDropdown');
        const trigger = document.getElementById('categoryDropdownTrigger');
        const menu = document.getElementById('categoryDropdownMenu');
        const nativeSelect = document.getElementById('category');
        const label = document.getElementById('categorySelectedLabel');
        const iconContainer = document.getElementById('categorySelectedIcon');
        const items = menu?.querySelectorAll('.dropdown-item');

        if (!dropdown || !trigger || !menu || !nativeSelect) return;

        function toggleMenu(open) {
            const isOpen = open !== undefined ? open : !dropdown.classList.contains('open');
            if (isOpen) {
                dropdown.classList.add('open');
                trigger.setAttribute('aria-expanded', 'true');
            } else {
                dropdown.classList.remove('open');
                trigger.setAttribute('aria-expanded', 'false');
            }
        }

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleMenu();
        });

        items.forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const val = item.getAttribute('data-value');
                const itemLabel = item.querySelector('.item-label')?.textContent;
                const iconSvg = item.querySelector('.item-icon-box svg')?.cloneNode(true);

                nativeSelect.value = val;
                nativeSelect.dispatchEvent(new Event('change', { bubbles: true }));
                nativeSelect.dispatchEvent(new Event('input', { bubbles: true }));

                if (label) label.textContent = itemLabel || val;
                if (iconContainer && iconSvg) {
                    iconContainer.innerHTML = '';
                    iconContainer.appendChild(iconSvg);
                }

                items.forEach(i => i.classList.remove('selected'));
                item.classList.add('selected');

                toggleMenu(false);
            });
        });

        function syncFromNative() {
            const currentVal = nativeSelect.value;
            if (!currentVal) {
                if (label) label.textContent = '-- موضوع گزارش را انتخاب کنید --';
                if (iconContainer) {
                    iconContainer.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h7"></path></svg>';
                }
                items.forEach(i => i.classList.remove('selected'));
                return;
            }
            const matchingItem = Array.from(items).find(i => i.getAttribute('data-value') === currentVal);
            if (matchingItem) {
                const itemLabel = matchingItem.querySelector('.item-label')?.textContent;
                const iconSvg = matchingItem.querySelector('.item-icon-box svg')?.cloneNode(true);
                if (label) label.textContent = itemLabel || currentVal;
                if (iconContainer && iconSvg) {
                    iconContainer.innerHTML = '';
                    iconContainer.appendChild(iconSvg);
                }
                items.forEach(i => i.classList.remove('selected'));
                matchingItem.classList.add('selected');
            }
        }

        nativeSelect.addEventListener('sync-custom', syncFromNative);
        syncFromNative();

        document.addEventListener('click', (e) => {
            if (!dropdown.contains(e.target)) {
                toggleMenu(false);
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && dropdown.classList.contains('open')) {
                toggleMenu(false);
                trigger.focus();
            }
        });
    }

    initCategoryDropdown();

    nextBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (validateCurrentStep() && currentStep < totalSteps) {
                currentStep++;
                updateStepTracker();
            }
        });
    });

    prevBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (currentStep > 1) {
                currentStep--;
                updateStepTracker();
            }
        });
    });

    stepTrackers.forEach(item => {
        const handleStepNav = () => {
            const targetStep = parseInt(item.getAttribute('data-step'), 10);
            if (targetStep && targetStep < currentStep) {
                currentStep = targetStep;
                updateStepTracker();
            }
        };
        item.addEventListener('click', handleStepNav);

        item.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleStepNav();
            }
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && document.getElementById('submitSection')?.contains(document.activeElement)) {
            const activeEl = document.activeElement;
            if (activeEl && activeEl.tagName === 'TEXTAREA') return;
            if (activeEl && activeEl.type === 'submit') return;
            e.preventDefault();
            if (currentStep < totalSteps && validateCurrentStep()) {
                currentStep++;
                updateStepTracker();
            }
        }
    });

    ['reporter_name', 'reporter_phone', 'description'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', scheduleDraftSave);
            el.addEventListener('change', scheduleDraftSave);
        }
    });

    restoreDraft();

    if (descTextarea && currentCharCount) {
        const updateCharCount = () => {
            const length = descTextarea.value.length;
            currentCharCount.textContent = toPersianNum(length);

            if (length > 4500) {
                charCounter?.classList.add('danger');
                charCounter?.classList.remove('warning');
            } else if (length > 4000) {
                charCounter?.classList.add('warning');
                charCounter?.classList.remove('danger');
            } else {
                charCounter?.classList.remove('warning', 'danger');
            }
        };

        descTextarea.addEventListener('input', updateCharCount);
        updateCharCount();
    }

    const MAX_FILE_SIZE = 20 * 1024 * 1024;
    const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.zip', '.rar'];

    function renderFileCardHtml(fileName, mimeType = '', sizeClass = '') {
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
                <span class="file-card-banner file-banner-${format}">${escapeHtml(bannerText)}</span>
                <div class="file-card-sheet">
                    ${placeholder}
                </div>
            </div>
        `;
    }

    const beFileQueue = document.getElementById('be-file-queue');
    const beFileSummary = document.getElementById('be-file-summary');
    const beFileSummaryCount = document.getElementById('be-file-summary-count');
    const beFileSummarySize = document.getElementById('be-file-summary-size');
    const beFileList = document.getElementById('be-file-list');

    let selectedFiles = [];

    const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    function escapeHtml(str) {
        if (str == null) return '';
        return String(str).replace(/[&<>"']/g, c => ESCAPE_MAP[c]);
    }

    function renderFileQueue(newlyAddedIndices = []) {
        if (!beFileQueue || !beFileList) return;

        if (selectedFiles.length === 0) {
            beFileQueue.classList.add('d-none');
            if (beFileSummary) beFileSummary.classList.add('d-none');
            beFileList.innerHTML = '';
            return;
        }

        beFileQueue.classList.remove('d-none');

        const totalBytes = selectedFiles.reduce((sum, f) => sum + f.size, 0);

        if (beFileSummary) {
            if (selectedFiles.length > 1) {
                beFileSummary.classList.remove('d-none');
                if (beFileSummaryCount) {
                    beFileSummaryCount.textContent = `${toPersianNum(selectedFiles.length)} فایل پیوست شده`;
                }
                if (beFileSummarySize) {
                    beFileSummarySize.textContent = `مجموع: ${formatFileSize(totalBytes)} (سقف: ۲۰ مگابایت)`;
                }
            } else {
                beFileSummary.classList.add('d-none');
            }
        }

        beFileList.innerHTML = '';

        selectedFiles.forEach((file, idx) => {
            const ext = file.name.includes('.') ? file.name.split('.').pop().toUpperCase() : 'FILE';
            const formattedMeta = `${formatFileSize(file.size)} · ${ext}`;

            const row = document.createElement('div');
            row.className = 'be-file-row';
            row.setAttribute('data-file-idx', idx);

            row.innerHTML = `
                <div class="be-file-main">
                    <div class="be-file-leading-icon">
                        ${renderFileCardHtml(file.name, file.type)}
                    </div>
                    <div class="be-file-meta-group">
                        <p class="be-file-name" title="${escapeHtml(file.name)}" dir="auto">${escapeHtml(file.name)}</p>
                        <p class="be-file-meta">${formattedMeta}</p>
                    </div>
                    <div class="be-file-actions">
                        <span class="be-status-icon text-emerald" data-tooltip="فایل آماده ارسال است">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                                stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                                <path d="m9 11 3 3L22 4"></path>
                            </svg>
                        </span>
                        <button type="button" class="be-btn-remove" aria-label="حذف فایل" data-tooltip="حذف این فایل" data-remove-idx="${idx}">
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
                                stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M18 6 6 18"></path>
                                <path d="m6 6 12 12"></path>
                            </svg>
                        </button>
                    </div>
                </div>
                <div class="be-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
                    <div class="be-progress-fill" style="width: ${newlyAddedIndices.includes(idx) ? '0%' : '100%'};"></div>
                </div>
            `;

            beFileList.appendChild(row);
        });

        if (beFileList && !beFileList._perfDelegated) {
            beFileList._perfDelegated = true;
            beFileList.addEventListener('click', (e) => {
                const btn = e.target.closest('.be-btn-remove');
                if (!btn) return;
                e.preventDefault();
                e.stopPropagation();
                const idx = parseInt(btn.getAttribute('data-remove-idx'), 10);
                if (!isNaN(idx)) {
                    removeFile(idx);
                }
            });
        }

        if (newlyAddedIndices.length > 0) {
            requestAnimationFrame(() => {
                setTimeout(() => {
                    newlyAddedIndices.forEach(idx => {
                        const row = beFileList.querySelector(`.be-file-row[data-file-idx="${idx}"]`);
                        const fill = row?.querySelector('.be-progress-fill');
                        if (fill) fill.style.width = '100%';
                    });
                }, 30);
            });
        }
    }

    function addFiles(fileList) {
        if (!fileList || fileList.length === 0) return;

        const incomingFiles = Array.from(fileList);
        let newlyAddedIndices = [];
        let rejectedCount = 0;
        let duplicateCount = 0;
        let sizeExceeded = false;

        for (const file of incomingFiles) {
            const fileName = file.name.toLowerCase();
            const isValidExt = ALLOWED_EXTENSIONS.some(ext => fileName.endsWith(ext));

            if (!isValidExt) {
                rejectedCount++;
                continue;
            }

            const isDuplicate = selectedFiles.some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified);
            if (isDuplicate) {
                duplicateCount++;
                continue;
            }

            const currentTotal = selectedFiles.reduce((sum, f) => sum + f.size, 0);
            if (currentTotal + file.size > MAX_FILE_SIZE) {
                sizeExceeded = true;
                continue;
            }

            selectedFiles.push(file);
            newlyAddedIndices.push(selectedFiles.length - 1);
        }

        if (rejectedCount > 0) {
            showToast('برخی فایل‌ها به دلیل فرمت غیرمجاز رد شدند. فرمت‌های مجاز: PDF, JPG, PNG, ZIP, RAR', 'error', 4500);
        }

        if (sizeExceeded) {
            const currentTotal = selectedFiles.reduce((sum, f) => sum + f.size, 0);
            showToast(`افزودن برخی فایل‌ها به دلیل عبور مجموع حجم پیوست‌ها از سقف ۲۰ مگابایت انجام نشد (حجم فعلی: ${formatFileSize(currentTotal)}).`, 'warning', 5000);
        }

        if (duplicateCount > 0 && newlyAddedIndices.length === 0 && !sizeExceeded && rejectedCount === 0) {
            showToast('این فایل قبلاً به لیست پیوست‌ها افزوده شده است.', 'info', 3000);
        }

        renderFileQueue(newlyAddedIndices);
    }

    function removeFile(index) {
        const row = beFileList?.querySelector(`.be-file-row[data-file-idx="${index}"]`);
        if (row) {
            row.classList.add('removing');
            setTimeout(() => {
                selectedFiles.splice(index, 1);
                renderFileQueue();
                showToast('فایل پیوست حذف شد.', 'info', 2000);
            }, 180);
        } else {
            selectedFiles.splice(index, 1);
            renderFileQueue();
        }
    }

    function clearFileInput() {
        selectedFiles = [];
        if (fileInput) fileInput.value = '';
        renderFileQueue();
    }

    if (fileInput) {
        fileInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files.length > 0) {
                addFiles(e.target.files);
                fileInput.value = '';
            }
        });
    }

    if (dropzone) {
        dropzone.addEventListener('click', () => {
            if (fileInput) fileInput.click();
        });

        dropzone.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (fileInput) fileInput.click();
            }
        });

        let dragDepth = 0;
        dropzone.addEventListener('dragenter', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dragDepth++;
            dropzone.classList.add('drag-over');
        });

        dropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
            dropzone.classList.add('drag-over');
        });

        dropzone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0) {
                dropzone.classList.remove('drag-over');
            }
        });

        dropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dragDepth = 0;
            dropzone.classList.remove('drag-over');
            const dt = e.dataTransfer;
            if (dt && dt.files && dt.files.length > 0) {
                addFiles(dt.files);
            }
        });
    }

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

    function highlightAndFocusInvalidField(field, message) {
        if (!field) return;
        const target = field.closest('.custom-dropdown') || field.closest('.password-wrapper') || field;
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

    document.querySelectorAll('input, select, textarea').forEach(element => {
        const clearHandler = function () {
            const target = element.closest('.custom-dropdown') || element.closest('.password-wrapper') || element;
            target.classList.remove('input-error');
        };
        element.addEventListener('input', clearHandler);
        element.addEventListener('change', clearHandler);
    });

    async function loadCaptcha(imgId, tokenInputId, answerInputId) {
        const imgEl = document.getElementById(imgId);
        if (imgEl) imgEl.classList.add('skeleton-shimmer');
        try {

            const res = await fetchWithTimeout('/api/captcha');
            if (res.ok) {
                const data = await res.json();
                const tokenEl = document.getElementById(tokenInputId);
                const answerEl = document.getElementById(answerInputId);

                if (imgEl) {
                    imgEl.src = data.image_base64;
                    imgEl.onload = () => imgEl.classList.remove('skeleton-shimmer');
                }
                if (tokenEl) tokenEl.value = data.captcha_id;
                if (answerEl) answerEl.value = '';
            } else {
                if (imgEl) imgEl.classList.remove('skeleton-shimmer');
            }
        } catch (e) {
            console.error('Failed to load CAPTCHA');
            if (imgEl) imgEl.classList.remove('skeleton-shimmer');
        }
    }

    document.getElementById('submit-captcha-refresh')?.addEventListener('click', () => {
        loadCaptcha('submit-captcha-img', 'submit_captcha_id', 'submit_captcha_answer');
    });

    document.getElementById('track-captcha-refresh')?.addEventListener('click', () => {
        loadCaptcha('track-captcha-img', 'track_captcha_id', 'track_captcha_answer');
    });

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-refresh');
        if (btn) {
            btn.classList.remove('is-spinning');
            void btn.offsetWidth;
            btn.classList.add('is-spinning');
            btn.addEventListener('animationend', () => {
                btn.classList.remove('is-spinning');
            }, { once: true });
        }
    });

    function setBtnLoading(btn, isLoading, defaultText) {
        if (!btn) return;
        const btnText = btn.querySelector('.btn-text');
        const spinner = btn.querySelector('.btn-spinner');

        btn.disabled = isLoading;
        btn.classList.toggle('is-loading', isLoading);
        if (isLoading) {
            btn.setAttribute('aria-busy', 'true');
            if (spinner) spinner.classList.remove('d-none');
        } else {
            btn.removeAttribute('aria-busy');
            if (btnText) btnText.textContent = defaultText;
            if (spinner) spinner.classList.add('d-none');
        }
    }

    function checkClientVulgarLanguage(text) {
        if (!text || !text.trim()) return false;

        const lowered = text.toLowerCase()
            .replace(/ي/g, 'ی')
            .replace(/ئ/g, 'ی')
            .replace(/ك/g, 'ک')
            .replace(/ة/g, 'ه')
            .replace(/ؤ/g, 'و')
            .replace(/ـ/g, '')
            .replace(/[\u064B-\u065F\u0670\u200C\u200B\uFEFF\u200E\u200F]/g, '')
            .replace(/[@$013!45]/g, m => ({ '@': 'a', '$': 's', '0': 'o', '1': 'i', '3': 'e', '!': 'i', '4': 'a', '5': 's' })[m]);

        return _fastCheckClientVulgar(lowered);
    }

    const _vulgarPatterns = [
        /(?:^|[^\p{L}\p{N}])ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]+ر(?:ی|م|ت|تون|مون|ش|ها)?(?:[^\p{L}\p{N}]|$)/iu,
        /ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[یiي*]+[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ر/iu,
        /(?:^|[^\p{L}\p{N}])ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[صس][\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]+ش(?:[^\p{L}\p{N}]|$)/iu,
        /ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[وo0u*]?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[صس][\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ک?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ش/iu,
        /(?:^|[^\p{L}\p{N}])ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]+[صس](?:[^\p{L}\p{N}]|$)/iu,
        /ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[صس][\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*خ[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*و?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ل/iu,
        /ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[صس][\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ش[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[ع*]?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ر/iu,
        /(?:^|[^\p{L}\p{N}])ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]+ن[یiي*]?(?:[^\p{L}\p{N}]|$)/iu,
        /ج[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ن?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*د[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[هه‌a*]/iu,
        /ق[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ح[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ب?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[هه‌a*]/iu,
        /د[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ی?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*و+[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ث/iu,
        /س[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ی?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ک[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ت[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ی?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ر/iu,
        /پ[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*د[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ر[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*س[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*گ/iu,
        /ب[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ی?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ن[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ا[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*م[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*و+[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*س/iu,
        /ب[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ی?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ش[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ر[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ف/iu,
        /ح[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ر[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[اوu]*[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*م[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ز[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ا[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*د[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[هه‌a*]/iu,
        /م[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ا[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*د[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ر[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ج[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ن?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*د[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[هه‌a*]/iu,
        /گ[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ا?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ی+[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*د[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*م/iu,
        /(?:^|[^\p{L}\p{N}])ل[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ا?[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*ش[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]*[یiي*]+(?:[^\p{L}\p{N}]|$)/iu,
        /\bk+[i|e|y]+r+\b/i,
        /\bk+[o|u]+s+\b/i,
        /\bk+[o|u]+n+\b/i,
        /\bf+[\s*._~^#@$%&/\\|!?\-+=0-9]*[u*]+[\s*._~^#@$%&/\\|!?\-+=0-9]*[c*]*[\s*._~^#@$%&/\\|!?\-+=0-9]*k+\b/i,
        /\bs+[\s*._~^#@$%&/\\|!?\-+=0-9]*[h*]+[\s*._~^#@$%&/\\|!?\-+=0-9]*[i*!1]+[\s*._~^#@$%&/\\|!?\-+=0-9]*t+\b/i,
        /\bb+[\s*._~^#@$%&/\\|!?\-+=0-9]*[i*!1]+[\s*._~^#@$%&/\\|!?\-+=0-9]*t+[\s*._~^#@$%&/\\|!?\-+=0-9]*c+[\s*._~^#@$%&/\\|!?\-+=0-9]*h+\b/i,
        /\bc+[\s*._~^#@$%&/\\|!?\-+=0-9]*[u*]+[\s*._~^#@$%&/\\|!?\-+=0-9]*n+[\s*._~^#@$%&/\\|!?\-+=0-9]*t+\b/i,
        /\ba+[\s*._~^#@$%&/\\|!?\-+=0-9]*s+[\s*._~^#@$%&/\\|!?\-+=0-9]*s+[\s*._~^#@$%&/\\|!?\-+=0-9]*h+[\s*._~^#@$%&/\\|!?\-+=0-9]*o+[\s*._~^#@$%&/\\|!?\-+=0-9]*l+[\s*._~^#@$%&/\\|!?\-+=0-9]*e+\b/i,
        /\bj+e+n+d+e+h?/i,
        /\bd+a+y+[o|u]+s+/i,
        /\bk+o+s+k+e+s+h+/i
    ];

    const _stripSymbols = s => s.replace(/[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]+/gu, '');
    const _collapseRepeats = s => s.replace(/(.)\1+/gu, '$1');
    const _toPhonetic = s => s.replace(/ص/g, 'س');

    const _rawPersianList = [
        "کیر", "کسکش", "کس کش", "کوسکش", "کوس کش", "کصکش", "کص کش", "کوصکش", "کوص کش",
        "کونی", "کوص", "کص", "کوس", "کون", "جنده", "قحبه",
        "مادرجنده", "مادر جنده", "خواهرجنده", "خواهر جنده", "پدر سگ", "پدرسگ", "پدرصلواتی",
        "دیوث", "بی ناموس", "بی‌ناموس", "بیناموس", "حرامزاده", "حرومزاده", "حروم زاده", "حرام زاده",
        "سیکتیر", "سیک تیر", "گوه", "عن", "لاشی", "لاشخور", "پفیوز", "کثافت", "بی شرف", "بی‌شرف",
        "بیشرف", "مادرقحبه", "مادر قحبه", "مادر قهوه", "مادرقهوه", "کیرم", "کیرت", "کیری",
        "کسخل", "کس خل", "کصخل", "کص خل", "کسمغز", "کس مغز", "کصمغز", "کص مغز",
        "کسشعر", "کس شعر", "کسشر", "کس شر", "کصشعر", "کص شعر", "کصشر", "کص شر", "کصش", "کسش",
        "گه نخور", "خفه شو", "کره خر", "تخم سگ", "تخمسگ", "گاایدم", "گاییدم", "میگام", "بگام",
        "ممه", "کوندوز", "کونده", "اوبی", "بی پدر", "بی‌پدر", "پدرسوخته", "پدر سوخته",
        "کسلیس", "کصلیس", "کونکش", "کون کش"
    ];

    const _precomputedPersianTokens = _rawPersianList.map(p => {
        const clean = _stripSymbols(p);
        return {
            raw: p,
            clean: clean,
            phonetic: _toPhonetic(clean),
            isPhrase: p.includes(' '),
            normPhrase: p.includes(' ') ? p.replace(/\s+/g, ' ') : null
        };
    });

    const _precomputedPhrases = _precomputedPersianTokens.filter(p => p.isPhrase);

    const _finglishList = [
        "kos", "koss", "kose", "koseh", "koskesh", "koskhol", "koskhel", "kir", "keer", "kiri", "kiram", "koon",
        "kooni", "jende", "jendeh", "madarjende", "khaharjende", "dayoos", "dayus", "dayous",
        "binamoos", "haroomzade", "haromzade", "siktir", "sikter", "lashi", "bisharaf",
        "pedarsag", "pedar sag", "goh", "gohkhor", "gayidam", "gayedam", "fuck", "shit", "bitch", "cunt", "asshole"
    ];

    const _vulgarSuffixes = ["", "ها", "هاش", "های", "ه", "ی", "م", "ت", "ش", "مان", "تان", "شان", "تون", "مون", "ان", "ا"];
    const _hasPrefixVulgar = (tok, term) => {
        if (tok.startsWith(term)) {
            const sfx = tok.substring(term.length);
            return _vulgarSuffixes.includes(sfx);
        }
        return false;
    };

    function _fastCheckClientVulgar(lowered) {
        if (_vulgarPatterns.some(rx => rx.test(lowered))) return true;

        const tokens = lowered.split(/\s+/);
        let singleCharSeq = '';

        for (let i = 0; i < tokens.length; i++) {
            const tok = tokens[i];
            const stripped = _stripSymbols(tok);
            const collapsed = _collapseRepeats(stripped);
            const phonetic = _toPhonetic(collapsed);

            for (let j = 0; j < _precomputedPersianTokens.length; j++) {
                const p = _precomputedPersianTokens[j];
                const pClean = p.clean;
                const pPhonetic = p.phonetic;

                if (stripped === pClean || collapsed === pClean || phonetic === pPhonetic) return true;
                if (_hasPrefixVulgar(stripped, pClean) || _hasPrefixVulgar(collapsed, pClean) || _hasPrefixVulgar(phonetic, pPhonetic)) return true;
            }

            for (let k = 0; k < _finglishList.length; k++) {
                const f = _finglishList[k];
                if (stripped === f || collapsed === f) return true;
                if (f.length >= 4 && (stripped.startsWith(f) || collapsed.startsWith(f))) return true;
            }

            if (stripped.length === 1) {
                singleCharSeq += stripped;
            } else if (singleCharSeq.length > 0) {
                const seqCol = _collapseRepeats(singleCharSeq);
                const seqPhon = _toPhonetic(seqCol);
                for (let j = 0; j < _precomputedPersianTokens.length; j++) {
                    const p = _precomputedPersianTokens[j];
                    if (singleCharSeq === p.clean || seqCol === p.clean || seqPhon === p.phonetic) return true;
                }
                singleCharSeq = '';
            }
        }

        if (singleCharSeq.length > 0) {
            const seqCol = _collapseRepeats(singleCharSeq);
            const seqPhon = _toPhonetic(seqCol);
            for (let j = 0; j < _precomputedPersianTokens.length; j++) {
                const p = _precomputedPersianTokens[j];
                if (singleCharSeq === p.clean || seqCol === p.clean || seqPhon === p.phonetic) return true;
            }
        }

        const normalizedSentence = lowered.replace(/[\s*._~^#@$%&/\\|!?\-+=×÷·•…—–]+/gu, ' ').trim();
        for (let m = 0; m < _precomputedPhrases.length; m++) {
            if (normalizedSentence.includes(_precomputedPhrases[m].normPhrase)) return true;
        }

        return false;
    }

    const LEGAL_WARNING_HTML = `
        <div class="legal-warning-box">
            <div class="legal-warning-header">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg>
                <span>اخطار حقوقی و امنیتی بسیار مهم</span>
            </div>
            <div class="legal-warning-body">
                متن ارسالی شما حاوی الفاظ نامتعارف، توهین‌آمیز یا مصادیق توهین به اشخاص و کارکنان دولت می‌باشد. سامانه از پذیرش این پیام معذور است.<br>
                بر اساس <strong>ماده ۶۰۸ و ۶۰۹ قانون مجازات اسلامی</strong> و مقررات جرایم رایانه‌ای، هرگونه توهین، افترا و هتک حیثیت در سامانه‌های رسمی کشور، پیگرد قانونی به همراه داشته و مشخصات فنی مرتکب جهت رسیدگی به <strong>مراجع ذی‌صلاح قضایی و امنیتی</strong> منعکس خواهد گردید. لطفاً گزارش خود را با رعایت موازین قانونی و اداری بازنویسی فرمایید.
            </div>
        </div>
    `;

    function showConfirmDialog() {
        const category = document.getElementById('category');
        const desc = descTextarea?.value || '';
        const descPreview = desc.length > 120 ? desc.substring(0, 120) + '...' : desc;

        let attachmentSummary = 'ندارد';
        if (selectedFiles.length === 1) {
            attachmentSummary = `${escapeHtml(selectedFiles[0].name)} (${formatFileSize(selectedFiles[0].size)})`;
        } else if (selectedFiles.length > 1) {
            const totalBytes = selectedFiles.reduce((s, f) => s + f.size, 0);
            const names = selectedFiles.map(f => escapeHtml(f.name)).join('، ');
            attachmentSummary = `${toPersianNum(selectedFiles.length)} فایل (مجموعاً ${formatFileSize(totalBytes)}): ${names}`;
        }

        const summaryHtml = `
            <div class="confirm-summary">
                <div class="confirm-summary-item">
                    <span class="confirm-summary-label">موضوع:</span>
                    <span class="confirm-summary-value">${escapeHtml(category?.options[category.selectedIndex]?.text || 'نامشخص')}</span>
                </div>
                <div class="confirm-summary-item">
                    <span class="confirm-summary-label">شرح گزارش:</span>
                    <span class="confirm-summary-value">${escapeHtml(descPreview || 'بدون شرح')}</span>
                </div>
                <div class="confirm-summary-item">
                    <span class="confirm-summary-label">فایل‌های پیوست:</span>
                    <span class="confirm-summary-value">${attachmentSummary}</span>
                </div>
            </div>
        `;

        if (typeof window.showConfirmDialog === 'function') {
            return window.showConfirmDialog({
                title: 'بررسی نهایی قبل از ارسال گزارش',
                description: 'لطفاً پیش از ارسال نهایی، مشخصات گزارش محرمانه خود را به دقت بررسی فرمایید.',
                htmlContent: summaryHtml,
                confirmText: 'تأیید و ارسال گزارش',
                cancelText: 'بازگشت و ویرایش',
                variant: 'primary',
                iconType: 'check-circle'
            });
        }
        return Promise.resolve(window.confirm('آیا از ارسال گزارش اطمینان دارید؟'));
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!validateCurrentStep()) return;

        const descTrimmed = descTextarea?.value?.trim() || '';
        if (descTrimmed.length < MIN_REPORT_DESC_LENGTH) {
            currentStep = 2;
            updateStepTracker();
            descTextarea.focus();
            descTextarea.classList.add('error-pulse');
            setTimeout(() => descTextarea.classList.remove('error-pulse'), 1200);
            showToast(`متن شرح گزارش بسیار کوتاه است؛ لطفاً حداقل ۵۰ کاراکتر شرح و جزئیات وارد فرمایید (تعداد فعلی: ${toPersianNum(descTrimmed.length)} کاراکتر).`, 'warning');
            return;
        }

        const descVal = descTextarea?.value || '';
        const nameVal = document.getElementById('reporter_name')?.value || '';

        if (checkClientVulgarLanguage(descVal) || checkClientVulgarLanguage(nameVal)) {
            responseBox.innerHTML = LEGAL_WARNING_HTML;
            responseBox.style.display = 'block';
            responseBox.scrollIntoView({ behavior: getScrollBehavior(), block: 'center' });
            loadCaptcha('submit-captcha-img', 'submit_captcha_id', 'submit_captcha_answer');
            return;
        }

        const confirmed = await showConfirmDialog();
        if (!confirmed) return;

        setBtnLoading(submitBtn, true, 'ثبت گزارش');
        responseBox.style.display = 'none';
        responseBox.className = 'response-box';

        const categorySelectEl = document.getElementById('category');
        const submittedReceiptMeta = {
            category: categorySelectEl?.options[categorySelectEl.selectedIndex]?.text?.trim() || 'عمومی و سایر موضوعات',
            reporterName: document.getElementById('reporter_name')?.value?.trim() || '',
            reporterPhone: document.getElementById('reporter_phone')?.value?.trim() || '',
            fileCount: selectedFiles.length,
            submissionDate: new Date()
        };

        const formData = new FormData(form);
        formData.delete('evidence');
        for (const file of selectedFiles) {
            formData.append('evidence', file, file.name);
        }

        try {

            const response = await fetchWithTimeout('/api/report', {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                const errorText = await response.text();
                if (errorText.includes('اخطار حقوقی و امنیتی') || errorText.includes('ماده ۶۰۸')) {
                    responseBox.innerHTML = LEGAL_WARNING_HTML;
                    responseBox.style.display = 'block';
                    responseBox.scrollIntoView({ behavior: getScrollBehavior(), block: 'center' });
                    loadCaptcha('submit-captcha-img', 'submit_captcha_id', 'submit_captcha_answer');
                    return;
                }
                throw new Error(errorText || 'خطا در برقراری ارتباط با سرور.');
            }

            const data = await response.json();

            if (data.status === 'success') {

                populateOfficialReceipt({
                    tracking_code: data.tracking_code,
                    category: submittedReceiptMeta.category,
                    type: (submittedReceiptMeta.reporterName || submittedReceiptMeta.reporterPhone) ? 'با هویت (محرمانه)' : 'ناشناس (محرمانه)',
                    reporter: submittedReceiptMeta.reporterName || 'محفوظ (ثبت ناشناس)',
                    phone: submittedReceiptMeta.reporterPhone ? toPersianNum(submittedReceiptMeta.reporterPhone) : 'ثبت نشده',
                    attachments: submittedReceiptMeta.fileCount > 0 ? `${toPersianNum(submittedReceiptMeta.fileCount)} فایل پیوست` : 'فاقد فایل پیوست',
                    timestamp: submittedReceiptMeta.submissionDate
                });

                form.classList.add('fade-out-anim');

                setTimeout(() => {
                    form.classList.add('d-none');
                    form.classList.remove('fade-out-anim');

                    const successScreen = document.getElementById('success-screen');
                    const trackingEl = document.getElementById('final-tracking-code');
                    if (trackingEl) trackingEl.textContent = data.tracking_code;
                    successScreen?.classList.remove('d-none');
                    const successVideo = document.getElementById('successMotionVideo');
                    if (successVideo) {
                        successVideo.currentTime = 0;
                        successVideo.playbackRate = 1.25;
                        successVideo.play().catch(() => {});
                    }
                    if (window.TatweelTypography) window.TatweelTypography.recheckOverflow();

                    form.reset();
                    clearFileInput();
                    currentStep = 1;
                    updateStepTracker();
                    clearDraft();
                    loadCaptcha('submit-captcha-img', 'submit_captcha_id', 'submit_captcha_answer');
                    showToast('گزارش شما با موفقیت ثبت و رمزنگاری شد.', 'success', 5000);
                }, 250);
            } else {
                throw new Error('پاسخ نامعتبر از سرور.');
            }

        } catch (error) {
            responseBox.classList.add('error');
            responseBox.textContent = `خطا: ${error.message}`;
            responseBox.style.display = 'block';
            loadCaptcha('submit-captcha-img', 'submit_captcha_id', 'submit_captcha_answer');
        } finally {
            setBtnLoading(submitBtn, false, 'ثبت گزارش');
        }
    });

    const copyTrackingBtn = document.getElementById('copyTrackingBtn');
    const copyBtnText = document.getElementById('copyBtnText');
    const finalTrackingCode = document.getElementById('final-tracking-code');

    if (copyTrackingBtn && finalTrackingCode) {
        copyTrackingBtn.addEventListener('click', async () => {
            const code = finalTrackingCode.textContent.trim();
            if (!code) return;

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

                copyTrackingBtn.classList.add('copied');
                if (copyBtnText) copyBtnText.textContent = 'کپی شد!';

                setTimeout(() => {
                    copyTrackingBtn.classList.remove('copied');
                    if (copyBtnText) copyBtnText.textContent = 'کپی کد';
                }, 2000);
            } catch (err) {
                console.error('Failed to copy text: ', err);
            }
        });
    }

    const goToTrackingLink = document.getElementById('goToTrackingLink');
    if (goToTrackingLink) {
        goToTrackingLink.addEventListener('click', (e) => {
            e.preventDefault();
            const trackCodeInput = document.getElementById('track_code_input');
            if (finalTrackingCode && trackCodeInput) {
                const code = finalTrackingCode.textContent.trim();
                if (code) {
                    trackCodeInput.value = code;
                    trackCodeInput.dispatchEvent(new Event('input', { bubbles: true }));
                }
            }
            tabTrack?.click();
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        });
    }

    const PERSIAN_KEY_TO_EN = {
        'ض': 'Q', 'ص': 'W', 'ث': 'E', 'ق': 'R', 'ف': 'T', 'غ': 'Y', 'ع': 'U', 'ه': 'I', 'خ': 'O', 'ح': 'P',
        'ش': 'A', 'س': 'S', 'ی': 'D', 'ي': 'D', 'ب': 'F', 'ل': 'G', 'ا': 'H', 'آ': 'H', 'ت': 'J', 'ن': 'K', 'م': 'L',
        'ظ': 'Z', 'ط': 'X', 'ز': 'C', 'ژ': 'C', 'ر': 'V', 'ذ': 'B', 'د': 'N', 'پ': 'M',
        'ک': 'K', 'ك': 'K', 'گ': 'G', 'و': 'V', 'ة': 'J', 'ؤ': 'W', 'إ': 'H', 'أ': 'G', 'ء': 'X', 'ئ': 'M', 'ۀ': 'I',
        '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
        '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9'
    };

    function isTouchOrMobileDevice() {
        return window.matchMedia('(pointer: coarse)').matches ||
            /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    }

    let isMobileKeyboardAlertOpen = false;

    async function showMobileKeyboardAlert() {
        if (isMobileKeyboardAlertOpen) return;
        isMobileKeyboardAlertOpen = true;
        const targetInput = document.getElementById('track_code_input');
        if (targetInput) targetInput.blur();
        if (typeof window.showConfirmDialog === 'function') {
            await window.showConfirmDialog({
                title: 'صفحه‌کلید انگلیسی الزامی است',
                description: 'کد پیگیری پرونده تنها شامل حروف و اعداد انگلیسی می‌باشد. لطفاً برای ثبت کد، زبان صفحه‌کلید گوشی خود را به انگلیسی (EN) تغییر دهید.',
                confirmText: 'متوجه شدم',
                singleButton: true,
                variant: 'warning',
                iconType: 'keyboard'
            });
        } else {
            alert('کد پیگیری تنها شامل حروف و اعداد انگلیسی می‌باشد. لطفاً زبان صفحه‌کلید گوشی خود را به انگلیسی تغییر دهید.');
        }
        isMobileKeyboardAlertOpen = false;
        setTimeout(() => {
            targetInput?.focus();
        }, 120);
    }

    function transliterateTrackingInputDesktop(inputEl) {
        if (!inputEl) return;
        const val = inputEl.value;
        const start = inputEl.selectionStart;
        const end = inputEl.selectionEnd;
        let mapped = '';
        let hasTrans = false;

        for (let i = 0; i < val.length; i++) {
            const ch = val[i];
            if (PERSIAN_KEY_TO_EN[ch]) {
                mapped += PERSIAN_KEY_TO_EN[ch];
                hasTrans = true;
            } else if (/[a-zA-Z0-9\-_]/.test(ch)) {
                const upper = ch.toUpperCase();
                mapped += upper;
                if (ch !== upper) hasTrans = true;
            } else {
                hasTrans = true;
            }
        }

        if (hasTrans || val !== mapped) {
            inputEl.value = mapped;
            if (typeof start === 'number' && typeof end === 'number') {
                const newPos = Math.min(start, mapped.length);
                inputEl.setSelectionRange(newPos, newPos);
            }
        }
    }

    const pasteTrackingBtn = document.getElementById('pasteTrackingBtn');
    const pasteBtnText = document.getElementById('pasteBtnText');
    const trackCodeInput = document.getElementById('track_code_input');

    if (pasteTrackingBtn && trackCodeInput) {
        pasteTrackingBtn.addEventListener('click', async () => {
            try {
                if (navigator.clipboard && navigator.clipboard.readText) {
                    const clipText = await navigator.clipboard.readText();
                    if (clipText && clipText.trim()) {
                        let text = clipText.trim();
                        if (isTouchOrMobileDevice()) {
                            if (/[^\x00-\x7F]/.test(text)) {
                                text = text.replace(/[^\x00-\x7F]/g, '');
                                showMobileKeyboardAlert();
                            }
                        } else {
                            let mapped = '';
                            for (let i = 0; i < text.length; i++) {
                                const ch = text[i];
                                if (PERSIAN_KEY_TO_EN[ch]) mapped += PERSIAN_KEY_TO_EN[ch];
                                else if (/[a-zA-Z0-9\-_]/.test(ch)) mapped += ch.toUpperCase();
                            }
                            text = mapped;
                        }

                        trackCodeInput.value = text.toUpperCase();
                        trackCodeInput.dispatchEvent(new Event('input', { bubbles: true }));
                        trackCodeInput.focus();

                        pasteTrackingBtn.classList.add('pasted');
                        if (pasteBtnText) pasteBtnText.textContent = 'جای‌گذاری شد!';

                        setTimeout(() => {
                            pasteTrackingBtn.classList.remove('pasted');
                            if (pasteBtnText) pasteBtnText.textContent = 'جای‌گذاری سریع';
                        }, 2000);
                    }
                } else {
                    trackCodeInput.focus();
                    trackCodeInput.select();
                }
            } catch (err) {
                console.warn('Clipboard read error or permission denied:', err);
                trackCodeInput.focus();
            }
        });
    }

    document.getElementById('printReceiptBtn')?.addEventListener('click', () => {
        const activeTracking = document.getElementById('final-tracking-code')?.textContent?.trim();
        const receiptTracking = document.getElementById('receipt-tracking-code')?.textContent?.trim();
        if (activeTracking && (!receiptTracking || receiptTracking === 'CZRLUUTM2XKMNCD3')) {
            populateOfficialReceipt({
                tracking_code: activeTracking,
                category: 'عمومی و سایر موضوعات',
                type: 'محرمانه',
                reporter: 'محفوظ (ثبت ناشناس)',
                phone: 'ثبت نشده',
                attachments: 'فاقد فایل پیوست'
            });
        }
        window.print();
    });

    document.getElementById('newReportBtn')?.addEventListener('click', () => {
        const successScreen = document.getElementById('success-screen');
        successScreen?.classList.add('fade-out-anim');

        setTimeout(() => {
            const successVideo = document.getElementById('successMotionVideo');
            if (successVideo) {
                successVideo.pause();
                successVideo.currentTime = 0;
            }
            successScreen?.classList.add('d-none');
            successScreen?.classList.remove('fade-out-anim');

            form.classList.remove('d-none');
            responseBox.style.display = 'none';
            loadCaptcha('submit-captcha-img', 'submit_captcha_id', 'submit_captcha_answer');
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        }, 250);
    });

    const topNavBar = document.getElementById('topNavBar');
    const tabSubmit = document.getElementById('tab-submit');
    const tabTrack = document.getElementById('tab-track');
    const landingSection = document.getElementById('landingSection');
    const submitSection = document.getElementById('submitSection');
    const trackingSection = document.getElementById('trackingSection');
    const btnBackToHome = document.getElementById('btnBackToHome');

    function switchView(viewName) {
        const headerSubtitleRow = document.getElementById('headerSubtitleRow');
        const topNavAnchor = document.getElementById('topNavAnchor');
        if (viewName === 'home') {
            topNavBar?.classList.add('d-none');
            topNavAnchor?.classList.add('d-none');
            topNavBar?.classList.remove('is-sticky-top');
            topNavAnchor?.classList.remove('has-sticky');
            headerSubtitleRow?.classList.add('is-home-view');
            landingSection?.classList.remove('d-none');
            submitSection?.classList.add('d-none');
            trackingSection?.classList.add('d-none');
            if (window.location.hash) {
                history.replaceState(null, '', window.location.pathname + window.location.search);
            }
            if (typeof updateLandingStickyBar === 'function') {
                updateLandingStickyBar();
            }
        } else if (viewName === 'submit') {
            landingSection?.classList.add('d-none');
            headerSubtitleRow?.classList.remove('is-home-view');
            topNavAnchor?.classList.remove('d-none');
            topNavBar?.classList.remove('d-none');
            tabSubmit?.classList.add('active');
            tabTrack?.classList.remove('active');
            submitSection?.classList.remove('d-none');
            trackingSection?.classList.add('d-none');
            const successScreen = document.getElementById('success-screen');
            const isSuccessVisible = successScreen && !successScreen.classList.contains('d-none');
            if (!isSuccessVisible) {
                loadCaptcha('submit-captcha-img', 'submit_captcha_id', 'submit_captcha_answer');
            } else {
                const successVideo = document.getElementById('successMotionVideo');
                if (successVideo) {
                    successVideo.currentTime = 0;
                    successVideo.playbackRate = 1.25;
                    successVideo.play().catch(() => {});
                }
            }
            if (typeof updateLandingStickyBar === 'function') {
                updateLandingStickyBar();
            }
            if (typeof updateTopNavStickyBar === 'function') {
                updateTopNavStickyBar();
            }
        } else if (viewName === 'track') {
            landingSection?.classList.add('d-none');
            headerSubtitleRow?.classList.remove('is-home-view');
            topNavAnchor?.classList.remove('d-none');
            topNavBar?.classList.remove('d-none');
            tabTrack?.classList.add('active');
            tabSubmit?.classList.remove('active');
            submitSection?.classList.add('d-none');
            trackingSection?.classList.remove('d-none');
            loadCaptcha('track-captcha-img', 'track_captcha_id', 'track_captcha_answer');
            if (typeof updateLandingStickyBar === 'function') {
                updateLandingStickyBar();
            }
            if (typeof updateTopNavStickyBar === 'function') {
                updateTopNavStickyBar();
            }
        }
        if (window.TatweelTypography) window.TatweelTypography.recheckOverflow();
    }

    function navigateToHome() {
        switchView('home');
        window.scrollTo({ top: 0, behavior: getScrollBehavior() });
    }

    if (btnBackToHome) {
        btnBackToHome.addEventListener('click', navigateToHome);
    }

    const headerCrest = document.getElementById('headerCrest');
    if (headerCrest) {
        headerCrest.addEventListener('click', navigateToHome);
        headerCrest.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                navigateToHome();
            }
        });
    }

    const headerBrandTitle = document.getElementById('headerBrandTitle');
    if (headerBrandTitle) {
        headerBrandTitle.addEventListener('click', navigateToHome);
        headerBrandTitle.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                navigateToHome();
            }
        });
    }

    if (tabSubmit) {
        tabSubmit.addEventListener('click', () => {
            switchView('submit');
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        });
    }

    if (tabTrack) {
        tabTrack.addEventListener('click', () => {
            switchView('track');
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        });
    }

    const btnLandingStartReport = document.getElementById('btnLandingStartReport');
    if (btnLandingStartReport) {
        btnLandingStartReport.addEventListener('click', () => {
            switchView('submit');
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        });
    }

    const btnLandingTrackReport = document.getElementById('btnLandingTrackReport');
    if (btnLandingTrackReport) {
        btnLandingTrackReport.addEventListener('click', () => {
            switchView('track');
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        });
    }

    const btnLandingOpenFaq = document.getElementById('btnLandingOpenFaq');
    if (btnLandingOpenFaq) {
        btnLandingOpenFaq.addEventListener('click', openGuidelinesDrawer);
    }

    const stickyBtnStartReport = document.getElementById('stickyBtnStartReport');
    if (stickyBtnStartReport) {
        stickyBtnStartReport.addEventListener('click', () => {
            switchView('submit');
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        });
    }

    const stickyBtnTrackReport = document.getElementById('stickyBtnTrackReport');
    if (stickyBtnTrackReport) {
        stickyBtnTrackReport.addEventListener('click', () => {
            switchView('track');
            window.scrollTo({ top: 0, behavior: getScrollBehavior() });
        });
    }

    const stickyBtnFaq = document.getElementById('stickyBtnFaq');
    if (stickyBtnFaq) {
        stickyBtnFaq.addEventListener('click', openGuidelinesDrawer);
    }

    const tabScopeHerasat = document.getElementById('tabScopeHerasat');
    const tabScopeExternal = document.getElementById('tabScopeExternal');
    const scopeCardHerasat = document.getElementById('scopeCardHerasat');
    const scopeCardExternal = document.getElementById('scopeCardExternal');

    function syncNavActionsPosition() {
        const btnHome = document.getElementById('btnBackToHome');
        const btnFaq = document.getElementById('openDrawerBtn');
        const headerHomeSlot = document.getElementById('headerHomeSlot');
        const headerFaqSlot = document.getElementById('headerFaqSlot');
        const topNavActions = document.getElementById('topNavActions');

        if (!btnHome || !btnFaq || !headerHomeSlot || !headerFaqSlot || !topNavActions) return;

        if (window.innerWidth <= 860) {
            if (headerHomeSlot.firstElementChild !== btnHome) {
                headerHomeSlot.appendChild(btnHome);
            }
            if (headerFaqSlot.firstElementChild !== btnFaq) {
                headerFaqSlot.appendChild(btnFaq);
            }
        } else {
            if (!topNavActions.contains(btnHome)) {
                topNavActions.appendChild(btnHome);
            }
            if (!topNavActions.contains(btnFaq)) {
                topNavActions.appendChild(btnFaq);
            }
        }
    }

    function updateTopNavStickyBar() {
        const anchor = document.getElementById('topNavAnchor');
        const bar = document.getElementById('topNavBar');
        const landing = document.getElementById('landingSection');
        if (!anchor || !bar) return;
        if (landing && !landing.classList.contains('d-none')) {
            bar.classList.remove('is-sticky-top');
            anchor.classList.remove('has-sticky');
            return;
        }
        if (window.innerWidth > 860) {
            bar.classList.remove('is-sticky-top');
            anchor.classList.remove('has-sticky');
            return;
        }

        const anchorRect = anchor.getBoundingClientRect();
        if (anchorRect.top <= 0) {
            if (!bar.classList.contains('is-sticky-top')) {
                bar.classList.add('is-sticky-top');
                anchor.classList.add('has-sticky');
            }
        } else {
            if (bar.classList.contains('is-sticky-top')) {
                bar.classList.remove('is-sticky-top');
                anchor.classList.remove('has-sticky');
            }
        }
    }

    function updateLandingStickyBar() {
        const anchor = document.getElementById('landingCtaAnchor');
        const bar = document.getElementById('landingStickyBar');
        const landing = document.getElementById('landingSection');
        if (!anchor || !bar || !landing || landing.classList.contains('d-none')) {
            if (bar && bar.classList.contains('is-sticky')) {
                bar.classList.remove('is-sticky');
            }
            return;
        }

        const anchorRect = anchor.getBoundingClientRect();
        const barHeight = bar.offsetHeight || 52;
        const threshold = window.innerHeight - barHeight + 2;

        if (anchorRect.top > threshold) {
            if (!bar.classList.contains('is-sticky')) {
                bar.classList.add('is-sticky');
            }
        } else {
            if (bar.classList.contains('is-sticky')) {
                bar.classList.remove('is-sticky');
            }
        }
    }

    let stickyRafId = null;
    function onUnifiedScroll() {
        if (stickyRafId) return;
        stickyRafId = requestAnimationFrame(() => {
            stickyRafId = null;
            if (typeof updateLandingStickyBar === 'function') {
                updateLandingStickyBar();
            }
            if (typeof updateTopNavStickyBar === 'function') {
                updateTopNavStickyBar();
            }
        });
    }

    window.addEventListener('scroll', onUnifiedScroll, { passive: true });
    window.addEventListener('resize', () => {
        syncNavActionsPosition();
        onUnifiedScroll();
    }, { passive: true });

    if (tabScopeHerasat && tabScopeExternal && scopeCardHerasat && scopeCardExternal) {
        tabScopeHerasat.addEventListener('click', () => {
            tabScopeHerasat.classList.add('active');
            tabScopeHerasat.setAttribute('aria-selected', 'true');
            tabScopeExternal.classList.remove('active');
            tabScopeExternal.setAttribute('aria-selected', 'false');

            scopeCardHerasat.classList.add('active');
            scopeCardExternal.classList.remove('active');
            updateLandingStickyBar();
        });

        tabScopeExternal.addEventListener('click', () => {
            tabScopeExternal.classList.add('active');
            tabScopeExternal.setAttribute('aria-selected', 'true');
            tabScopeHerasat.classList.remove('active');
            tabScopeHerasat.setAttribute('aria-selected', 'false');

            scopeCardExternal.classList.add('active');
            scopeCardHerasat.classList.remove('active');
            updateLandingStickyBar();
        });
    }

    syncNavActionsPosition();
    if (window.location.hash === '#trackingSection' || window.location.hash === '#track') {
        switchView('track');
    } else if (window.location.hash === '#submit' || window.location.hash === '#submitSection') {
        switchView('submit');
    } else {
        switchView('home');
    }
    updateLandingStickyBar();
    updateTopNavStickyBar();

    const openDrawerBtn = document.getElementById('openDrawerBtn');
    const closeDrawerBtn = document.getElementById('closeDrawerBtn');
    const guidelinesDrawer = document.getElementById('guidelinesDrawer');
    let drawerCloseTimeout = null;

    if (window.history && window.history.state && window.history.state.faqDrawerOpen) {
        window.history.replaceState(null, '');
    }

    function openGuidelinesDrawer(options) {
        const fromHistory = options === true;
        if (drawerCloseTimeout) {
            clearTimeout(drawerCloseTimeout);
            drawerCloseTimeout = null;
        }

        if (guidelinesDrawer) {
            guidelinesDrawer.classList.remove('is-closing');
            guidelinesDrawer.classList.remove('d-none');
            document.body.style.overflow = 'hidden';
            const panel = guidelinesDrawer.querySelector('.drawer-panel');
            if (panel) {
                panel.scrollTop = 0;
            }
            if (!fromHistory) {
                try {
                    window.history.pushState({ faqDrawerOpen: true }, '');
                } catch (e) {}
            }
        }
    }

    function closeGuidelinesDrawer(options) {
        const fromHistory = options === true;
        if (guidelinesDrawer && !guidelinesDrawer.classList.contains('d-none') && !guidelinesDrawer.classList.contains('is-closing')) {
            guidelinesDrawer.classList.add('is-closing');
            document.body.style.overflow = '';
            if (drawerCloseTimeout) clearTimeout(drawerCloseTimeout);
            drawerCloseTimeout = setTimeout(() => {
                guidelinesDrawer.classList.add('d-none');
                guidelinesDrawer.classList.remove('is-closing');
                drawerCloseTimeout = null;
            }, 200);
            if (!fromHistory && window.history && window.history.state && window.history.state.faqDrawerOpen) {
                window.history.back();
            }
        }
    }

    if (openDrawerBtn) openDrawerBtn.addEventListener('click', openGuidelinesDrawer);
    if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', closeGuidelinesDrawer);

    if (guidelinesDrawer) {
        guidelinesDrawer.addEventListener('click', (e) => {
            if (e.target === guidelinesDrawer) closeGuidelinesDrawer();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !guidelinesDrawer.classList.contains('d-none')) {
                closeGuidelinesDrawer();
            }
        });
    }

    window.addEventListener('popstate', () => {
        if (guidelinesDrawer && !guidelinesDrawer.classList.contains('d-none')) {
            closeGuidelinesDrawer(true);
        }
    });

    const faqItems = document.querySelectorAll('.faq-accordion-item');
    faqItems.forEach((item) => {
        const header = item.querySelector('.faq-accordion-header');
        if (header) {
            header.addEventListener('click', () => {
                const isOpen = item.classList.contains('open');

                faqItems.forEach((other) => {
                    if (other !== item) {
                        other.classList.remove('open');
                        other.querySelector('.faq-accordion-header')?.setAttribute('aria-expanded', 'false');
                    }
                });

                item.classList.toggle('open', !isOpen);
                header.setAttribute('aria-expanded', !isOpen ? 'true' : 'false');
            });
        }
    });

    document.getElementById('followup-captcha-refresh')?.addEventListener('click', () => {
        loadCaptcha('followup-captcha-img', 'followup_captcha_id', 'followup_captcha_answer');
    });

    function renderConversationThread(reportData) {
        const threadContainer = document.getElementById('track-conversation-container');
        const messagesList = document.getElementById('track-messages-list');
        const countBadge = document.getElementById('track-messages-count-badge');
        if (!threadContainer || !messagesList) return;

        messagesList.innerHTML = '';

        const allItems = [];

        if (reportData && Array.isArray(reportData.messages) && reportData.messages.length > 0) {
            let hasAdminInMessages = false;
            reportData.messages.forEach(msg => {
                const isRep = msg.sender_type === 'reporter';
                if (!isRep) hasAdminInMessages = true;
                allItems.push({
                    sender_type: msg.sender_type,
                    is_official_response: !isRep,
                    sender_title: isRep ? 'پیام تکمیلی شما' : 'پاسخ اداره حراست',
                    message: msg.message,
                    created_at: msg.created_at
                });
            });
            if (!hasAdminInMessages && reportData.admin_response && reportData.admin_response.trim() !== '') {
                allItems.push({
                    sender_type: 'admin',
                    is_official_response: true,
                    sender_title: 'پاسخ و نتیجه بررسی اداره حراست',
                    message: reportData.admin_response.trim(),
                    created_at: reportData.responded_at || reportData.created_at
                });
            }
        } else if (reportData && reportData.admin_response && reportData.admin_response.trim() !== '') {
            allItems.push({
                sender_type: 'admin',
                is_official_response: true,
                sender_title: 'پاسخ و نتیجه بررسی اداره حراست',
                message: reportData.admin_response.trim(),
                created_at: reportData.responded_at || reportData.created_at
            });
        }

        allItems.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));

        if (countBadge) {
            countBadge.textContent = allItems.length > 0 ? `${toPersianNum(allItems.length)} مورد ثبت‌شده` : 'فاقد پاسخ یا پیام تکمیلی';
        }

        threadContainer.classList.remove('d-none');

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
                        <div class="nexus-bubble-avatar ${avatarClass}" title="${escapeHtml(item.sender_title)}">
                            ${avatarSvg}
                        </div>
                        <div class="nexus-bubble-card ${bubbleCardClass}">
                            <div class="nexus-bubble-top">
                                <span class="nexus-bubble-sender">${escapeHtml(item.sender_title)}</span>
                                ${timeStr ? `<span class="nexus-bubble-timestamp">${timeStr}</span>` : ''}
                            </div>
                            <div class="nexus-bubble-body">${escapeHtml(item.message).replace(/\n/g, '<br>')}</div>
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
                <span class="nexus-chat-empty-title">هنوز پاسخی برای این گزارش ثبت نشده است</span>
                <span class="nexus-chat-empty-sub">گزارش شما در کارتابل امن حراست قرار دارد. به محض بررسی کارشناسان، نتیجه و پاسخ رسمی در این کارت به صورت گفتگو ثبت می‌گردد. همچنین در صورت تمایل می‌توانید از کادر زیر، توضیحات تکمیلی جدید ارسال فرمایید.</span>
            `;
            messagesList.appendChild(emptyCard);
        }
    }

    const btnSubmitFollowup = document.getElementById('btnSubmitFollowup');
    const followupInput = document.getElementById('followup-message-input');
    const followupStatusMsg = document.getElementById('followup-status-msg');

    if (btnSubmitFollowup) {
        btnSubmitFollowup.addEventListener('click', async () => {
            const code = trackInput.value.trim().toUpperCase();
            const message = followupInput?.value.trim();
            const captchaId = document.getElementById('followup_captcha_id')?.value;
            const captchaAns = document.getElementById('followup_captcha_answer')?.value;

            if (!code) {
                showToast('کد پیگیری معتبر نیست.', 'warning');
                return;
            }
            if (!message) {
                showToast('لطفاً متن پیام تکمیلی را وارد کنید.', 'warning');
                return;
            }

            if (checkClientVulgarLanguage(message)) {
                if (followupStatusMsg) {
                    followupStatusMsg.innerHTML = LEGAL_WARNING_HTML;
                    followupStatusMsg.style.display = 'block';
                }
                loadCaptcha('followup-captcha-img', 'followup_captcha_id', 'followup_captcha_answer');
                return;
            }

            if (!captchaAns) {
                showToast('لطفاً کد امنیتی را وارد کنید.', 'warning');
                return;
            }

            setBtnLoading(btnSubmitFollowup, true, 'ارسال پیام تکمیلی');
            if (followupStatusMsg) followupStatusMsg.style.display = 'none';

            const messagesList = document.getElementById('track-messages-list');
            const threadContainer = document.getElementById('track-conversation-container');
            const countBadge = document.getElementById('track-messages-count-badge');

            let optimisticBubble = null;
            if (messagesList && threadContainer) {
                threadContainer.classList.remove('d-none');
                const emptyCard = messagesList.querySelector('.nexus-chat-empty');
                if (emptyCard) emptyCard.remove();

                const userSvg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>';
                optimisticBubble = document.createElement('div');
                optimisticBubble.className = 'nexus-bubble-row nexus-row-reporter';
                optimisticBubble.id = 'optimistic-followup-row';
                optimisticBubble.innerHTML = `
                    <div class="nexus-bubble-unit">
                        <div class="nexus-bubble-avatar nexus-avatar-reporter" style="opacity: 0.7;">
                            ${userSvg}
                        </div>
                        <div class="nexus-bubble-card nexus-bubble-reporter" style="opacity: 0.82; border-style: dashed;">
                            <div class="nexus-bubble-top">
                                <span class="nexus-bubble-sender">پیام تکمیلی شما (در حال ارسال...)</span>
                                <span class="nexus-bubble-timestamp" style="display:inline-flex; align-items:center; gap:4px;">
                                    <span class="btn-spinner" style="width:10px; height:10px; display:inline-block; border-width:1.5px; border-color: rgba(255,255,255,0.3) transparent transparent transparent;"></span>
                                    ارسال
                                </span>
                            </div>
                            <div class="nexus-bubble-body">${escapeHtml(message).replace(/\n/g, '<br>')}</div>
                        </div>
                    </div>
                `;
                messagesList.appendChild(optimisticBubble);
                optimisticBubble.scrollIntoView({ behavior: getScrollBehavior(), block: 'nearest' });
            }

            try {

                const res = await fetchWithTimeout('/api/report/follow-up', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        tracking_code: code,
                        message: message,
                        captcha_id: captchaId,
                        captcha_answer: captchaAns
                    })
                });

                if (optimisticBubble && optimisticBubble.parentNode) {
                    optimisticBubble.remove();
                }

                if (!res.ok) {
                    const errText = await res.text();
                    if (errText.includes('اخطار حقوقی و امنیتی') || errText.includes('ماده ۶۰۸')) {
                        if (followupStatusMsg) {
                            followupStatusMsg.innerHTML = LEGAL_WARNING_HTML;
                            followupStatusMsg.style.display = 'block';
                        }
                        loadCaptcha('followup-captcha-img', 'followup_captcha_id', 'followup_captcha_answer');
                        return;
                    }
                    throw new Error(errText || 'خطا در ثبت پیام تکمیلی');
                }

                const data = await res.json();
                if (followupStatusMsg) {
                    followupStatusMsg.className = 'response-box success';
                    followupStatusMsg.textContent = data.message || 'پیام تکمیلی با موفقیت ثبت شد.';
                    followupStatusMsg.style.display = 'block';
                }

                if (followupInput) followupInput.value = '';
                document.getElementById('followup_captcha_answer').value = '';
                loadCaptcha('followup-captcha-img', 'followup_captcha_id', 'followup_captcha_answer');

                if (messagesList && threadContainer) {
                    const userSvg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>';
                    const row = document.createElement('div');
                    row.className = 'nexus-bubble-row nexus-row-reporter';
                    row.innerHTML = `
                        <div class="nexus-bubble-unit">
                            <div class="nexus-bubble-avatar nexus-avatar-reporter" title="پیام تکمیلی شما">
                                ${userSvg}
                            </div>
                            <div class="nexus-bubble-card nexus-bubble-reporter">
                                <div class="nexus-bubble-top">
                                    <span class="nexus-bubble-sender">پیام تکمیلی شما</span>
                                    <span class="nexus-bubble-timestamp">هم‌اکنون</span>
                                </div>
                                <div class="nexus-bubble-body">${escapeHtml(message).replace(/\n/g, '<br>')}</div>
                            </div>
                        </div>
                    `;
                    messagesList.appendChild(row);
                    row.scrollIntoView({ behavior: getScrollBehavior(), block: 'nearest' });

                    if (countBadge) {
                        const currentCount = messagesList.querySelectorAll('.nexus-bubble-row').length;
                        countBadge.textContent = `${toPersianNum(currentCount)} مورد ثبت‌شده`;
                    }
                }
            } catch (err) {
                if (optimisticBubble && optimisticBubble.parentNode) {
                    optimisticBubble.remove();
                }
                if (followupStatusMsg) {
                    followupStatusMsg.className = 'response-box error';
                    followupStatusMsg.textContent = err.message;
                    followupStatusMsg.style.display = 'block';
                }
                loadCaptcha('followup-captcha-img', 'followup_captcha_id', 'followup_captcha_answer');
            } finally {
                setBtnLoading(btnSubmitFollowup, false, 'ارسال پیام تکمیلی');
            }
        });
    }

    const trackForm = document.getElementById('trackForm');
    const trackInput = document.getElementById('track_code_input');
    const trackCaptchaAnswer = document.getElementById('track_captcha_answer');
    const trackCaptchaId = document.getElementById('track_captcha_id');
    const trackSubmitBtn = document.getElementById('trackSubmitBtn');
    const trackResultBox = document.getElementById('trackResultBox');
    const trackResultSkeleton = document.getElementById('trackResultSkeleton');
    const trackErrorBox = document.getElementById('trackErrorBox');

    function showTrackError(msg) {
        if (!trackErrorBox) return;
        trackErrorBox.className = 'response-box error';
        trackErrorBox.innerHTML = `
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M12 7.25C12.4142 7.25 12.75 7.58579 12.75 8V13C12.75 13.4142 12.4142 13.75 12 13.75C11.5858 13.75 11.25 13.4142 11.25 13V8C11.25 7.58579 11.5858 7.25 12 7.25Z" fill="currentColor"/><path d="M12 17C12.5523 17 13 16.5523 13 16C13 15.4477 12.5523 15 12 15C11.4477 15 11 15.4477 11 16C11 16.5523 11.4477 17 12 17Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M8.2944 4.47643C9.36631 3.11493 10.5018 2.25 12 2.25C13.4981 2.25 14.6336 3.11493 15.7056 4.47643C16.7598 5.81544 17.8769 7.79622 19.3063 10.3305L19.7418 11.1027C20.9234 13.1976 21.8566 14.8523 22.3468 16.1804C22.8478 17.5376 22.9668 18.7699 22.209 19.8569C21.4736 20.9118 20.2466 21.3434 18.6991 21.5471C17.1576 21.75 15.0845 21.75 12.4248 21.75H11.5752C8.91552 21.75 6.84239 21.75 5.30082 21.5471C3.75331 21.3434 2.52637 20.9118 1.79099 19.8569C1.03318 18.7699 1.15218 17.5376 1.65314 16.1804C2.14334 14.8523 3.07658 13.1977 4.25818 11.1027L4.69361 10.3307C6.123 7.79629 7.24019 5.81547 8.2944 4.47643ZM9.47297 5.40432C8.49896 6.64148 7.43704 8.51988 5.96495 11.1299L5.60129 11.7747C4.37507 13.9488 3.50368 15.4986 3.06034 16.6998C2.6227 17.8855 2.68338 18.5141 3.02148 18.9991C3.38202 19.5163 4.05873 19.8706 5.49659 20.0599C6.92858 20.2484 8.9026 20.25 11.6363 20.25H12.3636C15.0974 20.25 17.0714 20.2484 18.5034 20.0599C19.9412 19.8706 20.6179 19.5163 20.9785 18.9991C21.3166 18.5141 21.3773 17.8855 20.9396 16.6998C20.4963 15.4986 19.6249 13.9488 18.3987 11.7747L18.035 11.1299C16.5629 8.51987 15.501 6.64148 14.527 5.40431C13.562 4.17865 12.8126 3.75 12 3.75C11.1874 3.75 10.4379 4.17865 9.47297 5.40432Z" fill="currentColor"/></svg>
            <span>${escapeHtml(msg)}</span>
        `;
        trackErrorBox.style.display = 'flex';
        trackErrorBox.scrollIntoView({ behavior: getScrollBehavior(), block: 'nearest' });
    }

    trackInput?.addEventListener('beforeinput', (e) => {
        if (isTouchOrMobileDevice()) {
            if (e.data && /[^\x00-\x7F]/.test(e.data)) {
                e.preventDefault();
                showMobileKeyboardAlert();
            }
            return;
        }

        if (e.data) {
            let hasTrans = false;
            let mapped = '';
            for (let i = 0; i < e.data.length; i++) {
                const ch = e.data[i];
                if (PERSIAN_KEY_TO_EN[ch]) {
                    mapped += PERSIAN_KEY_TO_EN[ch];
                    hasTrans = true;
                } else if (/[a-zA-Z0-9\-_]/.test(ch)) {
                    const upper = ch.toUpperCase();
                    mapped += upper;
                    if (ch !== upper) hasTrans = true;
                } else {
                    hasTrans = true;
                }
            }
            if (hasTrans) {
                e.preventDefault();
                if (mapped) {
                    const start = trackInput.selectionStart;
                    const end = trackInput.selectionEnd;
                    const cur = trackInput.value;
                    const next = cur.slice(0, start) + mapped + cur.slice(end);
                    trackInput.value = next;
                    const nextPos = start + mapped.length;
                    trackInput.setSelectionRange(nextPos, nextPos);
                    trackInput.dispatchEvent(new Event('input', { bubbles: true }));
                }
            }
        }
    });

    trackInput?.addEventListener('input', () => {
        if (trackErrorBox && trackErrorBox.style.display !== 'none') {
            trackErrorBox.style.display = 'none';
        }

        if (isTouchOrMobileDevice()) {
            if (/[^\x00-\x7F]/.test(trackInput.value)) {
                trackInput.value = trackInput.value.replace(/[^\x00-\x7F]/g, '');
                showMobileKeyboardAlert();
            }
        } else {
            transliterateTrackingInputDesktop(trackInput);
        }
    });

    trackCaptchaAnswer?.addEventListener('input', () => {
        if (trackErrorBox && trackErrorBox.style.display !== 'none') {
            trackErrorBox.style.display = 'none';
        }
    });

    if (trackForm) {
        trackForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const code = trackInput.value.trim().toUpperCase();
            if (!code) {
                showTrackError('لطفاً کد پیگیری ۱۶ رقمی گزارش را وارد نمایید.');
                trackResultBox?.classList.add('d-none');
                const inputContainer = trackInput.closest('.tracking-input-box') || trackInput;
                inputContainer.classList.add('error-pulse');
                setTimeout(() => inputContainer.classList.remove('error-pulse'), 1200);
                trackInput.focus();
                showToast('لطفاً کد پیگیری ۱۶ رقمی گزارش را وارد نمایید.', 'warning');
                return;
            }

            const captchaAns = trackCaptchaAnswer?.value?.trim() || '';
            if (!captchaAns) {
                showTrackError('لطفاً کد امنیتی را وارد نمایید.');
                trackResultBox?.classList.add('d-none');
                if (trackCaptchaAnswer) {
                    trackCaptchaAnswer.classList.add('error-pulse');
                    setTimeout(() => trackCaptchaAnswer.classList.remove('error-pulse'), 1200);
                    trackCaptchaAnswer.focus();
                }
                showToast('لطفاً کد امنیتی را وارد نمایید.', 'warning');
                return;
            }

            setBtnLoading(trackSubmitBtn, true, 'استعلام وضعیت و مشاهده پاسخ');
            trackErrorBox.style.display = 'none';
            trackResultBox?.classList.add('d-none');

            if (trackResultSkeleton) {
                trackResultSkeleton.classList.remove('d-none');
            }

            try {

                const res = await fetchWithTimeout('/api/report/track', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        tracking_code: code,
                        captcha_id: trackCaptchaId.value,
                        captcha_answer: captchaAns
                    })
                });

                if (trackResultSkeleton) {
                    trackResultSkeleton.classList.add('d-none');
                }

                if (!res.ok) {
                    const errTxt = await res.text();
                    if (res.status === 404) {
                        throw new Error('گزارشی با این کد پیگیری در سامانه یافت نشد.');
                    }
                    throw new Error(errTxt || 'خطا در برقراری ارتباط با سامانه.');
                }

                const data = await res.json();

                let shamsiDate = formatJalaliDateTime(data.created_at);

                document.getElementById('track-category').textContent = data.category || 'عمومی';
                document.getElementById('track-date').textContent = shamsiDate;

                const statusEl = document.getElementById('track-status');
                if (statusEl) {
                    statusEl.innerHTML = '';
                    const badge = document.createElement('span');
                    const hasAdminMsg = Array.isArray(data.messages) && data.messages.some(m => m.sender_type === 'admin');
                    const hasResponse = Boolean(
                        (data.admin_response && data.admin_response.trim() !== '') ||
                        data.has_response ||
                        data.responded_at ||
                        hasAdminMsg
                    );
                    if (hasResponse) {
                        badge.className = 'badge-status responded';
                        badge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><circle cx="12" cy="12" r="10"></circle><path d="m9 12 2 2 4-4"></path></svg><span>پاسخ داده شده</span>`;
                    } else if (data.is_read) {
                        badge.className = 'badge-status read';
                        badge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M3 7V5a2 2 0 0 1 2-2h2"></path><path d="M17 3h2a2 2 0 0 1 2 2v2"></path><path d="M21 17v2a2 2 0 0 1-2 2h-2"></path><path d="M7 21H5a2 2 0 0 1-2-2v-2"></path><circle cx="12" cy="12" r="3"></circle><path d="m16 16-1.9-1.9"></path></svg><span>بررسی شده</span>`;
                    } else {
                        badge.className = 'badge-status unread';
                        badge.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M5.06152 12C5.55362 8.05369 8.92001 5 12.9996 5C17.4179 5 20.9996 8.58172 20.9996 13C20.9996 17.4183 17.4179 21 12.9996 21H8M13 13V9M11 3H15M3 15H8M5 18H10"/></svg><span>در نوبت بررسی</span>`;
                    }
                    statusEl.appendChild(badge);
                }

                renderConversationThread(data);
                loadCaptcha('followup-captcha-img', 'followup_captcha_id', 'followup_captcha_answer');

                trackResultBox?.classList.remove('d-none');
                requestAnimationFrame(() => {
                    setTimeout(() => {
                        trackResultBox?.scrollIntoView({
                            behavior: getScrollBehavior(),
                            block: 'start'
                        });
                    }, 50);
                });
            } catch (err) {
                if (trackResultSkeleton) {
                    trackResultSkeleton.classList.add('d-none');
                }
                showTrackError(err.message);
                loadCaptcha('track-captcha-img', 'track_captcha_id', 'track_captcha_answer');
            } finally {
                setBtnLoading(trackSubmitBtn, false, 'استعلام وضعیت و مشاهده پاسخ');
            }
        });
    }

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

    function bindVideoPlaybackRate(video, rate = 1.25) {
        if (!video) return;
        video.defaultPlaybackRate = rate;
        video.playbackRate = rate;
        video.addEventListener('play', () => {
            video.playbackRate = rate;
        });
        video.addEventListener('loadedmetadata', () => {
            video.playbackRate = rate;
        });
    }

    function initHeroMotionBanner() {
        const video = document.getElementById('heroMotionVideo');
        if (!video) return;

        bindVideoPlaybackRate(video, 1.25);

        let pauseTimer = null;

        const restartVideo = () => {
            if (document.hidden) return;
            video.currentTime = 0;
            video.playbackRate = 1.25;
            video.play().catch(() => {});
        };

        video.addEventListener('ended', () => {
            if (pauseTimer) clearTimeout(pauseTimer);
            pauseTimer = setTimeout(() => {
                restartVideo();
            }, 500);
        });

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                if (pauseTimer) {
                    clearTimeout(pauseTimer);
                    pauseTimer = null;
                }
                if (!video.paused) {
                    video.pause();
                }
            } else {
                if (video.ended) {
                    restartVideo();
                } else if (video.paused) {
                    video.playbackRate = 1.25;
                    video.play().catch(() => {});
                }
            }
        });

        if ('IntersectionObserver' in window) {
            const obs = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        if (video.ended) {
                            restartVideo();
                        } else if (video.paused) {
                            video.playbackRate = 1.25;
                            video.play().catch(() => {});
                        }
                    } else {
                        if (pauseTimer) {
                            clearTimeout(pauseTimer);
                            pauseTimer = null;
                        }
                        if (!video.paused) {
                            video.pause();
                        }
                    }
                });
            }, { threshold: 0.15 });
            obs.observe(video);
        }

        if (video.paused) {
            video.playbackRate = 1.25;
            video.play().catch(() => {});
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            const successScreen = document.getElementById('success-screen');
            const submitSection = document.getElementById('submitSection');
            if (successScreen && !successScreen.classList.contains('d-none') && submitSection && !submitSection.classList.contains('d-none')) {
                const successVideo = document.getElementById('successMotionVideo');
                if (successVideo) {
                    successVideo.currentTime = 0;
                    successVideo.playbackRate = 1.25;
                    successVideo.play().catch(() => {});
                }
            }
        }
    });

    window.addEventListener('pageshow', () => {
        const successScreen = document.getElementById('success-screen');
        const submitSection = document.getElementById('submitSection');
        if (successScreen && !successScreen.classList.contains('d-none') && submitSection && !submitSection.classList.contains('d-none')) {
            const successVideo = document.getElementById('successMotionVideo');
            if (successVideo) {
                successVideo.currentTime = 0;
                successVideo.playbackRate = 1.25;
                successVideo.play().catch(() => {});
            }
        }
    });

    syncAllFloatingLabels();
    setTimeout(syncAllFloatingLabels, 300);
    initLazyImageSkeletons();
    initHeroMotionBanner();
    const successVideoEl = document.getElementById('successMotionVideo');
    if (successVideoEl) {
        bindVideoPlaybackRate(successVideoEl, 1.25);
    }
    window.markAppReady();
});
