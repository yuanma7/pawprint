// Nearby opens once enough places have been shared. Until then, it says how many there are.
import { byId } from './dom';
import { supabase } from './supabase';

const GOAL = 50;

let request = 0;

export async function showNearbyCount(): Promise<void> {
  const mine = ++request;
  byId('nearby-bar').hidden = true;
  byId('nearby-count').textContent = '';
  if (!supabase) return;
  const { data, error } = await supabase.rpc('shared_place_count');
  if (mine !== request) return;
  if (error || typeof data !== 'number') {
    console.warn('Could not count the shared places', error);
    byId('nearby-count').textContent = "The number of shared places couldn't load.";
    return;
  }
  const shared = Math.min(data, GOAL);
  byId('nearby-bar').hidden = false;
  byId('nearby-progress').style.width = `${(shared / GOAL) * 100}%`;
  byId('nearby-count').textContent = `${shared} of ${GOAL} places shared`;
}
