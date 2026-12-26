/**
 * The site's pets: every page is a real Pawge host (blueprint 9.5). Which pets live on a page is written in its HTML
 * (`<body data-pets>`); visitors change everything else in the pets' own menu, like on any other site.
 * Tabs of the same origin share the pets through Web Locks roaming.
 */
import { createPawge, type PawgeSdkInstance } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

type SitePetName = keyof typeof OFFICIAL_PETS;

let ready: Promise<PawgeSdkInstance> | null = null;
/** How many live on this page */
let homes = 0;

/**
 * Resolves once the pets are ready. Page and layout scripts run in no guaranteed order, so this waits for
 * `pawge-site:start` if needed. Never resolves on a page without pets.
 */
export function whenSitePawge(): Promise<PawgeSdkInstance> {
  if (ready) return ready;
  return new Promise((resolve) => {
    document.addEventListener(
      'pawge-site:start',
      () => {
        if (ready) void ready.then(resolve);
      },
      { once: true },
    );
  });
}

export function startSitePets(): void {
  const body = document.body;
  const pets = (body.dataset['pets'] ?? '').split(',').filter((n): n is SitePetName => Object.hasOwn(OFFICIAL_PETS, n));
  if (pets.length === 0) return;
  homes = pets.length;
  // With the keyboard there is no pointing at a pet: this opens its menu (components/Handbook.astro says so)
  const inst = createPawge({ pets: pets.map((n) => OFFICIAL_PETS[n]), locale: body.dataset['lang'] ?? 'en', hotkeys: { openMenu: 'Alt+M' } });
  ready = new Promise((resolve) => {
    const off = inst.on('ready', () => {
      off();
      resolve(inst);
    });
  });
  // They come once the thing they are to stand on has stopped moving (its entrance, in styles/site.css)
  const landing = [...document.querySelectorAll('[data-pawge-perch]')].flatMap((el) => el.getAnimations()).map((a) => a.finished);
  void Promise.allSettled(landing).then(() => inst.mount());
  document.dispatchEvent(new CustomEvent('pawge-site:start'));
}

let calls: Promise<unknown> = Promise.resolve();

/**
 * Calls a pet onto this page. A page keeps as many as it started with, so another one leaves: one that `wanted` says
 * nobody is looking at, if there is any. It goes once the new one is here: if that one can't be loaded, nobody has to.
 * Does nothing if that pet is already here.
 */
export function callPet(inst: PawgeSdkInstance, id: string, wanted: (petId: string) => boolean = () => false): Promise<void> {
  const swap = async (): Promise<void> => {
    const { slots } = inst.getStatus();
    if (!Object.hasOwn(OFFICIAL_PETS, id) || slots.some((s) => s.petId === id)) return;
    await inst.addPet(OFFICIAL_PETS[id as SitePetName]);
    const leaving = slots.length < homes ? undefined : (slots.find((s) => !wanted(s.petId)) ?? slots[0]);
    if (leaving) await inst.removePet(leaving.slotId);
  };
  // One at a time, or two calls would both send the same pet away
  const call = calls.then(swap);
  calls = call.catch(() => undefined);
  return call;
}
