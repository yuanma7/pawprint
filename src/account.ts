import { isAuthError, type AuthError, type SupabaseClient } from '@supabase/supabase-js';
import { face } from './avatar';
import { startDeleteAccount } from './delete-account';
import { byId, closeOnBackdrop, line } from './dom';
import { adoptLocalDogs, forgetDogs, readDogs, waitingDogs } from './dogs';
import { adoptLocalPhotos, dropPhotos, forgetPhotos, keepDrafts, waitingPhotos } from './photos';
import { adoptLocalPlaces, forgetPlaces, readPlaces, waitingPlaces } from './place-details';
import { forgetReminder, receiveReminder, renderReminderSetting } from './reminder';
import { goTo } from './screens';
import { forgetSharedPlaces } from './shared-places';
import { forgetShares, readShares, sharedAs } from './shares';
import { linkFailed, openedFromLink, resettingPassword, supabase } from './supabase';
import { forgetSync, sync } from './sync';
import { hideToast, showToast } from './toast';
import { adoptLocalWalks, forgetAccount, hasLocalWalks, useAccount, waitingCount } from './walks';

interface Account {
  id: string;
  email: string;
  name: string; // first name, empty on accounts from before names were added
  photo: string | null; // only they can see it
}

// Kept apart from Supabase's own session, which can't be renewed without a signal.
// That way the app still opens on a walk with no reception.
const ACCOUNT_KEY = 'pawprint.account';
// Set while someone uses the app without an account, so that they aren't asked to sign in each time.
const GUEST_KEY = 'pawprint.guest';
const MIN_PASSWORD = 8;
const EXPIRED = 'That link has expired or was already used. Try signing in, or ask for a new one.';

type Mode = 'sign-in' | 'create' | 'forgot' | 'sent' | 'new-password';

const SCREENS: Record<Mode, { title: string; text: string; submit: string; other: string }> = {
  'sign-in': {
    title: 'Sign in',
    text: '',
    submit: 'Sign in',
    other: 'Create account',
  },
  create: {
    title: 'Create account',
    text: '',
    submit: 'Create account',
    other: 'I have an account',
  },
  forgot: {
    title: 'Reset your password',
    text: 'Enter your email and we’ll send you a link to choose a new one.',
    submit: 'Send link',
    other: 'Back to sign in',
  },
  sent: { title: 'Check your email', text: '', submit: 'Back to sign in', other: 'Send it again' },
  'new-password': {
    title: 'Choose a new password',
    text: '',
    submit: 'Save password',
    other: 'Back to sign in',
  },
};

const signInForm = byId<HTMLFormElement>('sign-in-form');
const nameInput = byId<HTMLInputElement>('first-name');
const emailInput = byId<HTMLInputElement>('email');
const signInError = byId('sign-in-error');
const passwordInput = byId<HTMLInputElement>('password');
const submitButton = byId<HTMLButtonElement>('auth-submit');
const signOutButton = byId<HTMLButtonElement>('sign-out');

let account: Account | null = null;
let guest = false;
let signInOpen = openedFromLink || linkFailed; // a guest has gone to the sign-in screen
let mode: Mode = resettingPassword ? 'new-password' : 'sign-in';
let sent: { to: string; kind: 'signup' | 'recovery' } | null = null;
let busy = ''; // what the main button says while waiting for Supabase
let onChange: () => void = () => {};

function readAccount(): Account | null {
  try {
    const saved = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null');
    if (typeof saved?.id !== 'string' || typeof saved?.email !== 'string') return null;
    return { ...saved, name: typeof saved.name === 'string' ? saved.name : '', photo: typeof saved.photo === 'string' ? saved.photo : null };
  } catch {
    return null;
  }
}

function readGuest(): boolean {
  try {
    return localStorage.getItem(GUEST_KEY) !== null;
  } catch {
    return false;
  }
}

