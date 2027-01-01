import { test, expect, type Page } from '@playwright/test';
import { continueAsGuest, dogsIn, fakeSupabase, openLink, USER } from './fake-supabase';

/** A large photo, as a phone would take it: with its location hidden inside. */
async function photo(page: Page, name = 'walk.jpg', color = 'green') {
  const data = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 2000;
    const context = canvas.getContext('2d')!;
    context.fillStyle = fill;
    context.fillRect(0, 0, 3000, 2000);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }, color);
  const jpeg = Buffer.from(data, 'base64');
  const details = Buffer.from('Exif\0\0GPS 40.7812 -73.9665');
  const header = Buffer.from([0xff, 0xe1, 0, details.length + 2]);
  const buffer = Buffer.concat([jpeg.subarray(0, 2), header, details, jpeg.subarray(2)]);
  return { name, mimeType: 'image/jpeg', buffer };
}

const openLog = (page: Page) => page.getByRole('button', { name: 'Log walk' }).click();
const save = (page: Page) => page.getByRole('button', { name: 'Save' }).click();
const shots = (page: Page) => page.getByRole('button', { name: /^Open photo/ });

const cropSheet = (page: Page) => page.getByRole('dialog', { name: 'Adjust photo' });
const cropDone = (page: Page) => cropSheet(page).getByRole('button', { name: 'Done' }).click();

