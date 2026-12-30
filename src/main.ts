import './style.css';
import { renderAccount, startAccount } from './account';
import { renderDogs, startDogScreens } from './dog-screens';
import { startLogScreen } from './log-screen';
import { onSync, sync } from './sync';
import { hideToast } from './toast';
import { renderWalks } from './walks-screen';

function render(): void {
  renderWalks();
  renderDogs();
  renderAccount();
}

function save(): void {
  render();
  void sync();
}

startLogScreen(save);
startDogScreens(save);
onSync(render);
startAccount(() => {
  hideToast();
  render();
});
render();
void sync();

// Keep the lists current when another tab changes them or the day rolls over.
window.addEventListener('storage', render);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    render();
    void sync();
  }
});