function render(): void {
  const needsSignIn = account === null && (!guest || signInOpen);
  const showSignIn = supabase !== null && (needsSignIn || mode === 'new-password');
  byId('sign-in').hidden = !showSignIn;
  byId('home').hidden = showSignIn;
  byId('tab-account').hidden = supabase === null;

  const { title, text, submit, other } = SCREENS[mode];
  const hasPassword = mode === 'sign-in' || mode === 'create' || mode === 'new-password';
  byId('auth-title').textContent = title;
  let message = text;
  if (mode === 'sent' && sent?.kind === 'signup') {
    message = `We sent a link to ${sent.to}. Open it to finish creating your account. If it doesn't arrive in a few minutes, look in your spam folder.`;
  } else if (mode === 'sent' && sent) {
    // The same for everyone, so that nobody can find out here who has an account.
    message = `If ${sent.to} has a Pawprint account, we’ve sent a link to choose a new password. It can take a few minutes.`;
  }
  byId('auth-text').textContent = message;
  byId('auth-text').hidden = byId('auth-text').textContent === '';
  byId('first-name-field').hidden = byId('privacy-note').hidden = mode !== 'create';
  byId('adopt-note').hidden = !(mode === 'sign-in' || mode === 'create') || !(hasLocalWalks() || readDogs(null).length > 0);
  byId('email-field').hidden = mode === 'sent' || mode === 'new-password';
  byId('password-field').hidden = !hasPassword;
  byId('password-label').textContent = mode === 'new-password' ? 'New password' : 'Password';
  passwordInput.autocomplete = mode === 'sign-in' ? 'current-password' : 'new-password';
  passwordInput.placeholder = mode === 'sign-in' ? 'Your password' : `At least ${MIN_PASSWORD} characters`;
  byId('forgot-password').hidden = mode !== 'sign-in';
  submitButton.textContent = busy || submit;
  submitButton.disabled = busy !== '';
  byId('auth-other').textContent = other;
  byId('continue-as-guest').hidden = account !== null || mode === 'new-password';
}

function setMode(next: Mode): void {
  mode = next;
  passwordInput.value = '';
  showSignInError('');
  render();
  byId('auth-title').focus();
}

/** Takes a guest to the sign-in screen. */
export function openSignIn(next: Mode): void {
  signInOpen = true;
  setMode(next);
}

/** Returns a guest to the app from the sign-in screen. */
function closeSignIn(): void {
  signInOpen = false;
  setMode('sign-in');
}

function setAccount(next: Account | null): void {
  account = next;
  guest = false;
  localStorage.removeItem(GUEST_KEY);
  forgetSync();
  if (signInOpen) goTo('walks'); // a guest gets here from the Account tab
  signInOpen = false;
  useAccount(next?.id ?? null);
  if (next) {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
    adoptLocalPhotos(next.id);
    adoptLocalDogs(next.id);
    adoptLocalPlaces(next.id);
    adoptLocalWalks(next.id);
    passwordInput.value = '';
  } else {
    localStorage.removeItem(ACCOUNT_KEY);
    goTo('walks');
  }
  render();
  onChange();
}

function showSignInError(message: string): void {
  signInError.textContent = message;
  signInError.hidden = message === '';
}

function explain(error: AuthError): string {
  if (error.status === 429) return 'Too many emails requested. Wait a while, then try again.';
  if (!error.status) return "Couldn't connect. Check your signal and try again.";
  switch (error.code) {
    case 'invalid_credentials':
      return "That email and password don't match. Try again, or reset your password.";
    case 'weak_password':
      return 'That password is too easy to guess. Try a longer one.';
    case 'same_password':
      return "That's already your password. Choose a different one.";
    default:
      console.error('Sign-in problem', error);
      return 'Something went wrong. Check your details and try again.';
  }
}

/** Sends the email again, or for the first time when resetting a password. */
async function sendEmail(client: SupabaseClient, to: string, kind: 'signup' | 'recovery'): Promise<void> {
  const redirect = location.origin + location.pathname;
  const { error } =
    kind === 'signup'
      ? await client.auth.resend({ type: 'signup', email: to, options: { emailRedirectTo: redirect } })
      : await client.auth.resetPasswordForEmail(to, { redirectTo: redirect });
  // Supabase only says "too many" about an email that has an account, so that isn't passed on.
  const tellsWhoHasAnAccount = kind === 'recovery' && error?.status === 429;
  if (error && !tellsWhoHasAnAccount) throw error;
  sent = { to, kind };
  setMode('sent');
}

