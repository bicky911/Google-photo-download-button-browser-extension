/**
 * Download Button for Google Photos — content script
 * ---------------------------------------------------
 * One clean download button in the single-photo toolbar, next to Share
 * and Info. A click presses Google Photos' own Shift + D shortcut so
 * the original file is saved. If the page drops the synthetic keypress
 * — some Google apps ignore untrusted keyboard events — the click falls
 * back to Google Photos' own "Download" entry in the ⋮ menu.
 *
 * No popup. No settings. No permissions. No network requests.
 */
(() => {
  'use strict';

  // Google Photos runs on photos.google.com. The manifest also matches
  // google.com/*, but the script stays idle everywhere else.
  if (location.hostname !== 'photos.google.com') return;

  const BUTTON_ID = 'gpd-download-btn';
  const ICON_DOWNLOAD = 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z';
  const ICON_DONE = 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z';
  const TAG = '[GP-Download]';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---- element helpers -------------------------------------------------- */

  const visible = (el) => el.getClientRects().length > 0;

  /** Accessible name (aria-label, else title), trimmed + lowercased. */
  const nameOf = (el) =>
    (el.getAttribute('aria-label') || el.getAttribute('title') || '')
      .trim()
      .toLowerCase();

  /**
   * First *visible* button-like element whose accessible name contains
   * `needle` — case-insensitive, so label variants such as "Share photo"
   * or "Photo information" still match.
   */
  const find = (needle) =>
    [...document.querySelectorAll('button, [role="button"]')].find(
      (el) => visible(el) && nameOf(el).includes(needle)
    ) || null;

  /* ---- 1. build the button ---------------------------------------------- */

  function buildButton(neighbour) {
    const NS = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(NS, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const arrow = document.createElementNS(NS, 'path');
    arrow.setAttribute('d', ICON_DOWNLOAD);
    icon.appendChild(arrow);

    const button = document.createElement('button');
    button.id = BUTTON_ID;
    button.type = 'button';
    button.title = 'Download';
    button.setAttribute('aria-label', 'Download');
    button.appendChild(icon);

    // Same metrics and colour as the neighbouring Share / Info buttons,
    // so it reads as part of the native toolbar.
    button.style.cssText = [
      'width:40px',
      'height:40px',
      'padding:8px',
      'margin:0 2px',
      'border:0',
      'border-radius:50%',
      'background:transparent',
      `color:${getComputedStyle(neighbour).color}`,
      'display:inline-flex',
      'align-items:center',
      'justify-content:center',
      'flex:none',
      'outline:none',
      'cursor:pointer'
    ].join(';');
    icon.style.cssText = 'width:24px;height:24px;fill:currentColor;display:block';

    // Google's icon buttons get a subtle tint on hover — copy that feel.
    button.addEventListener('mouseenter', () => {
      button.style.backgroundColor = 'rgba(128,134,139,.16)';
    });
    button.addEventListener('mouseleave', () => {
      button.style.backgroundColor = 'transparent';
    });
    button.addEventListener('click', onDownloadClick);
    return button;
  }

  /** Brief checkmark so a successful click is visible. */
  function flashDone(button) {
    const path = button.querySelector('path');
    if (!path) return;
    path.setAttribute('d', ICON_DONE);
    setTimeout(() => path.setAttribute('d', ICON_DOWNLOAD), 1500);
  }

  /* ---- 2. place it — exactly once ---------------------------------------- */

  function ensureButton() {
    const existing = document.getElementById(BUTTON_ID);
    if (existing) {
      if (existing.getClientRects().length > 0) return; // in place — never duplicate
      existing.remove(); // orphaned copy from a previous view — start fresh
    }

    // Info / Edit only exist while a single photo is open; that is how we
    // tell a photo view apart from the grid, an album or any other screen.
    const info = find('info');
    const edit = find('edit');
    if (!info && !edit) return;

    const share = find('share');
    const button = buildButton(share || info || edit);
    if (share) share.insertAdjacentElement('afterend', button); // right of Share
    else if (info) info.insertAdjacentElement('beforebegin', button); // left of Info
    else edit.insertAdjacentElement('afterend', button);
  }

  /* ---- 3. trigger the download ------------------------------------------- */

  /** Google Photos' own Shift + D, as a synthetic keypress on <body>. */
  function pressShiftD() {
    const target = document.body || document.documentElement;
    for (const type of ['keydown', 'keyup']) {
      const ev = new KeyboardEvent(type, {
        key: 'D',
        code: 'KeyD',
        shiftKey: true,
        view: window,
        bubbles: true,
        cancelable: true,
        composed: true
      });
      // Legacy fields the constructor cannot set. Best effort — a few
      // built-in properties (notably isTrusted) cannot be shadowed at all.
      const shim = (prop, value) => {
        try {
          Object.defineProperty(ev, prop, { get: () => value });
        } catch (_) {
          /* key / code / shiftKey still carry the shortcut */
        }
      };
      shim('keyCode', 68);
      shim('which', 68);
      shim('isTrusted', true);
      target.dispatchEvent(ev);
    }
  }

  /**
   * True if a download appears to start: Google Photos inserts an <a>
   * with a `download` attribute or a blob:/googleusercontent URL, clicks
   * it and removes it — the observer still sees the insertion.
   */
  function watchDownloadStart(ms) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (started) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(started);
      };
      const observer = new MutationObserver((records) => {
        for (const rec of records) {
          for (const node of rec.addedNodes) {
            if (
              node.nodeType === 1 &&
              node.matches('a[download], a[href^="blob:"], a[href*="googleusercontent"]')
            ) {
              finish(true);
              return;
            }
          }
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
      const timer = setTimeout(() => finish(false), ms);
    });
  }

  /** Visible, short text elements that mention "download" (menu entries). */
  const downloadTexts = () =>
    [...document.querySelectorAll('div, span, a, button')].filter(
      (el) =>
        visible(el) &&
        (el.textContent || '').trim().length <= 40 &&
        (el.textContent || '').trim().toLowerCase().includes('download')
    );

  /** Fallback: use Google Photos' own "Download" entry in the ⋮ menu. */
  async function downloadViaMenu() {
    // The ⋮ button ("More options"), or the last button of the toolbar
    // cluster that Share / Info live in.
    let kebab = find('more');
    if (!kebab) {
      const anchor = find('share') || find('info') || find('edit');
      if (anchor && anchor.parentElement) {
        const cluster = [...anchor.parentElement.children].filter(
          (el) =>
            visible(el) &&
            (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button')
        );
        kebab = cluster[cluster.length - 1] || null;
      }
    }
    if (!kebab) {
      console.warn(TAG, 'no ⋮ button found for the menu fallback');
      return false;
    }

    const preexisting = new Set(downloadTexts());
    kebab.click();

    // Menu items can render a tick later — poll briefly.
    for (let i = 0; i < 12; i++) {
      await sleep(100);
      const mention = (el) =>
        visible(el) &&
        !preexisting.has(el) &&
        (el.textContent || '').trim().toLowerCase().includes('download') &&
        (el.textContent || '').trim().length <= 40;
      const aria = [...document.querySelectorAll('[role="menuitem"], [role="option"]')].filter(mention);
      const text = i % 2 === 0 ? downloadTexts().filter(mention) : [];
      const candidates = [...aria, ...text];
      if (candidates.length) {
        // Prefer the shortest text — the entry itself, not a wrapper.
        candidates.sort(
          (a, b) => a.textContent.trim().length - b.textContent.trim().length
        );
        candidates[0].click();
        return true;
      }
      if (i >= 4 && !document.querySelector('[role="menu"]')) break; // never opened
    }
    if (document.querySelector('[role="menu"]')) kebab.click(); // close it again
    console.warn(TAG, 'no Download entry found in the ⋮ menu');
    return false;
  }

  let busy = false;

  async function onDownloadClick(event) {
    if (busy) return;
    busy = true;
    const button = event.currentTarget; // null after dispatch — keep a reference
    try {
      // Drop focus first: Google Photos suppresses keyboard shortcuts
      // while a control has focus, and clicking focuses this button.
      if (button && button.blur) button.blur();

      const started = watchDownloadStart(700); // attached before the keypress
      pressShiftD();
      if (await started) {
        flashDone(button);
        return;
      }

      console.info(TAG, 'Shift+D produced no download — trying the ⋮ menu');
      if (await downloadViaMenu()) flashDone(button);
      else console.warn(TAG, 'could not trigger a download');
    } finally {
      busy = false;
    }
  }

  /* ---- 4. react to Google Photos' in-page navigation ---------------------- */

  // Photos is a single-page app: views swap without page loads. Watch the
  // DOM and re-check (cheap and idempotent) whenever anything changes.
  let timer = null;
  const checkSoon = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      ensureButton();
    }, 100);
  };

  new MutationObserver(checkSoon).observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  // Safety net: also re-check once a second — costs next to nothing.
  setInterval(ensureButton, 1000);

  // A photo may already be open when the script starts.
  ensureButton();
})();
