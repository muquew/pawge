# Security Policy

Pawge runs inside other people's websites, so we take security reports seriously.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through GitHub: go to the repository's **Security** tab and choose **Report a vulnerability**.

Include what you can:

- the affected package and version, or commit;
- the browser and page setup needed to reproduce it;
- what an attacker could do with it.

We aim to acknowledge a report within 3 working days and to agree on a fix and disclosure timeline with you.

## What is in scope

Anything that lets Pawge be used against the page it runs on or against its visitors, for example:

- reading page text, form input, URLs or titles despite the read-only perception rules;
- leaving changes behind in the host page after an effect or an unmount;
- script injection through pet packs, imported memory bundles, speech text or options;
- network requests made by Pawge itself;
- the browser extension gaining access beyond the permissions it declares.

## Supported versions

The latest 1.x release receives fixes. 0.1.x (`@pawge/pawge` and its framework adapters) is no longer maintained.