async function createAccount(client: SupabaseClient, name: string, email: string, password: string): Promise<void> {
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: location.origin + location.pathname, data: { first_name: name } },
  });
  // With email confirmation on, Supabase reports an existing account as a user with no identities.
  if (error?.code === 'user_already_exists' || data.user?.identities?.length === 0) {
    setMode('sign-in');
    showSignInError('You already have an account. Sign in, or tap “Forgot password?” to set a new password.');
    return;
  }
  if (error) throw error;
  if (data.session) return; // confirmation is off, so they are signed in already
  sent = { to: email, kind: 'signup' };
  setMode('sent');
}

async function signIn(client: SupabaseClient, email: string, password: string): Promise<void> {
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error?.code === 'email_not_confirmed') {
    sent = { to: email, kind: 'signup' };
    setMode('sent');
    return;
  }
  if (error) throw error;
}

async function savePassword(client: SupabaseClient, password: string): Promise<void> {
  const { error } = await client.auth.updateUser({ password });
  if (error) throw error;
  await signOut(); // the link signed them in
  setMode('sign-in');
  showToast('Password saved. Sign in with it now.', null, 'auth-status');
}

/** Checks the form, and says what is wrong if it can't be sent. */
function isReady(email: string, password: string): boolean {
  if (mode === 'create' && !nameInput.value.trim()) {
    showSignInError('Enter your first name.');
    nameInput.focus();
    return false;
  }
  if (mode !== 'new-password' && (!email || !emailInput.checkValidity())) {
    showSignInError('Enter your email address, like name@example.com.');
    emailInput.focus();
    return false;
  }
  if (mode === 'forgot') return true;
  if (!password) {
    showSignInError('Enter your password.');
  } else if (mode !== 'sign-in' && password.length < MIN_PASSWORD) {
    showSignInError(`Use at least ${MIN_PASSWORD} characters for your password.`);
  } else {
    return true;
  }
  passwordInput.focus();
  return false;
}

async function whileBusy(work: () => Promise<void>): Promise<void> {
  hideToast();
  showSignInError('');
  busy = 'One moment…';
  render();
  try {
    await work();
  } catch (error) {
    if (!isAuthError(error)) throw error;
    showSignInError(explain(error));
  } finally {
    busy = '';
    render();
  }
}

signInForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  if (!supabase || busy) return;
  if (mode === 'sent') return setMode('sign-in');
  if (!isReady(email, password)) return;
  const client = supabase;

  await whileBusy(async () => {
    if (mode === 'sign-in') await signIn(client, email, password);
    else if (mode === 'create') await createAccount(client, nameInput.value.trim(), email, password);
    else if (mode === 'forgot') await sendEmail(client, email, 'recovery');
    else if (mode === 'new-password') await savePassword(client, password);
  });
});

byId('forgot-password').addEventListener('click', () => {
  if (!busy) setMode('forgot');
});
byId('auth-other').addEventListener('click', async () => {
  if (!supabase || busy) return;
  const client = supabase;
  if (mode === 'sent' && sent) {
    const { to, kind } = sent;
    await whileBusy(async () => {
      await sendEmail(client, to, kind);
      showToast('Link sent again', null, 'auth-status');
    });
    return;
  }
  if (mode === 'new-password') await signOut(); // the link signed them in
  setMode(mode === 'sign-in' ? 'create' : 'sign-in');
});

byId('continue-as-guest').addEventListener('click', () => {
  if (busy) return;
  guest = true;
  localStorage.setItem(GUEST_KEY, 'yes');
  closeSignIn();
  goTo('walks');
  onChange();
});
byId('guest-create').addEventListener('click', () => openSignIn('create'));
byId('guest-sign-in').addEventListener('click', () => openSignIn('sign-in'));
// The phone's back button takes a guest out of the sign-in screen.
window.addEventListener('popstate', () => {
  if (guest && signInOpen) closeSignIn();
});

