---
"@pawge/kit-motion": patch
"@pawge/kit-skills": patch
"@pawge/kit-brain": patch
"@pawge/perception": patch
"@pawge/core": patch
"@pawge/pet-bookmark": patch
"@pawge/pet-chameleon": patch
---

A pet whose card slides under a sticky header drops straight down (onto a spot where its body covers no words, or the
window's bottom edge) and walks back from there, instead of vanishing and reappearing at the side of the screen or
flying across half of it. The skill-name bubble only shows when the pet performs on its own: a visitor who pressed the
button already knows what it is doing.

The two pets stop piling up: a pet greets a friend on a narrow note by waving from where it is instead of squeezing
onto it; a pet hops over a sleeping friend in its way (sleeping pets were walked through) and takes off early from
behind it; a pet coming back on screen waits for a friend still in the air to land, and keeps clear of where it falls.
A visitor sees the pets settle in before they perform on their own (no tricks of their own in the first 8 seconds),
and the home page opens with one entrance, the paper plane, which now lands on the card (there is room above it for
the bookmark's head).

The bookmark's chin-propped reading pose reads as one: its head leans over onto the hand under its mouth (it used to
look like a hand on its chest). Its ribbon lies on the ground instead of half of it sinking through.

The chameleon puts a badge back from beside it: it walks back next to the badge (or right over it, when the badge sits
under the note it stands on) and sets it down there, instead of the badge flying back across the page on its own
(lift takes a `putWhen`). It fetches a badge under a note from the note, not with a tongue as long as the page from
the card two rows up. On a phone the badge sits next to the note on the home page's sample page.

Pets only stand where something is drawn under their feet: plain body text (a paragraph with no box, smaller than
20px) is no longer a floor, only words their bodies and bubbles keep clear of. Large headings still are.

Scrolling no longer makes the pets vanish and leap back in from the side. When the card a pet stands on scrolls up
under the sticky header or just off the top, the pet hops to a nearby visible spot, or drops straight down onto one
(sideways to one within three body heights when there is a gap right below), or onto the window's bottom edge. A pet
whose head pokes under the header moves too. From the window's bottom edge a pet jumps up to a card half a screen high
in one visible leap, instead of sinking out of the window and dropping in from the top.

A visitor can always replay a trick: a skill the visitor (or the page, like the home page's opening paper plane) just
asked for plays again after a few seconds instead of the button doing nothing until its cooldown runs out.
