---
"@pawge/contracts": patch
"@pawge/core": patch
"@pawge/dom-sandbox": patch
"@pawge/kit-brain": patch
"@pawge/kit-motion": patch
"@pawge/kit-render-2d": patch
"@pawge/kit-skills": patch
"@pawge/perception": patch
"@pawge/stage": patch
"@pawge/testkit": patch
"@pawge/pet-bookmark": patch
"@pawge/pet-chameleon": patch
---

- Pets only stand on edges people can see, on any site and without markers. Perception now works out the colours just
  outside and just inside an element's top edge and keeps the stretches where they differ. White boxes on white, fully
  transparent shadows and borders, gradient-filled titles, art on a transparent background, sections that share a colour
  with the one above and cards hidden under an overlay are no longer ledges, walls or things to hide behind. Dividers
  (`<hr>`, thin bars) now are ledges.
- Art whose content can't be known from styles (transparent PNG or SVG, canvas, iframe) is reported with `perch: 'never'`
  unless it has a frame. Bodies and bubbles keep off it.
- `PageSnapshot.platforms[].framed` says whether a block has a visible box or is only words.
- Colours written as `oklch()`, `oklab()`, `lab()`, `lch()` and `color()` are understood, and percentage corner radii
  are measured against the element.
- Pages without a doctype report the window's height as the viewport, not the whole page's.
- Speech bubbles keep off sticky headers.
- With no clear ledge in view, the official pets hop up from below and stand on the window's bottom edge where no words
  are, instead of staying away until you scroll. If even that edge is all words they take a spot where the body covers
  next to no text (6% at most; between two columns they stand in the middle, where only an arm or the ribbon brushes
  the words), and otherwise wait off screen until the page moves.
- A pet that finds out, once the page has been read, that its ledge is under a line of text moves off it.
- Pets no longer chase a place that has been scrolled out of the window.
- `PageSnapshot.platforms[].lines`: a paragraph's short last line is reported on its own, so the space after it is free.
- Icon-only buttons and links count as something not to stand in front of.
- Phone pages wider than the screen, and the on-screen keyboard: the pets' floor is the bottom of what you can see
  (`PageSnapshot.viewport.top` / `bottom`), not of the larger layout viewport.
- Small elements a site names as a target are found even when they are too small to stand on.
- A line with a `{verb}` placeholder is never spoken with the placeholder showing.
- All the words on a page are found: big headings that aren't heading tags, prices and other text written straight into
  a card, text in notices and dialogs, dialogs hung in a tiny or off-screen wrapper, and everything below the first
  screen on pages with `html, body { height: 100% }`.
- A framed code block reports where its text is (`lines`); its padding is free.
- A card's edge that lies under a cookie notice or another overlay is no longer a ledge.
- Two pets no longer stay drawn on top of each other: they step aside within a second or two, on one ledge or on two rows
  close together, and two waiting off screen come back one after the other.
- The lower edge of a wide photo or section is a ledge too, when it can be told from what comes below it. Pages that open
  with a full-width photo no longer have nowhere to stand on a phone.
- A pet on a cookie notice or another floating bar keeps off the words showing from behind it.
- Pets keep off a logo that sits at the very top of its block, and don't climb the round ends of pill-shaped bars.
- Two pets don't repeat the same tip within a minute, and small talk isn't stacked on another pet's bubble.
- The highlighter leaves button labels alone.
- Checking edges is spread over idle slices and backs off on pages that change all the time, so one scan stays within
  its budget on slower engines.
- A pet no longer stays with its head cut off by a sticky header or the top of the window. Ledges without room for its
  head are not places to go, and a pet left on one by a scroll runs out to a clear place or leaves until the page moves.
- After a trick a visitor picked, the pet steps off any words it had to stand in front of
  (`LocomotionAdapter.endOverContent`, optional).
- Links styled as buttons count as buttons when they only have side padding, and in Safari too.
- Pressing a pet closes an open pet menu.
- The pet menu works with a mouse or a finger again. Presses inside it were taken for presses outside, because the
  stage's shadow root is closed, and closed the menu before the click arrived.
