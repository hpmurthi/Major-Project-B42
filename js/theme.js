const STORAGE_KEY = 'gov_nav_theme';

export function getSavedTheme() {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
    } catch {
        return 'dark';
    }
}

export function applyTheme(theme) {
    const normalized = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', normalized);
    try {
        localStorage.setItem(STORAGE_KEY, normalized);
    } catch {
        // Ignore storage errors
    }

    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
        if (normalized === 'light') {
            btn.innerHTML = '🌙 Dark';
            btn.title = 'Switch to Dark Theme';
            btn.setAttribute('aria-label', 'Switch to Dark Theme');
        } else {
            btn.innerHTML = '☀️ Light';
            btn.title = 'Switch to Light Theme';
            btn.setAttribute('aria-label', 'Switch to Light Theme');
        }
    }
}

export function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || getSavedTheme();
    applyTheme(current === 'light' ? 'dark' : 'light');
}

function initThemeToggle() {
    applyTheme(getSavedTheme());
    const btn = document.getElementById('theme-toggle-btn');
    if (btn && !btn.dataset.themeBound) {
        btn.dataset.themeBound = 'true';
        btn.addEventListener('click', toggleTheme);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initThemeToggle);
} else {
    initThemeToggle();
}

