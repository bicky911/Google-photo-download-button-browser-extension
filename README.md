# Download Button for Google Photos

A minimal Manifest V3 Chrome extension. It adds exactly one thing to
Google Photos: a clean download button in the top-right toolbar, next to
Share and Info, whenever a single photo is open.

Clicking it presses Google Photos' own **Shift + D** shortcut, so the
original file is saved. If the page drops the synthetic keypress — some
Google apps ignore untrusted keyboard events — the click automatically
falls back to Google Photos' own **Download** entry in the ⋮ menu.

No popups. No options page. No permissions. No network requests.
Just `manifest.json` and `content.js`.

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
- On click the script first drops focus from itself (Google Photos
  suppresses shortcuts while a control is focused), then dispatches a
  synthetic `Shift + D` keydown/keyup on `<body>`.
- It then watches the DOM for the `<a download>` node Google Photos
  inserts when a download starts. If none appears within 0.7 s, it opens
  the ⋮ menu and clicks its "Download" entry instead.
- The icon flashes to a checkmark when a download trigger succeeded.

## Troubleshooting

- **Button missing?** Make sure a single photo is open (the Share / Info
  icons are showing) and your Photos interface language is English —
  see the notes below.
- **Click does nothing?** Open DevTools on the photos.google.com tab
  (F12 → Console). The script logs `[GP-Download]` messages explaining
  what it tried; those messages tell you which step failed.
- Still stuck? Open an issue with what the console says.

## Notes

- Button anchors match the **English** Google Photos interface
  (names containing "share" / "info" / "edit" / "more"). For other UI
  languages, adjust the needles in `ensureButton()` and
  `downloadViaMenu()` in `content.js`.
- If both the shortcut and the menu entry are ever ignored, the click
  cannot trigger a download without extra permissions (e.g. the
  `debugger` API for trusted key events) — out of scope for this
  minimal extension by design.
- Chrome match patterns do not include subdomains. Google Photos runs
  on `photos.google.com`, so that pattern activates the extension;
  `https://google.com/*` is matched too (as specified) and stays idle.
- In the unlikely case that Google Photos starts a download without
  inserting a visible `<a download>` node **and** the shortcut worked,
  the menu fallback could trigger a second download. Chrome would save
  the second copy as `name (1).jpg`.
