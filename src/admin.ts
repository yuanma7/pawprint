// The page for looking at reported notes. The database checks who is an admin before it sends or changes
// anything, so this page has nothing to hide from anyone else who opens it.

import './style.css';
import { byId, line } from './dom';
import { supabase } from './supabase';

interface Reported {
  id: string; // of a report
  place: string;
  text: string; // as it is now
  reported_text: string; // as it was then
  photos: string[];
  reasons: Record<string, number>;
  removed: boolean;
}

const REASONS: Record<string, string> = {
  wrong: 'wrong or out of date',
  rude: 'rude or upsetting',
  private: 'shows private information',
  spam: 'spam or an ad',
};
const FAILED = 'That didn’t work. Check your signal and try again.';

function say(message: string, showLink = false): void {
  byId('admin-message').textContent = message;
  byId('admin-message').hidden = message === '';
  byId('admin-link').hidden = !showLink;
}

function photo(id: string, number: number): HTMLImageElement {
  const image = document.createElement('img');
  image.alt = `Photo ${number}`;
  void supabase?.storage.from('place-photos').download(`${id}.jpg`).then(({ data }) => {
    if (data) image.src = URL.createObjectURL(data);
    else image.alt = `Photo ${number} couldn’t load`;
  });
  return image;
}

function action(text: string, note: Reported, remove: boolean, className: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.addEventListener('click', async () => {
    if (!supabase) return;
    button.disabled = true;
    const { error } = await supabase.rpc('review_note', { report_id: note.id, remove });
    button.disabled = false;
    if (error) {
      console.warn('Could not review the note', error);
      return say(FAILED);
    }
    await load();
  });
  return button;
}

function item(note: Reported): HTMLLIElement {
  const card = document.createElement('li');
  card.className = 'card';
  const title = document.createElement('h2');
  title.textContent = note.place;
  const reasons = Object.entries(note.reasons).map(([reason, people]) => `${REASONS[reason] ?? reason} (${people})`);
  card.append(
    title,
    line('note-by', `${note.removed ? 'Removed. ' : ''}Reported as ${reasons.join(', ')}`),
    line('admin-note', note.text || (note.photos.length > 0 ? 'Only photos' : 'The writer has cleared this note')),
  );
  if (note.reported_text !== note.text) card.append(line('note-by', `When it was reported: “${note.reported_text}”`));
  if (note.photos.length > 0) {
    const photos = document.createElement('div');
    photos.className = 'admin-photos';
    photos.append(...note.photos.map((id, i) => photo(id, i + 1)));
    card.append(photos);
  }
  const actions = document.createElement('div');
  actions.className = 'admin-actions';
  if (note.removed) actions.append(action('Put it back', note, false, 'secondary'));
  else actions.append(action('Remove note', note, true, 'submit'), action('Keep note', note, false, 'secondary'));
  card.append(actions);
  return card;
}

async function load(): Promise<void> {
  if (!supabase) return say('Accounts aren’t set up here.');
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return say('Sign in to Pawprint first, then open this page again.', true);
  const { data: isAdmin, error: problem } = await supabase.rpc('is_admin');
  if (problem) return say(FAILED);
  if (!isAdmin) return say('This page is only for Pawprint’s admins.', true);
  const { data, error } = await supabase.rpc('reported_notes');
  if (error) return say(FAILED);
  const notes = data as Reported[];
  byId('reported').replaceChildren(...notes.map(item));
  byId('reported').hidden = notes.length === 0;
  const waiting = notes.filter((note) => !note.removed).length;
  say(waiting === 0 ? 'Nothing to review.' : waiting === 1 ? '1 note to review' : `${waiting} notes to review`);
}

void load();
