import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

// Read before the client starts, because it clears the link's details from the address.
const linkParams = new URLSearchParams(location.hash.slice(1));
export const openedFromLink = linkParams.has('access_token');
/** The link was for choosing a new password. */
export const resettingPassword = openedFromLink && linkParams.get('type') === 'recovery';
export const linkFailed = linkParams.has('error');

/** null until a Supabase project is set up. Walks then stay on this device, with no sign-in. */
export const supabase = url && key ? createClient(url, key) : null;