/** True once the picture is really drawn, not just present on the page. */
const isDrawn = (page: Page, selector: string) =>
  expect.poll(() => page.locator(selector).first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

test('a guest can keep photos of a walk on this device', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await continueAsGuest(page);
  await openLog(page);
  await page.getByLabel('Add photos').setInputFiles([await photo(page), await photo(page, 'b.jpg', 'red')]);
  await expect(shots(page)).toHaveCount(2);
  await save(page);
  await expect(page.getByText('Walk logged', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('img', { name: '2 photos' })).toBeVisible();
  await isDrawn(page, '.walk-shot img');
  await page.locator('#walks').getByRole('button').click();
  await shots(page).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Remove photo 1' }).click();
  await expect(shots(page)).toHaveCount(1);
  await save(page);
  await expect(page.getByRole('img', { name: '1 photo' })).toBeVisible();
  expect(server.photos.size).toBe(0);
});

test('makes photos smaller and removes their location before uploading', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await openLog(page);
  const original = await photo(page);
  expect(original.buffer.includes('GPS 40.7812')).toBe(true);
  await page.getByLabel('Add photos').setInputFiles(original);
  await expect(shots(page)).toHaveCount(1);
  await save(page);

  await expect.poll(() => server.photos.size).toBe(1);
  const [[path, uploaded]] = server.photos;
  const [walk] = server.rows.values();
  expect(path).toBe(`${USER.id}/${walk.photo_ids[0]}.jpg`);
  expect(uploaded.includes('GPS')).toBe(false);
  const size = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${data}`;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, uploaded.toString('base64'));
  expect(size).toEqual([1280, 853]);
});

test('shows photos on another device, and removes them everywhere', async ({ page, context, browser, baseURL }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await openLog(page);
  await page.getByLabel('Add photos').setInputFiles(await photo(page));
  await expect(shots(page)).toHaveCount(1);
  await save(page);
  await expect.poll(() => server.photos.size).toBe(1);

  const computer = await browser.newContext({ baseURL });
  const other = await fakeSupabase(computer);
  other.rows = server.rows;
  other.photos = server.photos;
  const computerPage = await computer.newPage();
  await openLink(computerPage);
  await isDrawn(computerPage, '.walk-shot img');

  await computerPage.locator('#walks').getByRole('button').click();
  await computerPage.getByRole('button', { name: 'Delete' }).click();
  await computerPage.getByRole('button', { name: 'Delete walk' }).click();
  await expect.poll(() => server.photos.size).toBe(0);
  await computer.close();
});

test('uploads the walk even when its photo has to wait', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  server.photosDown = true;
  await openLog(page);
  await page.getByLabel('Add photos').setInputFiles(await photo(page));
  await expect(shots(page)).toHaveCount(1);
  await save(page);
  await expect.poll(() => server.rows.size).toBe(1);
  await expect(page.getByText('Saved on this device.')).toBeVisible();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByText("1 photo hasn't uploaded yet")).toBeVisible();

  server.photosDown = false;
  await page.reload();
  await expect.poll(() => server.photos.size).toBe(1);
  await expect(page.getByText('Saved on this device.')).toBeHidden();
});

test("a guest's photos move into their account, and sign-out clears them", async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await continueAsGuest(page);
  await page.getByRole('button', { name: 'Dogs', exact: true }).click();
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Biscuit');
  await page.getByLabel('Add photo', { exact: true }).setInputFiles(await photo(page));
  await cropDone(page);
  await expect(page.getByText('Change photo')).toBeVisible();
  await save(page);
  await isDrawn(page, '#dogs .avatar img');

  await page.goto('about:blank');
  await openLink(page);
  await expect.poll(() => server.photos.size).toBe(1);
  expect(dogsIn(server).map((dog) => `${USER.id}/${dog.photo_id}.jpg`)).toEqual([...server.photos.keys()]);
  await expect(page.getByText('Saved on this device.')).toBeHidden();

  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const left = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const opening = indexedDB.open('pawprint');
          opening.onsuccess = () => {
            const count = opening.result.transaction('photos').objectStore('photos').count();
            count.onsuccess = () => {
              opening.result.close();
              resolve(count.result);
            };
          };
        }),
    );
  await expect.poll(left).toBe(0);
  expect(server.photos.size).toBe(1);
});

test('changing a dog photo removes the old one', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await page.getByRole('button', { name: 'Dogs', exact: true }).click();
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Biscuit');
  await page.getByLabel('Add photo', { exact: true }).setInputFiles(await photo(page));
  await cropDone(page);
  await expect(page.getByText('Change photo')).toBeVisible();
  await save(page);
  await expect.poll(() => server.photos.size).toBe(1);
  const [first] = server.photos.keys();

  await page.getByRole('button', { name: 'Edit Biscuit' }).click();
  await page.getByLabel('Change photo').setInputFiles(await photo(page, 'b.jpg', 'red'));
  await cropDone(page);
  await save(page);
  await expect.poll(() => server.photos.size === 1 && !server.photos.has(first)).toBe(true);
});

test('takes up to 4 photos, and explains a file it cannot open', async ({ page, context }) => {
  await fakeSupabase(context);
  await continueAsGuest(page);
  await openLog(page);
  const broken = { name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') };
  await page.getByLabel('Add photos').setInputFiles(broken);
  await expect(page.getByText("That photo couldn't be opened.")).toBeVisible();

  const one = await photo(page);
  await page.getByLabel('Add photos').setInputFiles([one, one, one, one, one]);
  await expect(shots(page)).toHaveCount(4);
  await expect(page.getByText('You can add up to 4 photos.')).toBeVisible();
  await expect(page.getByLabel('Add photos')).toBeHidden();
});

test('forgets photos of a walk that was not saved', async ({ page, context }) => {
  await fakeSupabase(context);
  await continueAsGuest(page);
  await openLog(page);
  await page.getByLabel('Add photos').setInputFiles(await photo(page));
  await expect(shots(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Back' }).click();
  await openLog(page);
  await expect(shots(page)).toHaveCount(0);
});

test('carries on when the answer to an upload got lost', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  server.loseNextPhotoAnswer = true;
  await openLog(page);
  await page.getByLabel('Add photos').setInputFiles(await photo(page));
  await save(page);
  await expect(page.getByText('Saved on this device.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('img', { name: '1 photo' })).toBeVisible();
  await expect(page.getByText('Saved on this device.')).toBeHidden();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.includes('photo-jobs')))).toBe(false);
  expect(server.photos.size).toBe(1);
});

/** A wide photo in three equal bands: red, green and blue. */
async function bands(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 1000;
    const context = canvas.getContext('2d')!;
    ['red', 'lime', 'blue'].forEach((color, i) => {
      context.fillStyle = color;
      context.fillRect(i * 1000, 0, 1000, 1000);
    });
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  return { name: 'bands.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') };
}

/** The size of a saved photo, and the main color near its left edge, middle and right edge. */
const look = (page: Page, jpeg: Buffer) =>
  page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const colors = [0.05, 0.5, 0.95].map((x) => {
      const [red, green, blue] = context.getImageData(canvas.width * x, canvas.height / 2, 1, 1).data;
      return red > 128 ? 'red' : green > 128 ? 'green' : blue > 128 ? 'blue' : 'other';
    });
    return { size: [canvas.width, canvas.height], colors };
  }, jpeg.toString('base64'));

async function openCrop(page: Page) {
  await page.getByRole('button', { name: 'Dogs', exact: true }).click();
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Biscuit');
  await page.getByLabel('Add photo', { exact: true }).setInputFiles(await bands(page));
  await expect(cropSheet(page)).toBeVisible();
}

async function drag(page: Page, byX: number) {
  const box = (await page.locator('#crop-stage').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + byX, y, { steps: 5 });
  await page.mouse.up();
}

test('a dog photo can be moved before it is saved, and again afterwards', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await openCrop(page);
  await drag(page, 2000); // further than the photo goes, so it stops at its left edge
  await cropDone(page);
  await page.getByRole('button', { name: 'Adjust photo' }).click();
  await cropDone(page); // still where it was left
  await save(page);
  await expect.poll(() => server.photos.size).toBe(1);
  expect(await look(page, [...server.photos.values()][0])).toEqual({ size: [512, 512], colors: ['red', 'red', 'red'] });
});

test('a dog photo can be zoomed, and moved with the keyboard', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await openCrop(page);
  await page.locator('#crop-stage').focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  await cropSheet(page).getByLabel('Zoom').fill('400');
  await cropDone(page);
  await save(page);
  await expect.poll(() => server.photos.size).toBe(1);
  // Ten steps move half the photo's width, to the edge between green and blue.
  expect(await look(page, [...server.photos.values()][0])).toMatchObject({ colors: ['green', expect.any(String), 'blue'] });
});

test('two fingers zoom a dog photo', async ({ page, context }) => {
  await fakeSupabase(context);
  await continueAsGuest(page);
  await openCrop(page);
  await page.locator('#crop-stage').evaluate((stage) => {
    const { left, top } = stage.getBoundingClientRect();
    const send = (type: string, pointerId: number, x: number) =>
      stage.dispatchEvent(
        new PointerEvent(type, { pointerId, pointerType: 'touch', clientX: left + x, clientY: top + 100, bubbles: true }),
      );
    send('pointerdown', 11, 80);
    send('pointerdown', 12, 120);
    send('pointermove', 12, 160);
    send('pointerup', 11, 80);
    send('pointerup', 12, 160);
  });
  await expect(cropSheet(page).getByLabel('Zoom')).toHaveValue('200');
});

test('cancelling leaves the dog photo as it was', async ({ page, context }) => {
  await fakeSupabase(context);
  await continueAsGuest(page);
  await openCrop(page);
  await cropSheet(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#dog-photo-text', { hasText: 'Add photo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adjust photo' })).toBeHidden();
  await save(page);
  await expect(page.getByRole('button', { name: 'Edit Biscuit' })).toBeVisible();
  await expect(page.locator('#dogs .avatar img')).toHaveCount(0);
});

test('a dog photo can be removed, but only once it is saved', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await openCrop(page);
  await cropDone(page);
  await save(page);
  await expect.poll(() => server.photos.size).toBe(1);

  // Going back without saving keeps it.
  const remove = page.getByRole('button', { name: 'Remove photo' });
  await page.getByRole('button', { name: 'Edit Biscuit' }).click();
  await remove.click();
  await expect(page.locator('#dog-photo-text', { hasText: 'Add photo' })).toBeVisible();
  await expect(remove).toBeHidden();
  await page.getByRole('button', { name: 'Back' }).click();
  await isDrawn(page, '#dogs .avatar img');
  expect(server.photos.size).toBe(1);

  await page.getByRole('button', { name: 'Edit Biscuit' }).click();
  await remove.click();
  await save(page);
  await expect(page.locator('#dogs .avatar img')).toHaveCount(0);
  await expect.poll(() => server.photos.size).toBe(0);
  await expect.poll(() => dogsIn(server)[0].photo_id).toBeNull();
});

test('a profile photo can be added, changed and removed', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const face = page.locator('#account-face');
  const edit = page.getByRole('button', { name: 'Edit your profile' });
  await expect(face).toHaveText('S');

  // Going back keeps things as they were.
  await edit.click();
  await page.getByLabel('Add photo of you').setInputFiles(await bands(page));
  await cropDone(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(face.locator('img')).toHaveCount(0);

  await edit.click();
  await page.getByLabel('Add photo of you').setInputFiles(await bands(page));
  await cropDone(page);
  await page.getByRole('button', { name: 'Adjust photo' }).click();
  await drag(page, 2000); // to its left edge
  await cropDone(page);
  await save(page);
  await isDrawn(page, '#account-face img');
  await expect.poll(() => server.photos.size).toBe(1);
  const [[path, jpeg]] = server.photos;
  expect(path).toBe(`${USER.id}/${server.settings.photo}.jpg`); // in their own, private folder
  expect(await look(page, jpeg)).toEqual({ size: [512, 512], colors: ['red', 'red', 'red'] });

  // It comes back from the account on a device that doesn't have it.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.goto('about:blank'); // so that the link loads the app again
  await openLink(page);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await isDrawn(page, '#account-face img');

  await edit.click();
  await page.getByLabel('Change photo of you').setInputFiles(await photo(page));
  await cropDone(page);
  server.down = true;
  await save(page);
  await expect(page.getByText("Couldn't connect.")).toBeVisible();
  server.down = false;
  await save(page);
  await expect.poll(() => server.photos.size === 1 && !server.photos.has(path)).toBe(true);

  await edit.click();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await save(page);
  await expect(face).toHaveText('S');
  await expect(face.locator('img')).toHaveCount(0);
  await expect.poll(() => server.photos.size).toBe(0);
});
