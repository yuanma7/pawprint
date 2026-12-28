import { test, expect } from '@playwright/test';

test('shows the empty walk log', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Pawprint' })).toBeVisible();
  await expect(page.getByText('No walks logged yet')).toBeVisible();
});
