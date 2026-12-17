## Download a build

The extension brings **your own** pet onto the pages you browse and lets it follow you between tabs on different sites. Pawge 1.0 ships installable builds that you load in developer mode; store listings are out of scope for 1.0.

| Browser | Build | Minimum version |
| --- | --- | --- |
| Chrome, Edge and other Chromium browsers | [pawge-extension-chromium.zip](/downloads/pawge-extension-chromium.zip) | 121 |
| Firefox | [pawge-extension-firefox.zip](/downloads/pawge-extension-firefox.zip) | 142 |
| Safari (macOS) | [pawge-extension-safari.zip](/downloads/pawge-extension-safari.zip) | 16.4 |

Each archive has a matching `.sha256` file next to it, so you can check the download with `shasum -a 256`.

## Install

**Chromium browsers**

1. Unzip the archive into a folder you will keep.
2. Open `chrome://extensions` (`edge://extensions` in Edge) and turn on “Developer mode” in the top-right corner.
3. Click “Load unpacked” and choose the folder you just unzipped.
4. Pin Pawge to the toolbar and click its icon to open the console.

**Firefox**

1. Unzip the archive.
2. Open `about:debugging#/runtime/this-firefox`, click “Load Temporary Add-on…” and choose the `manifest.json` inside the folder.
3. Temporary add-ons are removed when Firefox restarts; load it again whenever you need it.

**Safari**

1. On macOS, unzip the archive and install Xcode.
2. Run `xcrun safari-web-extension-converter <unzipped folder> --macos-only` in Terminal. Xcode creates and opens a wrapper project.
3. Run the project in Xcode, then enable Pawge under Safari → Settings → Extensions (an unsigned development build first needs “Allow Unsigned Extensions” in the Develop menu).

## Permissions, one by one

| Permission | What it is for |
| --- | --- |
| `storage` | Keeps your settings, site rules and the pet's memory, all on this device |
| `scripting` | Puts a tiny bootstrap script into pages you allow; the full runtime loads only in the one tab the pet is in |
| `activeTab` | Lets the pet into the current tab when you click “Bring it here” in the console |
| Access to all sites (optional) | Requested only after you click “Enable on all sites” and approve the browser's prompt; revoke it any time in the browser's extension settings |

The extension does **not** request `tabs`, `history`, `cookies`, `webRequest` or `clipboardRead`, contains no remote code and makes no network requests. Even with site access granted, static rules forbid the extension's code from reading a tab's address or title; the pet moves between tabs using tab and window numbers only.

## The console

Click the toolbar icon to open the console:

- choose a pet and its art style, toggle sound, set activity and effect depth;
- “Off on this site” or “Off for this session”;
- export, import or erase the pet's memory;
- open the diagnostics panel, which shows the same data as the SDK's `getDiagnostics()`.

## Site rules

You can turn the pet off, lower the effect depth or mute it per domain. A site's own `<meta name="pawge" content="off">` applies together with your rules, and the more conservative one wins.

Site rules are settings you write yourself: they contain only host names you added, live in the extension's settings area, never record the sites you visit automatically and never enter the pet's memory.

## Living alongside a site's own pets

- **The site comes first**: if a page already has pets through the Pawge SDK, the extension steps aside on that page. A site's settings always win on its own pages.
- **Late-arriving sites**: if your pet arrives first and the site's pets load afterwards, your pet bows out at once and hands the stage over.
- **No duplicates in frames**: the extension only enters top-level pages, so an embedded `<iframe>` never gets a second pet.
- **One place at a time**: the pet lives in one tab at a time. When you switch tabs or windows it follows after a gap of about three seconds; when its tab closes it moves to the most recently used tab.
