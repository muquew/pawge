<h1 align="center"><a href="https://muquew.github.io/pawge/en/"><img alt="" src="brand/pawge-logo.svg" width="72" height="72"></a><br>Pawge</h1>

<p align="center">
  <a href="https://muquew.github.io/pawge/en/"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/story-en-still.webp">
    <img alt="Keep a pet in your browser. Two small pets on Pawge’s own web page: the cursor picks up the pixel chameleon and throws it out of the window. While it is away, the bookmark sprite stamps a line of text READ. The chameleon peeks back in from the edge, purple with rage, squeezes in next to the bookmark sprite, and only turns green again after plenty of petting." src=".github/assets/story-en.webp" width="830">
  </picture></a>
</p>

<p align="center">
  <a href="https://muquew.github.io/pawge/en/"><img alt="Play with them" src=".github/assets/button-play-en.png" height="53"></a>&nbsp;
  <a href="https://muquew.github.io/pawge/en/install/#browser"><img alt="Add to your browser" src=".github/assets/button-install-en.png" height="53"></a>
</p>

<p align="center">
  <a href="#put-one-on-your-site">Put one on your site</a> ·
  <a href="docs/CREATE_A_PET.md">Make your own</a> ·
  <a href="README.zh-CN.md">中文</a>
</p>

Pawge puts a small pet on the page you’re reading. Left alone, it finds somewhere to sit or dozes off, and some of them play with whatever is around. You can poke it, stroke it or carry it somewhere else. You can also throw it off the screen, like in the clip above, but expect some sulking until the two of you make up.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="https://muquew.github.io/pawge/en/install/#browser"><img alt="The chameleon standing on top of a browser window." src=".github/assets/browser.png" width="415"></a><br>
      <b>Keep one for yourself</b><br>
      Install the browser extension and call a pet to the page you’re on. Only you can see it.<br>
      <a href="https://muquew.github.io/pawge/en/install/#browser">Add to your browser</a>
    </td>
    <td width="50%" valign="top">
      <a href="#put-one-on-your-site"><img alt="The bookmark sprite standing on a few lines of a web page’s code." src=".github/assets/code.png" width="415"></a><br>
      <b>Keep one on your site</b><br>
      Add one line of code, and everyone who drops by can see your pet and play with it.<br>
      <a href="#put-one-on-your-site">See how</a>
    </td>
  </tr>
</table>

## Who lives here

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="https://muquew.github.io/pawge/en/pets/"><picture>
        <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/plane-en-still.webp">
        <img alt="The bookmark sprite folds itself into a paper plane, flies from the previous article to the next one, and jumps for joy when it lands." src=".github/assets/plane-en.webp" width="415">
      </picture></a><br>
      <b>Bookmark sprite</b> · <code>bookmark</code><br>
      Grew up inside a book. Quiet, tidy, and likes to read along with you. When somewhere is too far to walk, it folds itself into a paper plane.
    </td>
    <td width="50%" valign="top">
      <a href="https://muquew.github.io/pawge/en/pets/"><picture>
        <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/tongue-en-still.webp">
        <img alt="The pixel chameleon hangs on to a Save button with its tongue, and lets go the moment the cursor comes near." src=".github/assets/tongue-en.webp" width="415">
      </picture></a><br>
      <b>Pixel chameleon</b> · <code>chameleon</code><br>
      Curious, and a bit of a coward. It can’t resist tugging at buttons, then lets go when your cursor gets close and acts like nothing happened.
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <a href="https://muquew.github.io/pawge/en/pets/#sheepdog"><img alt="A shaggy, cream-coloured sheepdog with dark ears, sitting with its tongue out." src=".github/assets/pet-sheepdog.png" height="120" align="left"></a>
      <b>Sheepdog</b> · <code>sheepdog</code><br>
      No tricks at all. It sits or lies next to you, tilts its head at anything new, and cuddles down when you pet it.<br>
      <sub>Adapted from DOGWALK by Blender Studio. Thank you! (CC) Blender Foundation | <a href="https://studio.blender.org">studio.blender.org</a>, <a href="pets/sheepdog/art/CREDITS.md">CC BY 4.0</a></sub>
    </td>
  </tr>
</table>

They decide for themselves what to do and when, so tomorrow may look nothing like today. If you’d rather choose, right-click a pet and pick a trick from “Skills” (the sheepdog has no tricks, so its menu has no “Skills”), or try a few on [the pets page](https://muquew.github.io/pawge/en/pets/). And if none of them is your type, [make your own](docs/CREATE_A_PET.md).

## Will it get in the way?

Pets try to stay clear of what you’re reading. Whatever they play with, be it a tilted button or a folded corner, goes back to normal after a while. If yours is being a handful, right-click it and turn down “Liveliness” under “Settings”, or choose “Hide for now”.

<p align="center">
  <a href="https://muquew.github.io/pawge/en/#privacy-list"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/password-en-still.webp">
    <img alt="Someone types a password. On top of the box, the bookmark sprite covers its eyes, the sheepdog lies down and hides its face, and the chameleon shuts its eyes and turns as white as paper." src=".github/assets/password-en.webp" width="830">
  </picture></a>
</p>

They won’t peek while you type a password. It would make no difference if they did: pets can see where things are on a page, but they don’t read what you type into text boxes, and they don’t send anything over the internet. The website has [the full list](https://muquew.github.io/pawge/en/#privacy-list) of what they see and remember.

## Put one on your site

```html
<script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js"
        data-pets="bookmark" defer></script>
```

For another pet, put its id there instead; the ids are beside their names, under [Who lives here](#who-lives-here). For more than one, list them all with commas in between.

Using npm, React, Vue, Svelte or a Web Component? See [every way to add a pet](docs/OVERVIEW.md#every-way-to-add-a-pet).

## Read on

- [Pawge in depth](docs/OVERVIEW.md): how it is built, and which browsers it runs in
- [Integration details](https://muquew.github.io/pawge/en/docs/reference/): script tag attributes, memory, SSR and CSP
- [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Apache-2.0](LICENSE), except the sheepdog’s model and movements ([CC BY 4.0](pets/sheepdog/art/CREDITS.md))

<p align="center">
  <a href="https://muquew.github.io/pawge/en/"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/night-still.webp">
    <img alt="At night, all three pets are asleep on a sign that says muquew.github.io/pawge." src=".github/assets/night.webp" width="830">
  </picture></a>
</p>