- Long preformatted text split by a rule (a directory listing) is read piece by piece, so pets see the clear stretches.
- Pets don't stand on the few pixels of a ledge left at the side of the window, with half the body outside.
- A pet squeezed in front of words because another pet has the clear stretch moves somewhere else within a second or two.
- On a touch tablet the tips say "press and hold", not "right-click" (`StageViewportInfo.touch`, `PetWorld.viewport.touch`,
  optional).
- Newly scrolled-to cards are read before edges already known are checked again.
- The pet menu's "Skills" list no longer opens on top of the menu, where the press that opened it picked a trick. It
  opens beside the menu, on whichever side has room; on a phone it takes the menu's place, with a row to go back. Rows
  are taller for fingers, and a menu taller than the window scrolls.
- `PageSnapshot.platforms[].drawn` says whether a block's sides and lower edge are drawn. Rows and sections that only
  have a line on top are no longer walked around as if they were boxes.
- A pet let go of at the very side of the window, or left there, steps fully inside.
- Charts drawn on a canvas or in SVG count as words: their dates and scales can't be told apart from the picture.
- A target that has only just scrolled out from under a sticky header is found the moment it is asked for.
- On slow machines, cards and dialogs are found while something else on the page keeps repainting.
- "Sleep" in the pet menu lasts (`MindAdapter.sleep`, optional): the pet naps for a few minutes unless it is woken.
- Reading, the Bookmark Sprite follows the line it sits on with a fingertip.
- A side that isn't drawn is no longer a wall to climb, also when a card inside happens to share that side line.
- Choosing where a trick goes shows one line of help and a light frame around each choice, instead of a list of bare
  numbers. The list is still there for screen readers (`StageController.pickTarget` takes an optional `hint` and `theme`).
- Two pets side by side on a short ledge stay there. They used to take turns dropping through it and coming back,
  because the room they took up changed with every pose. A pet that has to leave for want of room hops off past the
  nearer side of the window instead of falling through the page, and doesn't come back to the same squeeze.
- A pet a visitor put down stays where it was put, even in front of words, when nothing else in view is clear. It moves
  on once the page scrolls.
- Tricks a pet starts by itself never take it below the fold.
- Lists nested several levels deep are no longer taken for one block of words as wide as the column, so pets use the
  empty side of long tables of contents.
- The highlighter only marks lines people can see. In a box that scrolls it could pick a line scrolled out of sight and
  paint thick bands across the whole box instead.
- On the window's bottom edge pets stand beside a picture, not in front of it, when there is room for them.
- A pet strolling around doesn't visit a short ledge that another pet already fills.
- Pets don't walk through each other. A pet strolling along a ledge under words stops in front of the other one; one that
  a visitor sent somewhere hops over it.
- A pet doing a trick a visitor asked for stays where the trick belongs, and the other pet steps aside
  (`LocomotionAdapter.holdGround`, optional). Camouflage used to end up on the wrong card.
- A seated pet no longer glides sideways when another one comes near. It gets up only when they really are too close, and
  then it walks.
- A pet that fell asleep keeps its sleeping pose for as long as it sleeps, instead of standing up with its eyes shut
  after half a minute.
- Speech bubbles no longer cut a letter off the end of a word next to them.
- The Bookmark Sprite sleeps tucked in behind the window's bottom edge, and behind a thin line with words beside it,
  instead of lying flat across the text. A pet that ends up somewhere else in its sleep picks its pose again for the
  new place.
- Speech bubbles keep off the other pet's body. `BubbleRenderPayload.keepOff` includes it.
- A pet on a small ledge leaves early when the other one is on its way there for a trick a visitor asked for, and doesn't
  hop back before it lands. `PetPeerInfo.holding` and `LocomotionSnapshot.holding` say which ledge that is.
- The magnifier is held: its handle points at the pet, and the Bookmark Sprite's ribbon reaches up to it when the line is
  too far away for its hand. `fx.magnify()` takes `holder` and `onMove`.
- Pages are read faster right after a swipe. Browsers give no idle time while a finger scrolls and for a moment after,
  so a card that had just come into view took about two seconds to be recognised; it now takes about 0.2 s.
- Tricks asked for right after scrolling to a card look again for a clear place to stand under the words before they
  settle for one in front of them.
