/**
 * Download Button for Google Photos — content script
 * ---------------------------------------------------
 * One clean download button in the single-photo toolbar, next to Share
 * and Info. A click drives Google Photos' own "Download" entry in the
 * ⋮ menu — silently: the menu is opened invisibly, its entry is clicked
 * only once it is enabled (never while it is greyed out), and the menu
 * is closed again before anything is revealed. When Google ignores
 * those scripted menu clicks — the same way it ignores synthetic
 * keystrokes — the click falls back to fetching the photo's own
 * googleusercontent "=d" (download) URL directly: no menus, no clicks
 * on Google's UI at all.
 *
 * No popups. No settings. No permissions. The only network request is
 * the download itself.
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
  const VERSION = '1.0.4';
  const MENU_SEL = '[role="menu"], [role="listbox"]';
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
    button.title = 'Download (extension v' + VERSION + ')';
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

  /**
   * While we drive the ⋮ menu, that menu must not flash on screen — a
   * click on our button should read as "downloading", not as a menu
   * opening behind the user's back. Three shields, all undone by the
   * returned restore():
   *   1. a short-lived stylesheet hiding role="menu"/"listbox" popups,
   *      whenever they appear — covers panels that already exist;
   *   2. an observer hiding *anything* the page adds while we drive,
   *      the moment it is inserted — before the browser paints it:
   *      menus, backdrops, snackbars (our own button is exempt);
   *   3. an inline visibility:hidden on the panel the clicked entry sits
   *      in — still works where a strict CSP blocks the stylesheet.
   * restore() runs a beat late so Google Photos can close the menu itself
   * first, and a 5 s failsafe guarantees nothing ever stays hidden.
   */
  function suppressMenuFlash() {
    const touched = [];
    const hide = (el) => {
      el.style.setProperty('visibility', 'hidden');
      if (!touched.includes(el)) touched.push(el);
    };

    const style = document.createElement('style');
    style.setAttribute('data-gpd', 'suppress-menu');
    style.textContent = MENU_SEL + '{visibility:hidden!important}';
    (document.head || document.documentElement).appendChild(style);

    // Hide everything the page adds while we drive the menu, before
    // paint. Only our own button (and any subtree containing it) is
    // exempt; restore() undoes it all.
    const observer = new MutationObserver((records) => {
      for (const rec of records) {
        for (const node of rec.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.closest && node.closest('#' + BUTTON_ID)) continue;
          hide(node);
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    let done = false;
    const restore = () => {
      if (done) return;
      done = true;
      clearTimeout(failsafe);
      observer.disconnect();
      // A beat after the last scripted click, so the menu Google Photos
      // closes itself never becomes visible while animating out.
      setTimeout(() => {
        style.remove();
        for (const el of touched) el.style.removeProperty('visibility');
      }, 400);
    };
    const failsafe = setTimeout(restore, 5000);

    /** Inline-hide the panel an entry sits in (by role, else the nearest
     *  positioned ancestor below <body>). */
    const hideMenuOf = (entry) => {
      let panel = entry.closest(MENU_SEL);
      if (!panel) {
        panel = entry.parentElement;
        while (panel && panel !== document.body) {
          const pos = getComputedStyle(panel).position;
          if (pos === 'fixed' || pos === 'absolute') break;
          panel = panel.parentElement;
        }
        if (panel === document.body) panel = null;
      }
      if (panel) hide(panel);
    };

    return { restore, hideMenuOf };
  }

  /** A menu entry looks disabled if it or its parent says so, or if it
   *  is dimmed to near-invisibility (Material greys items out via
   *  opacity, often without any disabled attribute). */
  const isDisabled = (el) => {
    for (const node of [el, el.parentElement]) {
      if (!node || node.nodeType !== 1) continue;
      if (node.getAttribute('aria-disabled') === 'true') return true;
      if (node.hasAttribute('disabled')) return true;
      if (
        typeof node.className === 'string' &&
        node.className.toLowerCase().includes('disabled')
      )
        return true;
      const opacity = parseFloat(getComputedStyle(node).opacity);
      if (!Number.isNaN(opacity) && opacity > 0 && opacity < 0.55) return true;
    }
    return false;
  };

  /** The ⋮ menu's "Download" entry: the shortest visible text mentioning
   *  it (the entry itself, not a wrapper), by role or by text. */
  const findDownloadEntry = (preexisting) => {
    const mention = (el) =>
      visible(el) &&
      !preexisting.has(el) &&
      (el.textContent || '').trim().toLowerCase().includes('download') &&
      (el.textContent || '').trim().length <= 40;
    const aria = [
      ...document.querySelectorAll('[role="menuitem"], [role="option"]')
    ].filter(mention);
    const candidates = [...aria, ...downloadTexts().filter(mention)];
    if (!candidates.length) return null;
    candidates.sort(
      (a, b) => a.textContent.trim().length - b.textContent.trim().length
    );
    return candidates[0];
  };

  /**
   * Primary path: drive Google Photos' own "Download" entry in the ⋮
   * menu — invisibly, and only once the entry is enabled. Greyed-out
   * entries are never clicked (that click does nothing but close the
   * menu); we wait for Google to enable the entry, and close the menu
   * ourselves if it never happens.
   */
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
      console.warn(TAG, 'no ⋮ button found next to Share / Info');
      return false;
    }

    // If the direct-URL fallback is available (a photo image is on
    // screen), keep the wait for this menu short — the fallback is only
    // one step away. For videos the menu is the only path, so it gets
    // the full budget.
    const hasUrlFallback =
      !!document.querySelector('img[src*="googleusercontent.com"]') &&
      !document.querySelector('video');
    const polls = hasUrlFallback ? 13 : 25;

    // Drive the menu out of sight — see suppressMenuFlash().
    const menu = suppressMenuFlash();
    try {
      const preexisting = new Set(downloadTexts());
      kebab.click();

      // The entry can render greyed out for a moment — Google enables
      // it once the photo's download URL is ready. Wait for that.
      let sawEntry = false;
      let sawDisabled = false;
      for (let i = 0; i < polls; i++) {
        await sleep(100);
        const entry = findDownloadEntry(preexisting);
        if (entry) {
          sawEntry = true;
          if (isDisabled(entry)) {
            sawDisabled = true; // greyed out — never click it, keep waiting
            continue;
          }
          menu.hideMenuOf(entry); // even a role-less panel stays dark
          const confirmed = watchDownloadStart(1500); // armed before the click
          entry.click();
          menu.restore(); // the menu is closing on its own — reveal at +400 ms
          const started = await confirmed;
          console.info(
            TAG,
            started
              ? 'download started (⋮ menu, entry was enabled)'
              : 'clicked the ⋮ "Download" entry — no download node seen. If no file arrives, please report the console lines above'
          );
          return true;
        }
        if (i >= 6 && !sawEntry && !document.querySelector(MENU_SEL)) break; // never opened
      }

      // Give up — close the menu while it is still invisible.
      if (sawEntry || document.querySelector(MENU_SEL)) kebab.click();
      console.warn(
        TAG,
        sawDisabled
          ? 'the ⋮ "Download" entry stayed greyed out. If it is also greyed when you open the menu by hand, this photo cannot be downloaded this way (some shared or unsupported items cannot be).'
          : sawEntry || document.querySelector(MENU_SEL)
            ? 'no "Download" entry found in the ⋮ menu'
            : 'the ⋮ menu did not open'
      );
      return false;
    } finally {
      menu.restore();
    }
  }

  /**
   * Fallback for when Google ignores our scripted menu clicks: take the
   * displayed photo's googleusercontent URL, ask for Google's own "=d"
   * (download) variant of it and fetch it into a blob — no UI, no menus,
   * no permissions. If the fetch itself is refused (CORS), open the =d
   * URL in a new tab instead; it carries a download disposition, so the
   * tab turns straight into a download.
   */
  async function downloadViaUrl() {
    // Videos have no <img> to work from — the menu is their only path.
    if (document.querySelector('video')) {
      console.warn(TAG, 'direct-URL fallback skipped: a video is open');
      return false;
    }

    // The main photo is the largest googleusercontent image on screen —
    // bigger than the filmstrip thumbnails and any avatar.
    const imgs = [...document.querySelectorAll('img')].filter(
      (el) =>
        visible(el) &&
        /googleusercontent\.com\//.test(el.currentSrc || el.src || '')
    );
    if (!imgs.length) {
      console.warn(TAG, 'no photo image found for the direct-URL fallback');
      return false;
    }
    imgs.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });
    const src = imgs[0].currentSrc || imgs[0].src;

    // "…/fife/<id>=w1638-h922-no?auth…" → "…/fife/<id>=d?auth…"
    const q = src.indexOf('?');
    const path = q === -1 ? src : src.slice(0, q);
    const query = q === -1 ? '' : src.slice(q + 1);
    const eq = path.lastIndexOf('=');
    const url = (eq === -1 ? path : path.slice(0, eq)) +
      '=d' + (query ? '?' + query : '');

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const disposition =
        (res.headers && res.headers.get('content-disposition')) || '';
      const named = disposition.match(/filename="([^"]+)"/);
      const blob = await res.blob();
      const ext = ((blob.type || '').split('/')[1] || 'jpg').replace(
        'jpeg',
        'jpg'
      );
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      triggerAnchorDownload(URL.createObjectURL(blob), named
        ? named[1]
        : 'photo-' + stamp + '.' + ext);
      console.info(TAG, 'download started (direct URL, "=d" variant)');
      return true;
    } catch (err) {
      // CORS or the network refused the fetch — last resort: hand the
      // =d URL to the browser itself.
      console.warn(
        TAG,
        'direct fetch failed (' + err.message + ') — opening the =d URL in a new tab instead'
      );
      try {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener';
        document.documentElement.appendChild(a);
        a.click();
        a.remove();
        return true;
      } catch (_) {
        return false;
      }
    }
  }

  /** Save a blob URL under `name` — a synthetic anchor click downloads
   *  it without ever leaving or navigating the page. */
  function triggerAnchorDownload(href, name) {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  }

  let busy = false;

  async function onDownloadClick(event) {
    if (busy) return;
    busy = true;
    const button = event.currentTarget; // null after dispatch — keep a reference
    try {
      // Drop focus first: focused controls look odd and eat keyboard input.
      if (button && button.blur) button.blur();

      // Google's own Download command first — the ⋮ menu is driven
      // invisibly and its entry is only clicked once it is enabled.
      if (await downloadViaMenu()) {
        flashDone(button);
        return;
      }
      // Google ignored the scripted menu clicks (the way it also ignores
      // synthetic keystrokes) — download the file directly instead.
      if (await downloadViaUrl()) {
        flashDone(button);
        return;
      }
      console.warn(TAG, 'could not trigger a download');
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

  console.info(TAG, 'ready (v' + VERSION + ')');
})();
