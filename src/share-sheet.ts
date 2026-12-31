import { askFirstName, firstName, openSignIn } from './account';
import { byId, closeOnBackdrop, line } from './dom';
import { showPhoto } from './photos';
import { detailsOf, hasDetails, markAsked, placeKey } from './place-details';
import { knownFacts, inOneLine } from './place-words';
import type { Place } from './places';
import { readShares, shareOf, writeShares, type Share } from './shares';
import { supabase } from './supabase';
import { sync } from './sync';
import { showToast } from './toast';
import { currentAccount } from './walks';

const FAILED = "This place couldn't be shared. Check your signal and try again.";
const STILL_SHARED = "This place is still shared. Check your signal and try again.";

const sheet = byId<HTMLDialogElement>('share-sheet');
const errorText = byId('share-error');
const anonymousButton = byId<HTMLButtonElement>('share-anonymously');
const namedButton = byId<HTMLButtonElement>('share-named');
const privateButton = byId<HTMLButtonElement>('keep-private');

let place: Place = { name: '' };
let busy = false;
let onChange: () => void = () => {};

/** Only places from the search: a typed-in one could be anything, such as "Home". */
const isReal = ({ id, lat, lng }: Place) => id !== undefined && lat !== undefined && lng !== undefined;

const sharedAs = ({ withName }: Share) => (withName ? `Shared as ${firstName() || 'you'}` : 'Shared anonymously');

function showError(message: string): void {
  errorText.textContent = message;
  errorText.hidden = message === '';
}

/** Who can see a place's details, for its page. */
export function renderShareRow(shown: Place): void {
  const share = shareOf(shown);
  byId('share-row').hidden = !supabase || !hasDetails(detailsOf(shown));
  byId('share-text').textContent = share ? sharedAs(share) : 'Only you can see these details';
  const button = byId('open-share');
  button.hidden = !isReal(shown);
  button.textContent = share ? 'Change' : 'Share';
  if (share) button.setAttribute('aria-label', 'Change how it is shared');
  else button.removeAttribute('aria-label');
  if (sheet.open) renderSheet();
}

/** Who will see what is being typed, for the Edit details form. */
export function whoSees(shown: Place): string {
  if (shareOf(shown)) return 'Other dog owners will see your changes';
  return supabase && isReal(shown) ? 'Only you can see this unless you share it' : 'Only you can see this';
}

function renderPreview(): void {
  const details = detailsOf(place);
  if (!details) return;
  const photos = details.photos.map((id, i) => {
    const shot = line('share-photo', '');
    shot.setAttribute('role', 'img');
    shot.setAttribute('aria-label', `Photo ${i + 1}`);
    showPhoto(shot, id, 'place');
    return shot;
  });
  const row = line('share-photos', '');
  row.append(...photos);
  const texts = [inOneLine(knownFacts(details)), details.times, details.note].filter(Boolean);
  byId('share-preview').replaceChildren(
    line('share-name', place.name),
    ...texts.map((text) => line('', text)),
    ...(photos.length > 0 ? [row] : []),
  );
}

function renderSheet(): void {
  const isGuest = currentAccount() === null;
  const share = shareOf(place);
  const name = firstName();
  byId('share-title').textContent = share ? 'How should we share this?' : 'Share with other dog owners?';
  byId('share-intro').textContent = isGuest
    ? 'You need an account to share. Your walks, dogs and places will be added to it.'
    : 'This is what they’ll see. Your dogs and walks stay private, including walk photos. If you share anonymously, other dog owners won’t see your name, but Pawprint can.';
  byId('share-preview').hidden = isGuest;
  // Such as "12 Elm Street", but not "1000 Steps".
  const isAddress = /^\d+[a-z]?([/-]\d+[a-z]?)?\s.*\b(street|st|road|rd|avenue|ave|court|ct|drive|dr|lane|ln|place|pl|crescent|cres|close|way|parade|pde|terrace|tce|grove|gr)\b/i.test(place.name);
  byId('share-warning').hidden = isGuest || !isAddress;
  byId('share-choices').hidden = isGuest;
  byId('share-guest').hidden = !isGuest;
  namedButton.textContent = name ? `Share as ${name}` : 'Share with my first name';
  privateButton.textContent = share ? 'Stop sharing' : 'Keep private';
  for (const button of [anonymousButton, namedButton, privateButton]) button.disabled = busy;
}

function open(which: Place): void {
  place = which;
  showError('');
  renderPreview();
  renderSheet();
  sheet.showModal();
}

/** Asks whether to share a place, once. Returns false if there is no need to ask. */
export function offerShare(which: Place): boolean {
  const details = detailsOf(which);
  if (!supabase || currentAccount() === null || !isReal(which) || !hasDetails(details)) return false;
  if (details.shareAsked || shareOf(which)) return false;
  open(which);
  return true;
}

/** Shares the place, or stops sharing it. The database has to agree before the app says it is done. */
async function change(withName: boolean | null): Promise<void> {
  const account = currentAccount();
  if (!supabase || !account || busy) return;
  const shared = place;
  const key = placeKey(shared);
  busy = true;
  showError('');
  renderSheet();
  try {
    if (withName !== null) {
      // The details have to be in the database before they can be shared.
      await sync();
      if (!detailsOf(shared)?.synced) throw new Error('The details have not uploaded');
    }
    const { error } =
      withName === null
        ? await supabase.from('shares').delete().eq('place_key', key)
        : await supabase.from('shares').upsert({ place_key: key, with_name: withName });
    if (error) throw error;
  } catch (error) {
    console.warn('Could not change how a place is shared', error);
    showError(withName === null ? STILL_SHARED : FAILED);
    return;
  } finally {
    busy = false;
    renderSheet();
  }
  if (currentAccount() !== account) return;
  const others = readShares(account).filter((share) => share.key !== key);
  writeShares(account, withName === null ? others : [...others, { key, withName }]);
  sheet.close();
  showToast(withName === null ? 'No longer shared' : sharedAs({ key, withName }), null, 'place-status');
}

anonymousButton.addEventListener('click', () => void change(false));
namedButton.addEventListener('click', () => {
  if (firstName()) void change(true);
  else askFirstName();
});
privateButton.addEventListener('click', () => {
  if (shareOf(place)) void change(null);
  else sheet.close();
});
closeOnBackdrop(sheet);
// However it is closed, that was their answer.
sheet.addEventListener('close', () => {
  if (currentAccount() !== null) markAsked(place);
  onChange();
});

for (const [id, mode] of [['share-create', 'create'], ['share-sign-in', 'sign-in']] as const) {
  byId(id).addEventListener('click', () => {
    sheet.close();
    openSignIn(mode);
  });
}

/** The listener runs after the sheet closes. */
export function startShareSheet(shown: () => Place, listener: () => void): void {
  onChange = listener;
  byId('open-share').addEventListener('click', () => open(shown()));
}