- The Bookmark Sprite climbs with both hands on the wall side, never across its face, and its ribbon curls in behind its
  feet where it reaches the ground, with the tail whole. `VectorBody.chainPath` (optional) says where a chain is drawn.
- The read stamp keeps off the line above and never lands on a name or label with no blank after it, unless a visitor
  picks one.
- Icon buttons with a badge ("3+" on a bell) are kept clear as a whole, not only the badge's digits.
- A trick that works on a box's words is done from on top of the box when there is nowhere clear under it. The magnifier
  used to climb down and stand in front of the line it was reading.
- A visitor who asks for a trick the pet has just done waits one second, not three (`USER_AFTER_AUTO_SEC`), and not at all
  when the pet was in the middle of doing that trick by itself.
- A pet about to fall asleep at the very end of a ledge steps inside first, so its whole body is on it.
- A line drawn only under something (table and list rows, underlined headings) is a ledge now, and so is a code box with a
  very pale fill (`#f6f8fa` on white). On phones many pages had nothing else to stand on, and the pets stayed away. A thin
  line passing behind a pet's body no longer keeps it off the line below.
- Sleeping pets don't get up when the page changes its address (some sites do that on scroll).
- `paceTo` (kit-skills): a pet runs, not strolls, to where a visitor asked it to perform.
- Everything you can see of a pet can be pressed: the paper clip above its head and a ribbon flung out to the side used to ignore clicks and taps.
- Dog-ear: the glint left on the smoothed corner stays on the corner instead of running through the end of the card's title.
- A jump toward a ledge that has scrolled under the page header is called off instead of being tried again and again in
  mid-air, and a pet dropped where the edge of the screen cuts it in half steps inside.
- “Come here” goes to the ledge nearest the pointer, and for a few seconds follows the pointer if it moves on.
- `PetSkillMeta.needsPointer` (contracts): skills that need a mouse pointer are left out of the menu on touch screens.
  `standsNear` (kit-skills) lists the places to stand nearest a point.
- Words drawn by a page's style sheet (`::before` / `::after`: “deprecated” tags, chapter numbers, “New” badges, the
  titles of callouts) count as text too: pets and bubbles keep off them.
- The chameleon hangs only from the end of a card that has nothing written under it (`hangSpots`, `wordRects` in
  kit-motion). The “read” stamp keeps off other words on the same line.
- A pet asked to perform far across the window gets there even if it was still in the air when asked, and runs.
- Small logos and icons beside the words of a link or button are kept clear too.
- A ledge ends where the card on top of it begins. Edges are checked at points some way apart, and the stretch between a
  visible and a hidden point used to count as visible: a pet could walk behind a dark card along the lower edge of the
  section under it. The end is now measured to a few pixels, and boxes that cross an edge between two points are seen.
- Edges faded out by a CSS mask and boxes made see-through by `filter: opacity()` are no longer ledges.
- Tongue Tug: a chameleon squeezed between a button and the end of its ledge goes round to the roomier side.
- The magnifier hops straight onto the code box instead of running down to a far line and back first.
- “Come here” picks the nearest place where the body covers no words (`LocomotionAdapter.clearGround`, optional), and a pet
  that is already there hops to show it heard. It then stays for a few seconds instead of walking off at once.
- A pet jumping from one cell of a table down to the next row is no longer caught by the line of the cell beside it,
  which sent it to and fro between the two for as long as it wanted to go there.
- Picking a spot for a trick on a touch screen no longer opens the link under it, and the frames move with the page when
  it is scrolled meanwhile.
- Camouflage: a chameleon that can't stand on what it was asked to blend into changes colour where it is, instead of
  standing in front of it.
- Read Stamp works on big headlines: the sprite goes to the stand nearest the last word, and a visitor's stamp is not
  dropped for being a little far away. Paper Plane runs to the edge it takes off from.
- "Wake up" and "Come here" keep a pet up for two minutes, at night too (`MindAdapter.wake(stay)`).
- Soft glows, blurred blobs and gradients that fade to nothing are no longer ledges: the colour at the very edge is what
  counts, worked out from the gradient and the blur, not an average of the whole box. A background picture that is an SVG
  doesn't count as filling its box either.
