import { type Page } from '@playwright/test';

/** Picks a start time on the open Log walk screen, such as '7:15 AM'. Minutes go up in fives. */
export async function pickTime(page: Page, time: string) {
  const [, hour, minutes, half] = time.match(/^(\d+):(\d+) (AM|PM)$/)!;
  await page.getByRole('button', { name: /^Start time/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Start time' });
  await sheet.getByRole('group', { name: 'Choose the hour' }).getByRole('button', { name: hour, exact: true }).click();
  await sheet.getByRole('group', { name: 'Choose the minutes' }).getByRole('button', { name: minutes, exact: true }).click();
  await sheet.getByRole('button', { name: half, exact: true }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
}

/** Adds a dog, starting from the Walks or Dogs tab, and ends on the Dogs tab. */
export async function addDog(page: Page, name: string) {
  await page.getByRole('button', { name: 'Dogs', exact: true }).click();
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: `Edit ${name}` }).waitFor();
}
