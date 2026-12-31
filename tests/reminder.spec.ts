import { test, expect, type Page } from '@playwright/test';
import { addDog } from './helpers';

const EVENING = new Date(2026, 5, 17, 18, 5); // Wednesday, June 17
const reminder = (page: Page) => page.getByRole('region', { name: 'Walk reminder' });
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const pick = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Which dogs came?' }).getByRole('button', { name });

/** Opens the app with these dogs and walks already on the device. */
async function openWith(page: Page, dogs: string[], walks: { date: string; dogs: string[] }[]) {
  await page.evaluate(
    ([dogs, walks]) => {
      localStorage.setItem('pawprint.dogs', JSON.stringify(dogs.map((name, i) => ({ id: name, name, breed: '', birthday: null, createdAt: i }))));
      localStorage.setItem('pawprint.walks', JSON.stringify(walks.map((walk, i) => ({ id: `w${i}`, createdAt: i, minutes: 20, note: '', time: '08:00', ...walk }))));
    },
    [dogs, walks] as const,
  );
  await page.reload();
}

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.clock.setFixedTime(EVENING);
  await page.goto('/');
});

test('says which dogs have not been out, and preselects them', async ({ page }) => {
  await openWith(page, ['Biscuit', 'Juno', 'Maple', 'Pip'], [
    { date: '2026-06-16', dogs: ['Biscuit', 'Juno', 'Maple'] },
    { date: '2026-06-17', dogs: ['Maple'] },
  ]);
  // Maple has been out, and Pip has never had a walk.
  await expect(reminder(page)).toContainText('Biscuit and Juno haven’t been out today');
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(pick(page, 'Biscuit')).toHaveAttribute('aria-pressed', 'true');
  await expect(pick(page, 'Juno')).toHaveAttribute('aria-pressed', 'true');
  await expect(pick(page, 'Maple')).toHaveAttribute('aria-pressed', 'false');

  await pick(page, 'Juno').click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(reminder(page)).toContainText('Juno hasn’t been out today');
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(reminder(page)).toBeHidden();
  // Nothing is chosen for them once it has gone.
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(pick(page, 'Juno')).toHaveAttribute('aria-pressed', 'false');
});

test('goes away until tomorrow with Not today', async ({ page }) => {
  await openWith(page, ['Biscuit'], [{ date: '2026-06-16', dogs: ['Biscuit'] }]);
  await reminder(page).getByRole('button', { name: 'Not today' }).click();
  await expect(reminder(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
  await expect(reminder(page)).toBeHidden();
  await page.clock.setFixedTime(new Date(2026, 5, 18, 18));
  await page.reload();
  await expect(reminder(page)).toBeVisible();
});

test('starts at 6 PM and ends at midnight, with the app left open', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 17, 17, 58) });
  await openWith(page, ['Biscuit'], [{ date: '2026-06-16', dogs: ['Biscuit'] }]);
  await expect(reminder(page)).toBeHidden();
  await page.clock.runFor('03:00');
  await expect(reminder(page)).toBeVisible();
  await page.clock.fastForward('06:00:00');
  await expect(reminder(page)).toBeHidden();
});

test('never mentions a dog that has not had a walk, or was deleted', async ({ page }) => {
  await addDog(page, 'Biscuit');
  await tab(page, 'Walks');
  await expect(reminder(page)).toBeHidden();
  await openWith(page, ['Biscuit'], [{ date: '2026-06-16', dogs: ['Biscuit'] }]);
  await expect(reminder(page)).toBeVisible();
  await tab(page, 'Dogs');
  await page.getByRole('button', { name: 'Edit Biscuit' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete dog' }).click();
  await tab(page, 'Walks');
  await expect(reminder(page)).toBeHidden();
});

test('dog cards show the last walk, and only what is known', async ({ page }) => {
  await openWith(page, ['Biscuit', 'Juno', 'Maple', 'Pip'], [
    { date: '2026-06-17', dogs: ['Biscuit'] },
    { date: '2026-06-16', dogs: ['Biscuit', 'Juno'] },
    { date: '2026-06-01', dogs: ['Maple'] },
  ]);
  await tab(page, 'Dogs');
  const card = (name: string) => page.getByRole('button', { name: `Edit ${name}` });
  await expect(card('Biscuit')).toHaveText(/^Biscuit\s*Last walk: today$/);
  await expect(card('Juno')).toHaveText(/^Juno\s*Last walk: yesterday$/);
  await expect(card('Maple')).toHaveText(/^Maple\s*Last walk: Jun 1$/);
  await expect(card('Pip')).toHaveText(/^Pip\s*No walks yet$/);
});

test('has the same banner height on every screen', async ({ page }) => {
  await openWith(page, ['Biscuit'], [{ date: '2026-06-16', dogs: ['Biscuit'] }]);
  const height = () => page.locator('header:visible').evaluate((header) => header.clientHeight);
  const heights = [await height()];
  await expect(page.getByRole('heading', { name: 'Pawprint' })).toBeVisible();
  await tab(page, 'Dogs');
  await expect(page.getByRole('heading', { name: 'Pawprint' })).toBeVisible();
  heights.push(await height());
  await page.getByRole('button', { name: 'Edit Biscuit' }).click();
  heights.push(await height());
  await page.getByRole('button', { name: 'Back' }).click();
  await tab(page, 'Places');
  heights.push(await height());
  await tab(page, 'Walks');
  await page.getByRole('button', { name: 'Log walk' }).click();
  heights.push(await height());
  expect(heights).toEqual([88, 88, 88, 88, 88]);
});