function setProfile(name: string, photo: string | null): void {
  if (!account) return;
  account = { ...account, name, photo };
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
  onChange();
}

export const profilePhoto = (): string | null => account?.photo ?? null;

/** Returns what went wrong, or nothing once it is saved. */
export async function saveProfile(name: string, photo: string | null): Promise<string> {
  if (!supabase || !account) return 'Sign in to change your profile.';
  const { id, photo: old } = account;
  const { error } = await supabase.auth.updateUser({ data: { first_name: name, photo } });
  if (error) return explain(error);
  if (account?.id !== id) return '';
  try {
    if (photo) await keepDrafts([photo]);
  } catch (problem) {
    console.warn('Could not keep the photo', problem);
    await supabase.auth.updateUser({ data: { photo: old } });
    return "Your photo couldn't be saved. Check that your browser allows site storage.";
  }
  if (old && old !== photo) dropPhotos([old], 'profile');
  setProfile(name, photo);
  void sync();
  return '';
}

// Asked for when someone wants to share with their name, but hasn't added it.
const nameSheet = byId<HTMLDialogElement>('name-sheet');
const newNameInput = byId<HTMLInputElement>('new-name');
const nameError = byId('name-error');

function showNameError(message: string): void {
  nameError.textContent = message;
  nameError.hidden = message === '';
}

/** Empty for a guest, and for accounts from before names were added. */
export const firstName = (): string => account?.name ?? '';

export function askFirstName(): void {
  newNameInput.value = account?.name ?? '';
  showNameError('');
  nameSheet.showModal();
  newNameInput.focus();
}
byId('cancel-name').addEventListener('click', () => nameSheet.close());
closeOnBackdrop(nameSheet);
byId('name-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = newNameInput.value.trim();
  if (!name) return showNameError('Enter your first name.');
  const button = byId<HTMLButtonElement>('save-name');
  if (!supabase || button.disabled) return;
  button.disabled = true;
  showNameError('');
  const { error } = await supabase.auth.updateUser({ data: { first_name: name } });
  button.disabled = false;
  if (error) return showNameError(explain(error));
  setProfile(name, profilePhoto());
  nameSheet.close();
});

function renderShared(): void {
  byId('shared').hidden = account === null; // guests can't share
  if (!account) return;
  const details = new Map(readPlaces(account.id).map((known) => [known.key, known.place]));
  const shared = readShares(account.id)
    .flatMap((share) => ({ share, place: details.get(share.key) }))
    .flatMap(({ share, place }) => (place ? [{ share, place }] : []))
    .sort((a, b) => a.place.name.localeCompare(b.place.name));
  byId('none-shared').hidden = shared.length > 0;
  byId('shared-places').hidden = shared.length === 0;
  byId('shared-places').replaceChildren(
    ...shared.map(({ share, place }) => {
      const button = document.createElement('button');
      button.type = 'button';
      const text = line('walk-info', '');
      text.append(line('shared-name', place.name), line('shared-how', sharedAs(share, firstName())));
      button.append(text);
      button.addEventListener('click', () => goTo('place', place));
      const item = document.createElement('li');
      item.append(button);
      return item;
    }),
  );
}

