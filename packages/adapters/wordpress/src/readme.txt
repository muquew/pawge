=== Pawge ===
Contributors: muquew
Tags: pet, mascot, svg, widget, interactive
Requires at least: 6.0
Tested up to: 6.9
Requires PHP: 7.4
Stable tag: 0.1.6
License: Apache-2.0
License URI: https://www.apache.org/licenses/LICENSE-2.0

Add a lightweight, page-aware web pet to your WordPress site with zero external requests and built-in privacy-zone avoidance.

== Description ==

Pawge puts a lightweight living code-puppet pet on your WordPress site. The pet perceives headings, images, quotes, code blocks, and buttons on the page as platforms to stand on and explore — while automatically staying clear of password, payment, and CAPTCHA fields.

**Key Features:**

* **Zero External Requests**: Both the runtime (`pawge.min.js`) and the default pet pack (`bookmark.petpack.json`) are bundled directly inside this plugin. No CDN hotlinking, no accounts, no telemetry.
* **Zero-Config Activation**: Activate the plugin and the default Bookmark Sprite pet immediately lives on your site.
* **Native WordPress Settings**: Configure site-wide toggle, built-in or custom `.petpack.json` URL, autonomous exploration, spawn corner, and display size under **Settings → Pawge**.
* **Clean Removal**: Deactivating the plugin immediately removes all frontend script injections; deleting the plugin cleans up its saved option via `uninstall.php`.

== Installation ==

1. Upload `pawge.zip` via **Plugins → Add New → Upload Plugin** (or extract the `pawge/` folder into `/wp-content/plugins/`).
2. Activate the **Pawge** plugin from the **Plugins** screen.
3. Visit **Settings → Pawge** to adjust options or switch to a custom `.petpack.json` pet pack URL.

== Frequently Asked Questions ==

= Does Pawge load any scripts from third-party CDNs or send user data? =

No. The runtime bundle and default pet pack live entirely inside the plugin directory and run 100% locally in the visitor's browser.

= Will the pet cover password or checkout fields? =

No. Privacy-zone avoidance (password, payment, CAPTCHA inputs) and typing-yield behavior are enforced permanently in the core runtime and cannot be disabled.

= Does deactivating the plugin leave anything on frontend pages? =

No. Once deactivated, Pawge stops enqueueing its script immediately, leaving zero DOM nodes, styles, or scripts on public pages.

== Changelog ==

= 0.1.0 =
* Initial release: bundled runtime + default Bookmark Sprite pack, zero-config `script_loader_tag` mount, and native Settings page.
