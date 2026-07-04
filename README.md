# App Store Connect Metadata Filler

A Chrome extension that automates filling **Promotional Text**, **Description**, **What's New**, and **Keywords** across all localized languages on [App Store Connect](https://appstoreconnect.apple.com) — with one click.

![Version](https://img.shields.io/badge/version-1.0.0-blue)
![Manifest](https://img.shields.io/badge/manifest-v3-green)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

---

## Why?

App Store Connect requires you to manually enter metadata for every language your app supports. If your app is localized into 15 languages, that's 15 × 4 fields = **60 manual copy-paste operations** every time you submit a new version.

This extension automates that process:
- Fetch metadata from your **previous app version** across all languages
- Configure per-language translations once and **reuse them** for future submissions
- Apply translations to **all languages simultaneously**

---

---

## Screenshot

![Extension popup](screenshots/popup.png)

---

## Features

- **Per-language field editors** — Promotional Text (170 chars), Description (4K), What's New (4K), Keywords (100 chars) with live character counters
- **Fetch from Previous Version** — Auto-navigates to your "Ready for Distribution" page, scrapes Promotional Text & Description for all localized languages, and returns to your current page
- **One-click Apply All** — Fills fields across all languages on the "Prepare for Submission" page
- **Checkbox field selection** — Choose which fields to apply (default: Promotional Text + What's New)
- **Save/Load/Export/Import** — Translation sets persisted as JSON, reusable across app versions
- **App-aware** — Each saved set is tied to its app; switching apps won't load stale data from another app
- **Copy to All Languages** — Copy current language's fields to every other language
- **Keyboard shortcuts** — `Ctrl+←/→` navigate languages, `Ctrl+S` to apply all
- **SVG icons** — Clean, emoji-free interface

---

## Installation

### 1. Clone or download

```bash
git clone https://github.com/picklenick-dev/apple-storeconnect-metadata-filler.git
```

Or download the ZIP and extract it.

### 2. Generate icons

Open `generate-icons.html` in Chrome. Click **"Download All Icons"** and save the three PNG files into an `icons/` folder inside the extension directory:

```
asc-metadata-filler/
  icons/
    icon16.png
    icon48.png
    icon128.png
```

### 3. Load in Chrome

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the `asc-metadata-filler` folder
5. The extension icon appears in your toolbar

---

## Usage

### Initial setup

1. Navigate to your app's **Prepare for Submission** page on App Store Connect  
   (`https://appstoreconnect.apple.com/apps/{appId}/distribution/ios/version/inflight`)

2. Click the extension icon in your toolbar

3. The popup auto-detects your app's available languages

4. **Option A** — Click <kbd>Fetch from Previous Version</kbd> to scrape Promotional Text & Description from your last released version across all languages

5. **Option B** — Fill in translations manually per language using the dropdown and field editors

### Applying translations

6. Use the checkboxes above the **Apply All Translations** button to select which fields to apply

7. Click <kbd>Apply All Translations</kbd>

8. **Save** your work — click <kbd>💾 Save</kbd>, give the set a name

### Reusing for the next version

When you submit your next version:
1. Open the extension on the new "Prepare for Submission" page
2. Select your saved set from the dropdown
3. Update the "What's New" field across languages
4. Apply and save again

---

## Project Structure

```
asc-metadata-filler/
├── manifest.json              # Chrome Manifest V3 config
├── generate-icons.html        # Icon generator (open in browser)
├── README.md
├── lib/
│   ├── languages.json         # All 50 Apple-supported languages with locale codes
│   ├── default-translations.json
│   └── storage.js             # chrome.storage.local CRUD helpers
├── content/
│   └── content-script.js      # Page interaction — React-aware field read/write,
│                              #   language switching, SPA navigation detection
├── background/
│   └── service-worker.js      # Orchestration — fetch from previous version
│                              #   across all languages
└── popup/
    ├── popup.html             # Extension popup GUI
    ├── popup.css              # Styling
    └── popup.js               # UI logic, messaging, state management
```

---

## Supported Languages

All 50 languages supported by the App Store:

| Code | Language | Code | Language |
|------|----------|------|----------|
| `no` | Norwegian (Primary) | `hi` | Hindi |
| `ar-SA` | Arabic | `hu` | Hungarian |
| `bn-BD` | Bangla | `id` | Indonesian |
| `ca` | Catalan | `it` | Italian |
| `zh-Hans` | Chinese (Simplified) | `ja` | Japanese |
| `zh-Hant` | Chinese (Traditional) | `kn-IN` | Kannada |
| `hr` | Croatian | `ko` | Korean |
| `cs` | Czech | `ms` | Malay |
| `da` | Danish | `ml-IN` | Malayalam |
| `nl-NL` | Dutch | `mr-IN` | Marathi |
| `en-AU` | English (Australia) | `or-IN` | Odia |
| `en-CA` | English (Canada) | `pl` | Polish |
| `en-GB` | English (U.K.) | `pt-BR` | Portuguese (Brazil) |
| `en-US` | English (U.S.) | `pt-PT` | Portuguese (Portugal) |
| `fi` | Finnish | `pa-IN` | Punjabi |
| `fr-FR` | French | `ro` | Romanian |
| `fr-CA` | French (Canada) | `ru` | Russian |
| `de-DE` | German | `sk` | Slovak |
| `el` | Greek | `sl-SI` | Slovenian |
| `gu-IN` | Gujarati | `es-MX` | Spanish (Mexico) |
| `he` | Hebrew | `es-ES` | Spanish (Spain) |
| `sv` | Swedish | `ta-IN` | Tamil |
| `te-IN` | Telugu | `th` | Thai |
| `tr` | Turkish | `uk` | Ukrainian |
| `ur-PK` | Urdu | `vi` | Vietnamese |

---

## Permissions

| Permission | Reason |
|---|---|
| `activeTab` | Access the current App Store Connect tab |
| `storage` | Persist translation sets |
| `scripting` | Inject the content script |
| `notifications` | Notify when background fetch completes |
| `https://appstoreconnect.apple.com/*` | Host access |

No data is sent anywhere — everything stays in your browser.

---

## Development

To make changes:

1. Edit files in the extension directory
2. Go to `chrome://extensions/`
3. Click the **reload** icon on the extension card
4. Reopen the popup on App Store Connect to test

Check the console (right-click popup → Inspect) for debug logs prefixed with `[ASC Filler]` or `[Popup]`.

---

## License

MIT
