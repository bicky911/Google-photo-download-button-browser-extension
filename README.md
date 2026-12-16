# Download Button for Google Photos

A minimal Manifest V3 Chrome extension. It adds exactly one thing to
Google Photos: a clean download button in the top-right toolbar, next to
Share and Info, whenever a single photo is open.

Clicking it triggers Google Photos' own **Download** command — the same
one behind the **Download** entry in the ⋮ menu, which saves the original
file. The script opens that menu invisibly, waits until its entry is
enabled (a greyed-out entry is never clicked — clicking one does
nothing), clicks it, and closes the menu again before anything is
revealed. Nothing flashes on screen.

If Google ignores those scripted menu clicks — the same way it ignores
synthetic keystrokes — the button falls back to fetching the photo's own
`…=d` (download) URL from Google's image CDN directly, which saves the
file without touching Google's UI at all. If even that fetch is blocked,
it opens the `=d` URL in a new tab, which the browser turns straight
into a download.

No popups. No options page. No permissions. The only network request is
the download itself. Just `manifest.json` and `content.js`.

## Install in Chrome

1. Put `manifest.json` and `content.js` in a new folder, e.g. `google-photos-download/`.
2. Open `chrome://extensions`.
3. Enable **Developer mode** (toggle at the top right).
4. Click **Load unpacked** and select the folder.
5. Open [photos.google.com](https://photos.google.com) and click a photo —
   the download icon sits in the top-right toolbar. Click it once; the
   icon flashes to a checkmark when the download starts.

After changing the files, press the reload icon on the extension card in
`chrome://extensions`, then hard-reload the Google Photos tab
(`Ctrl+Shift+R` / `Cmd+Shift+R`).

## How it works

- Google Photos is a single-page app, so the script watches for DOM
  changes and (re)inserts the button whenever a photo view appears —
  never more than one copy.
- The Info/Edit buttons only exist in the single-photo view; their
  presence is how the script knows a photo is open. Buttons are matched
  by accessible name, case-insensitively ("Share photo", "Photo
  information" etc. all still match).
- On click the script opens the ⋮ menu while keeping it completely
  hidden (a short-lived stylesheet plus an observer that hides anything
  the page adds during the drive — both guaranteed to be undone, a 5 s
  failsafe at the latest).
- Google often renders the "Download" entry greyed out for a moment
  and enables it once the photo's download URL is ready. The script
  waits for that and only clicks the entry once it is enabled. If it
  never enables, the menu is closed invisibly and nothing is clicked.
- When the menu does not deliver, the direct-URL fallback runs: the
  displayed photo's googleusercontent URL is rewritten to Google's own
  `=d` (download) variant, fetched, and saved through a `blob:` anchor
  click. No clicks on Google's UI at all — this works for photos, not
  videos. If the fetch is CORS-refused, the `=d` URL is opened in a new
  tab instead (it carries a download disposition, so it downloads).
- The icon flashes to a checkmark when a download was triggered.
- Older versions also pressed a synthetic `Shift + D` first. Chrome
  refuses to make script-made keystrokes trusted, Google Photos
  ignored it every single time, so v1.0.3 dropped that dead path.

## Troubleshooting

- **Button missing?** Make sure a single photo is open (the Share / Info
  icons are showing) and your Photos interface language is English —
  see the notes below.
- **First, confirm you run the current version.** Hover the download
  button — its tooltip says the version (v1.0.4) — or open DevTools on
  the photos.google.com tab (F12 → Console) and reload the page: it
  should say `[GP-Download] ready (v1.0.4)`. If it says an older
  version (or nothing), reload the extension card in
  `chrome://extensions` and hard-reload the tab.
- **Saw the ⋮ menu flash briefly on click?** The menu should stay
  invisible while the script drives it. If a quick flicker still slips
  through, note that the click now has two stages — menu first, direct
  download second — and the console says which stage produced what.
- **"Download" entry greyed out?** That entry is greyed whenever Google
  itself cannot download the photo at that moment. The script waits
  for it to enable and never clicks it while greyed. If it is also
  greyed when you open the ⋮ menu **by hand**, this photo simply
  cannot be downloaded this way (some shared or unsupported items
  cannot).
- **Click does nothing?** Check the `[GP-Download]` lines in the
  console — they say exactly what happened: no ⋮ found, menu did not
  open, entry never found, entry stayed greyed, entry clicked but no
  download node seen, or the direct-URL fallback's outcome.
- Still stuck? Open an issue with what the console says.

## Notes

- Button anchors match the **English** Google Photos interface
  (names containing "share" / "info" / "edit" / "more"). For other UI
  languages, adjust the needles in `ensureButton()` and
  `downloadViaMenu()` in `content.js`.
- If the ⋮ menu's "Download" entry is greyed out even when you open the
  menu by hand, no script can download that photo without extra
  permissions — out of scope for this minimal extension by design.
- The direct-URL fallback only handles photos, not videos (a video has
  no image URL to work from); for videos the ⋮ menu is the only path.
- In the unlikely case that the menu entry was actually clicked and
  delivered a download but the confirmation node was not recognized,
  the direct-URL fallback could save a second copy. Chrome names the
  second file `name (1).jpg`.
- Chrome match patterns do not include subdomains. Google Photos runs
  on `photos.google.com`, so that pattern activates the extension;
  `https://google.com/*` is matched too (as specified) and stays idle.
