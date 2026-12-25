<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <img alt="Pawge. Keep a pet on your page. In a browser window on the right, the pixel chameleon stands on a yellow card and shoots its tongue at a Save button, and the bookmark sprite stands on top of the window, waving." src=".github/assets/banner-light.png" width="100%">
  </picture>
</p>

<p align="center">
  <a href="docs/OVERVIEW.md#every-way-to-add-a-pet"><b>Get started</b></a> ·
  <a href="#the-pets">The pets</a> ·
  <a href="apps/site/src/content/en/create.md">Make a pet</a> ·
  <a href="apps/extension">Browser extension</a> ·
  <a href="docs/OVERVIEW.md">In depth</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/muquew/pawge/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/muquew/pawge/actions/workflows/ci.yml/badge.svg?branch=next"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-16130f"></a>
</p>

Pawge puts a small pet on any web page. It strolls along the tops of your cards, hops on your buttons, takes naps, and now and then plays with what it finds: it stamps a paragraph you finished, dog-ears a card, tugs a button. **It never rewrites your content.** When it leaves, the page is exactly as it was.

<p align="center">
  <img alt="A 30-second film made with code. On an ordinary article the pixel chameleon turns yellow on a yellow card, the bookmark sprite folds itself into a paper plane and glides across to a card, the chameleon tugs a button with its tongue, the bookmark stamps a paragraph and dog-ears a card, and the chameleon hides in the yellow again. The pets leave with zero changes on the page, and the yellow spreads to fill the screen." src=".github/assets/film-en.webp" width="800">
</p>

## Add it to your page

```html
<script src="https://unpkg.com/@pawge/sdk/dist/pawge.iife.js"
        data-pets="bookmark,chameleon" defer></script>
```

That is the whole install. For npm, React, Vue, Svelte or a Web Component, see [every way to add a pet](docs/OVERVIEW.md#every-way-to-add-a-pet).

## The pets

<table>
  <tr>
    <td width="50%" valign="top">
      <img alt="The bookmark sprite stands under the headline of an article; a vermilion stamp with a tick has just landed at the end of the paragraph it read." src=".github/assets/still-en-stamp.webp"><br>
      <b>Bookmark sprite</b> · <code>bookmark</code><br>
      A paper sprite raised between the pages of a book. Quiet, earnest, fond of tidying, and now and then a little proud of itself.<br>
      <sub>Read Stamp · Dog-ear · Highlighter · Magnifier · Paper Plane · Page Turn · <a href="pets/bookmark/design">Design sheets</a></sub>
    </td>
    <td width="50%" valign="top">
      <img alt="The pixel chameleon stands on a yellow card called Reading nook and has caught the Save button of the card above with its tongue." src=".github/assets/still-en-tongue.webp"><br>
      <b>Pixel chameleon</b> · <code>chameleon</code><br>
      A curious, slightly shy pixel lizard. It peeks from behind cards, and when you spot it, it turns the colour of whatever it stands on.<br>
      <sub>Camouflage · Cursor Catch · Tail Hang · Tongue Tug · Letter Snatch · Badge Heist · <a href="pets/chameleon/design">Design sheets</a></sub>
    </td>
  </tr>
</table>

<sub>Every frame here is a real pet on a real page, rendered by code: <code>apps/studio/scripts/render-film.mjs</code>.</sub>

## Links

- [Every way to add a pet](docs/OVERVIEW.md#every-way-to-add-a-pet): script tag, npm and the framework wrappers
- [Integration details](apps/site/src/content/en/integration.md): script tag attributes, memory, SSR and CSP
- [Make your own pet](apps/site/src/content/en/create.md): the scaffold, five body backends and Pet Studio
- [Browser extension](apps/extension): bring your own pet to any site, on Chromium, Firefox and Safari
- [Pawge in depth](docs/OVERVIEW.md): highlights, architecture, packages, browser support and development
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Apache-2.0](LICENSE)