- An outline drawn with a sharp `box-shadow` ring is an edge of its own, also when it has the same colour as the card.
- Picking a spot for Read Stamp, Highlighter or Magnifier always gets a performance. With nothing to stand on beside the
  words, the Bookmark Sprite does it from the nearest clear place, with its ribbon. A pet that really can't get there says
  so (`kit.skill.outOfReach`).
- Frames that would cover most of the window are left out when picking a spot, so there is always blank room to press to cancel.
- Liveliness set to "Off" means no tricks at all. The first one used to slip through.
- The magnifier is never bigger than the pet that holds it.
- A pet out of sight doesn't leave half a speech bubble at the edge of the window.
- Camouflage in front of the thing it was asked for takes that thing's colour; on the window's bottom edge, the page's.
- A visitor's Read Stamp on a paragraph that runs on below the window lands after the last line on screen.
- A photo without a frame on a pure white or black page is no ledge: product shots fade into such a page, and where the
  picture ends can't be known without reading its pixels. A line, a shadow, a veil or words on it make it one again.
- Slim bars across the bottom of the window (a phone's tab bar, a cookie strip) are stood on like tall ones; pets no
  longer wait half hidden behind them. A bar that comes up later takes the pets up with it.
- Messages that fade out but stay in the page no longer count, and pets make room for ones that fade in.
- A sidebar whose top is above the window is no longer climbed: a pet that did slid back from the top again and again.
- Picking a spot: a press on a heading inside an offered card picks the card, and the hint moves to the top of the window
  when it would cover offered spots at the bottom.
- Camouflage on the bottom edge of the window takes the colour of the section behind the body.
- Bars and floating buttons that sit in an empty wrapper, or inside a footer far down the page, are noticed. Pets used to
  stand in front of an "Add to basket" bar or a "Book" button whose wrapper has no size of its own.
- Buttons inside a bar that is always in front (a cookie bar, a tab bar) are never stood on: the bar hid the pet's legs.
- A pet no longer strolls to the bottom edge of the window to greet another pet waiting there: it was sent back at once,
  set off again, and hopped to and fro for up to a minute. It waves from where it is.
- Tick boxes, radio buttons, sliders and switches are kept clear, however small.
- A bar that sticks to the bottom of the window with `position: sticky` is stood on like a fixed one.
- Bubbles keep their own reading direction on right-to-left pages.
- A bar that sticks to the bottom of the window with `position: sticky` keeps the words scrolling behind it clear, like a
  fixed one; so does a tab bar at the end of an app's own layout: pets stand on its top edge, not in front of its labels.
- Picking a spot works on iPhone again: WebKit sends no click after a prevented `pointerdown`, so a tap did nothing.
- Pages where something changes all the time (a live counter, a ticker) and rows with a line under them: every change made
  the pets check every edge again, about a tenth of one processor core. Now it takes a few checks a second.
- While reading, the Bookmark Sprite's hand rests under its chin, not at the corner of its mouth.
- Pages with a zoom on their root element (`html { zoom }`): pets stand on the lines they see, at their own size. They used
  to hang beside them, off by the zoom. Scrolling areas that are zoomed or scaled, and the copies the magnifier shows, keep
  the right place and size too.
- Lists that are drawn anew every few seconds (scores, departures): a row that comes back in the same place is the same row,
  and the old one stays until the new one is known. Pets used to fall through at every redraw.
- Chat buttons inside a much larger see-through frame: what is in there can't be read, so pets keep clear of the frame's
  corner at the bottom of the window.
- Controls that are drawn beside a hidden tick box or radio button (colour swatches, on/off switches, custom ticks), and small
  coloured blocks that can be clicked, are kept clear like buttons, and nothing is stamped on them.
- Words written by the style sheet stand where they show: floated to the left of a table cell on phones, pushed to the far
  side of a flex row, on a line of their own aligned to the right. The blank between label and value stays free.
- Text set in columns: a paragraph that runs on into the next column counts in both, column by column.
- Small marks without words (ticks and crosses in a plan table, star ratings, status dots, icons outside a button), however they
  are drawn, are kept clear; so are the browser's own audio and video controls, progress bars and meters.
- A hint goes away as soon as the page scrolls words under it, also when the pet itself stands still.
