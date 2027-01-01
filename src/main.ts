import './style.css';
import { renderAccount, startAccount } from './account';
import { openSetUpDog, renderDogs, startDogScreens } from './dog-screens';
import { allDogs } from './dogs';
import { startLogScreen } from './log-screen';
import { askAbout, renderPlace, startPlaceScreens } from './place-screens';
import './profile-screen';
import { currentScreen } from './screens';
import { renderPlaces, resetPlaces } from './places-tab';
import { startReminder } from './reminder';
import { onFirstSync, onSync, sync } from './sync';
import { hideToast } from './toast';
import { loadWalks } from './walks';
import { renderWalks } from './walks-screen';

function render(): void {
  renderWalks();
  renderDogs();
  renderAccount();
  renderPlace();
  renderPlaces();
}

function save(): void {
  render();
  void sync();
}

startReminder(render);
startLogScreen(save, askAbout);
startPlaceScreens(save);
startDogScreens(save);
onSync(render);
onFirstSync(() => {
  const isNew = allDogs().length === 0 && loadWalks().length === 0;
  if (isNew && currentScreen() === 'walks') openSetUpDog();
});
startAccount(() => {
  hideToast();
  resetPlaces();
  render();
});
render();
void sync();

// The reminder starts on the hour, and a new day starts at midnight.
let hour = new Date().getHours();
setInterval(() => {
  const now = new Date().getHours();
  if (now === hour) return;
  hour = now;
  render();
}, 30_000);

// Keep the lists current when another tab changes them or the day rolls over.
window.addEventListener('storage', render);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    render();
    void sync();
  }
});
