import { test, expect, type Page } from '@playwright/test';
import { addDog } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12)); // Wednesday, June 17
  await page.goto('/');
});

const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const pick = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Which dogs came?' }).getByRole('button', { name });

test('adds a dog with a birthday, and changes it', async ({ page }) => {
  await tab(page, 'Dogs');
  await expect(page.getByText('No dogs yet')).toBeVisible();
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Enter your dog’s name.')).toBeVisible();

  await page.getByLabel('Name', { exact: true }).fill('Biscuit');
  await page.getByLabel('Breed').fill('Beagle');
  await page.getByRole('button', { name: 'Choose a birthday' }).click();
  await page.getByRole('button', { name: '2022', exact: true }).click();
  await page.getByRole('button', { name: 'Apr', exact: true }).click();
  await page.getByRole('button', { name: 'Tuesday, April 12, 2022' }).click();
  await expect(page.getByRole('button', { name: 'Birthday April 12, 2022, change' })).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Biscuit added')).toBeVisible();

  await page.reload();
  await tab(page, 'Dogs');
  const card = page.getByRole('button', { name: 'Edit Biscuit' });
  await expect(card).toContainText('Beagle, 4 years old');

  await card.click();
  await page.getByLabel('Name', { exact: true }).fill('Biscuit Bear');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Edit Biscuit Bear' })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(1);
});

test('records which dogs came on a walk', async ({ page }) => {
  await addDog(page, 'Biscuit');
  await addDog(page, 'Juno');
  await tab(page, 'Walks');
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Choose at least one dog.')).toBeVisible();

  await pick(page, 'Biscuit').click();
  await pick(page, 'Juno').click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#walks')).toContainText('Biscuit and Juno');

  // Taking a dog off the walk also takes its minutes off this week.
  await page.locator('#walks').getByRole('button').click();
  await expect(pick(page, 'Juno')).toHaveAttribute('aria-pressed', 'true');
  await pick(page, 'Juno').click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#walks')).not.toContainText('Juno');
  const week = page.getByRole('region', { name: 'Last 7 days' });
  await expect(week.getByRole('listitem')).toHaveText([/Biscuit\s*30 min/, /Juno\s*0 min/]);
});

test('chooses the dog for you when there is only one', async ({ page }) => {
  await addDog(page, 'Biscuit');
  await tab(page, 'Walks');
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(pick(page, 'Biscuit')).toHaveAttribute('aria-pressed', 'true');
});

test('adds a first dog from the walk, without losing what was typed', async ({ page }) => {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByLabel('Note (optional)').fill('River path');
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Log walk' })).toBeVisible();

  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Biscuit');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(pick(page, 'Biscuit')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Note (optional)')).toHaveValue('River path');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#walks')).toContainText(/Biscuit.*River path/);
});

test('keeps a deleted dog on past walks', async ({ page }) => {
  await addDog(page, 'Biscuit');
  await tab(page, 'Walks');
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#walks')).toContainText('Biscuit');

  await tab(page, 'Dogs');
  await page.getByRole('button', { name: 'Edit Biscuit' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog')).toContainText('Past walks stay in your list');
  await page.getByRole('button', { name: 'Delete dog' }).click();
  await expect(page.getByText('No dogs yet')).toBeVisible();

  await tab(page, 'Walks');
  await expect(page.locator('#walks')).toContainText('Biscuit');
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(pick(page, 'Biscuit')).toHaveCount(0);
});

test('the browser forward button does not open an empty form', async ({ page }) => {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
  await page.evaluate(() => history.forward());
  await page.waitForTimeout(300);
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
});

test('asks for the details a dog is missing', async ({ page }) => {
  await addDog(page, 'Biscuit');
  await expect(page.getByRole('button', { name: 'Edit Biscuit' })).toContainText('Add breed and birthday');
});
