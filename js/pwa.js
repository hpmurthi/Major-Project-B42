/**
 * GovNavigator AI - PWA, Mobile Navigation & Native Notification Manager
 * Enables:
 *  - Service Worker registration (offline support + mobile notifications)
 *  - Android / Desktop "Install App" prompt handling
 *  - Native OS / Mobile Notification tray alerts via ServiceWorkerRegistration.showNotification()
 *  - Responsive mobile sidebar drawer toggle
 */

let deferredInstallPrompt = null;
let swRegistration = null;

/** Register Service Worker safely */
export async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return null;
    try {
        swRegistration = await navigator.serviceWorker.register('/service-worker.js', { scope: '/' });
        return swRegistration;
    } catch (err) {
        console.warn('[PWA] Service Worker registration skipped:', err.message);
        return null;
    }
}

/** Update all "Enable Alerts" buttons based on Notification.permission */
export function updateAlertsButtons() {
    const buttons = document.querySelectorAll('.enable-alerts-btn');
    if (buttons.length === 0) return;

    if (!('Notification' in window)) {
        buttons.forEach(btn => {
            btn.style.display = 'none';
        });
        return;
    }

    const perm = Notification.permission;
    buttons.forEach(btn => {
        if (perm === 'granted') {
            btn.textContent = '✅ Alerts On';
            btn.disabled = true;
            btn.title = 'Native browser/device alerts are enabled';
        } else if (perm === 'denied') {
            btn.textContent = '🔕 Alerts Blocked';
            btn.disabled = true;
            btn.title = 'Enable notifications in your browser/device settings';
        } else {
            btn.textContent = '🔔 Enable Alerts';
            btn.disabled = false;
            btn.title = 'Receive notifications on your phone or desktop';
        }
    });
}

/** Request native notification permission (must be called from a user click) */
export async function requestNativeNotificationPermission() {
    if (!('Notification' in window)) return 'unsupported';
    try {
        const perm = await Notification.requestPermission();
        updateAlertsButtons();
        if (perm === 'granted') {
            await sendNativeNotification({
                id: 'welcome-alerts',
                title: 'GovNavigator AI Alerts Enabled',
                body: 'You will now receive instant updates about your matching government schemes.'
            });
        }
        return perm;
    } catch (_) {
        return 'denied';
    }
}

/** Send a native OS / mobile notification if permission is granted */
export async function sendNativeNotification(notif) {
    if (!notif || !('Notification' in window) || Notification.permission !== 'granted') return;
    const title = notif.title || 'GovNavigator AI Update';
    const options = {
        body: (notif.body || '').slice(0, 180),
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: notif.id || 'govnav-update',
        renotify: false,
        data: { url: notif.officialLink || '/' }
    };

    try {
        const reg = swRegistration || (await navigator.serviceWorker?.getRegistration?.());
        if (reg && typeof reg.showNotification === 'function') {
            await reg.showNotification(title, options);
            return;
        }
    } catch (_) {
        // Fall through to window Notification
    }

    try {
        const n = new Notification(title, options);
        n.onclick = () => {
            window.focus();
            n.close();
        };
    } catch (_) {
        // Ignore browsers that block window.Notification constructor (e.g., mobile Chrome without SW)
    }
}

/** Setup mobile sidebar drawer toggle */
function initMobileMenu() {
    const menuBtn = document.getElementById('mobile-menu-btn');
    const sidebar = document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (!menuBtn || !sidebar || !overlay) return;

    const closeMenu = () => {
        sidebar.classList.remove('mobile-open');
        overlay.classList.remove('visible');
    };

    menuBtn.addEventListener('click', () => {
        const opening = !sidebar.classList.contains('mobile-open');
        sidebar.classList.toggle('mobile-open', opening);
        overlay.classList.toggle('visible', opening);
    });

    overlay.addEventListener('click', closeMenu);

    sidebar.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => {
            if (window.innerWidth <= 900) closeMenu();
        });
    });

    window.addEventListener('resize', () => {
        if (window.innerWidth > 900) closeMenu();
    });
}

/** Setup "Install App" button for Android / Chrome / Edge */
function initInstallPrompt() {
    const installBtn = document.getElementById('install-app-btn');
    if (!installBtn) return;

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        installBtn.style.display = 'flex';
    });

    installBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        installBtn.style.display = 'none';
    });

    window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        installBtn.style.display = 'none';
    });
}

function initPWA() {
    registerServiceWorker();
    initMobileMenu();
    initInstallPrompt();
    updateAlertsButtons();

    document.querySelectorAll('.enable-alerts-btn').forEach(btn => {
        if (!btn.dataset.alertBound) {
            btn.dataset.alertBound = 'true';
            btn.addEventListener('click', requestNativeNotificationPermission);
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPWA);
} else {
    initPWA();
}

