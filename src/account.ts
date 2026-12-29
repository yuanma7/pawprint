import { closeOnBackdrop, byId } from './dom';
import { linkFailed, openedFromLink, supabase } from './supabase';
import { sync } from './sync';
import { adoptLocalWalks, forgetAccount, hasLocalWalks, useAccount, waitingCount } from './walks';

interface Account {
  id: string;
  email: string;
}

// Kept apart from Supabase's own session, which can't be renewed without a signal.
// That way the app still opens on a walk with no reception.
const ACCOUNT_KEY = 'pawprint.account';

const signInForm = byId<HTMLFormElement>('sign-in-form');
const emailInput = byId<HTMLInputElement>('email');
const signInError = byId('sign-in-error');
const sendButton = byId<HTMLButtonElement>('send-link');
const accountSheet = byId<HTMLDialogElement>('account-sheet');
const signOutButton = byId<HTMLButtonElement>('sign-out');

let account: Account | null = null;
let sentTo = '';
let onChange: () => void = () => {};

function readAccount(): Account | null {
  try {
    const saved = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null');
    return typeof saved?.id === 'string' && typeof saved?.email === 'string' ? saved : null;
  } catch {
    return null;
  }
}

function render(): void {
  const needsSignIn = supabase !== null && account === null;
  byId('sign-in').hidden = !needsSignIn;
  byId('home').hidden = needsSignIn;
  byId('open-account').hidden = account === null;

  byId('ask-email').hidden = sentTo !== '';
  byId('email-sent').hidden = sentTo === '';
  byId('sent-to').textContent = sentTo;
  byId('change-email').hidden = sentTo === '';
  byId('adopt-note').hidden = !needsSignIn || !hasLocalWalks();
  sendButton.textContent = sentTo ? 'Send again' : 'Send me a link';
}

function setAccount(next: Account | null): void {
  account = next;
  useAccount(next?.id ?? null);
  if (next) {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
    adoptLocalWalks(next.id);
    sentTo = '';
  } else {
    localStorage.removeItem(ACCOUNT_KEY);
    accountSheet.close();
  }
  render();
  onChange();
}

function showSignInError(message: string): void {
  signInError.textContent = message;
  signInError.hidden = message === '';
}

async function sendLink(email: string): Promise<void> {
  if (!supabase) return;
  showSignInError('');
  sendButton.disabled = true;
  sendButton.textContent = 'Sending…';
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: location.origin + location.pathname },
  });
  sendButton.disabled = false;

  if (!error) sentTo = email;
  render();
  if (!error) {
    byId('sent-title').focus();
  } else if (error.status === 429) {
    showSignInError('Too many links requested. Wait a few minutes, then try again.');
  } else if (!error.status) {
    showSignInError("Couldn't connect. Check your signal and try again.");
  } else {
    console.error('Could not send the sign-in link', error);
    showSignInError("The link couldn't be sent. Check the email address and try again.");
  }
}

signInForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const email = emailInput.value.trim();
  if (!sentTo && (!email || !emailInput.checkValidity())) {
    showSignInError('Enter your email address, like name@example.com.');
    emailInput.focus();
    return;
  }
  void sendLink(sentTo || email);
});

byId('change-email').addEventListener('click', () => {
  sentTo = '';
  showSignInError('');
  render();
  emailInput.focus();
});

byId('open-account').addEventListener('click', () => {
  if (!account) return;
  const waiting = waitingCount(account.id);
  byId('account-email').textContent = account.email;
  byId('account-waiting').hidden = waiting === 0;
  byId('account-waiting').textContent =
    waiting === 1
      ? "1 walk hasn't uploaded yet. If you sign out now, it stays on this device until you sign in again."
      : `${waiting} walks haven't uploaded yet. If you sign out now, they stay on this device until you sign in again.`;
  accountSheet.showModal();
});

byId('close-account').addEventListener('click', () => accountSheet.close());
closeOnBackdrop(accountSheet);

signOutButton.addEventListener('click', async () => {
  if (!supabase || !account) return;
  const { id } = account;
  signOutButton.disabled = true;
  // Signs out this device only. It works without a signal, so a failed request can be ignored.
  await supabase.auth.signOut({ scope: 'local' });
  forgetAccount(id);
  setAccount(null);
  signOutButton.disabled = false;
});

export function startAccount(listener: () => void): void {
  onChange = listener;
  if (!supabase) {
    render();
    return;
  }

  account = readAccount();
  useAccount(account?.id ?? null);
  render();
  if (linkFailed && !account) {
    showSignInError('That link has expired or was already used. Send yourself a new one.');
    history.replaceState(null, '', location.pathname + location.search);
  }
  if (openedFromLink && !account) {
    sendButton.disabled = true;
    sendButton.textContent = 'Signing you in…';
  }

  supabase.auth.onAuthStateChange((event, session) => {
    // Supabase must not be called from inside this callback, so wait until it has finished.
    setTimeout(() => {
      if (session?.user) {
        const { id, email = '' } = session.user;
        if (account?.id !== id || account.email !== email) setAccount({ id, email });
        void sync();
      } else if (event === 'SIGNED_OUT' && account) {
        setAccount(null);
      }
      if (event === 'INITIAL_SESSION' && !account) {
        sendButton.disabled = false;
        render();
        if (openedFromLink) showSignInError("That link didn't work. Send yourself a new one.");
      }
    }, 0);
  });
}
