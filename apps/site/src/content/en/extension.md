## Permissions, one by one

| Permission | What it is for |
| --- | --- |
| `storage` | Keeps your settings, site rules and the pet's memory, all on this device |
| `scripting` | Puts a tiny bootstrap script into pages you allow; the full runtime loads only in the one tab the pet is in |
| `activeTab` | Lets the pet into the current tab when you click “Bring it here” in the console |
| Access to all sites (optional) | Requested only after you click “Enable on all sites” and approve the browser's prompt; revoke it any time in the browser's extension settings |

The extension does **not** request `tabs`, `history`, `cookies`, `webRequest` or `clipboardRead`, contains no remote code and makes no network requests.

## The console

<figure class="shot">
  <picture>
    <source srcset="/images/extension-popup-dark.png" media="(prefers-color-scheme: dark)" />
    <img src="/images/extension-popup.png" alt="The Pawge extension console: the pet’s status on top, then cards for both pets, sound and activity, and switches for this site" width="360" height="780" loading="lazy" />
  </picture>
  <figcaption>The console: where your pet is, who is out, and how it treats this site, at a glance.</figcaption>
</figure>

Click the toolbar icon to open the console: switch pets and art styles, mute, turn it off per site, export or erase its memory.

## Site rules

Turn the pet off, lower the effect depth or mute it per domain. A site's own `<meta name="pawge" content="off">` applies too, and the more conservative one wins. Rules contain only host names you added yourself.

## Living alongside a site's own pets

- **The site comes first**: if a page already has pets through the Pawge SDK, the extension steps aside on that page, whoever arrived first.
- **No duplicates in frames**: the extension only enters top-level pages, so an `<iframe>` never gets a second pet.
- **One place at a time**: the pet lives in one tab at a time and follows about three seconds after you switch tabs.