export function renderAccount(): void {
  byId('account-face').replaceChildren(face('account-icon', firstName(), profilePhoto()));
  byId('account-title').textContent = account ? account.name || 'Signed in as' : 'You’re a guest';
  byId('edit-profile').hidden = account === null;
  renderReminderSetting();
  renderShared();
  byId('guest-actions').hidden = account !== null;
  byId('delete-account').hidden = account === null;
  signOutButton.hidden = account === null;
  if (!account) {
    byId('account-email').textContent = 'No account yet';
    byId('account-waiting').hidden = false;
    byId('account-waiting').textContent =
      'Your walks are only on this device, and clearing your browser data deletes them. Create an account to keep them safe and see them on all your devices.';
    return;
  }
  const walks = waitingCount(account.id);
  const dogs = waitingDogs(account.id);
  const photos = waitingPhotos(account.id);
  const places = waitingPlaces(account.id);
  const waiting = walks + dogs + places + photos;
  const what = [
    walks > 0 ? `${walks} ${walks === 1 ? 'walk' : 'walks'}` : '',
    dogs > 0 ? `${dogs} ${dogs === 1 ? 'dog' : 'dogs'}` : '',
    places > 0 ? `${places} ${places === 1 ? 'place' : 'places'}` : '',
    photos > 0 ? `${photos} ${photos === 1 ? 'photo' : 'photos'}` : '',
  ]
    .filter(Boolean)
    .join(' and ');
  byId('account-email').textContent = account.email;
  byId('account-waiting').hidden = waiting === 0;
  byId('account-waiting').textContent =
    waiting === 1
      ? `${what} hasn't uploaded yet. If you sign out now, it stays on this device until you sign in again.`
      : `${what} haven't uploaded yet. If you sign out now, they stay on this device until you sign in again.`;
}

async function signOut(): Promise<void> {
  if (!supabase || !account) return;
  const { id } = account;
  signOutButton.disabled = true;
  // Signs out this device only. It works without a signal, so a failed request can be ignored.
  await supabase.auth.signOut({ scope: 'local' });
  forgetAccount(id);
  forgetDogs(id);
  forgetPlaces(id);
  forgetShares(id);
  forgetReminder(id);
  forgetSharedPlaces(id);
  await forgetPhotos();
  if (account) setAccount(null); // unless Supabase's own sign-out message came first
  signOutButton.disabled = false;
}
signOutButton.addEventListener('click', () => void signOut());

/** Clears everything about a deleted account, even what hasn't been uploaded. */
async function forgetDeleted(): Promise<void> {
  if (!supabase || !account) return;
  const { id } = account;
  await supabase.auth.signOut({ scope: 'local' });
  if (account) setAccount(null); // first, as this also stops a sync from putting anything back
  for (const key of Object.keys(localStorage)) if (key.endsWith(`.${id}`)) localStorage.removeItem(key);
  await forgetPhotos();
  setMode('sign-in');
  showToast('Account deleted', null, 'auth-status');
}
startDeleteAccount(forgetDeleted);
byId('set-up-sign-out').addEventListener('click', () => void signOut());

export function startAccount(listener: () => void): void {
  onChange = listener;
  if (!supabase) {
    render();
    return;
  }

  account = readAccount();
  guest = account === null && readGuest();
  useAccount(account?.id ?? null);
  if (openedFromLink && !account) busy = 'Signing you in…';
  render();
  if (linkFailed && !account) {
    showSignInError(EXPIRED);
    history.replaceState(null, '', location.pathname + location.search);
  }

  supabase.auth.onAuthStateChange((event, session) => {
    // Supabase must not be called from inside this callback, so wait until it has finished.
    setTimeout(() => {
      if (session?.user) {
        const { id, email = '', user_metadata: details } = session.user;
        const name = typeof details?.first_name === 'string' ? details.first_name : '';
        const photo = typeof details?.photo === 'string' ? details.photo : null;
        if (openedFromLink && busy) {
          busy = '';
          render();
        }
        if (account?.id !== id || account.email !== email) setAccount({ id, email, name, photo });
        else if (account.name !== name || account.photo !== photo) setProfile(name, photo);
        receiveReminder(id, details);
        void sync();
      } else if (event === 'SIGNED_OUT' && account) {
        setAccount(null);
      }
      // Only after a link: otherwise this could wipe a password that is being typed.
      if (event === 'INITIAL_SESSION' && !account && openedFromLink) {
        busy = '';
        setMode('sign-in');
        showSignInError("That link didn't work. Try signing in, or ask for a new one.");
      }
    }, 0);
  });
}
