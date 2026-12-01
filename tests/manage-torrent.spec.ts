import { expect, test } from '@playwright/test';
import { login, SAMPLE } from './helpers';

test('toggle automatic management and move a torrent', async ({ page }) => {
  await login(page, `/#/torrent/${SAMPLE}/general`);
  const original = await page.evaluate(async (h) => {
    const r = await fetch(`api/v2/torrents/info?hashes=${h}`);
    return (await r.json())[0].save_path as string;
  }, SAMPLE);

  await page.getByRole('button', { name: 'More actions' }).click();
  const more = page.getByRole('dialog').last();
  await more.getByLabel('Automatic management').check();
  await expect(page.getByText('Automatic management').first()).toBeVisible();
  await expect(page.locator('dl')).toContainText(/Automatic management\s*On/);

  // qBittorrent relocates the torrent to its category's folder
  const managed = await page.evaluate(async (h) => {
    const r = await fetch(`api/v2/torrents/info?hashes=${h}`);
    return (await r.json())[0].save_path as string;
  }, SAMPLE);

  // moving turns it off again
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Move…' }).click();
  const dlg = page.getByRole('dialog').last();
  await expect(dlg.getByLabel('New save path')).toHaveValue(managed);
  await dlg.getByLabel('New save path').fill(`${managed.replace(/\/$/, '')}/moved`);
  await dlg.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.locator('dl')).toContainText(/Automatic management\s*Off/);
  await expect(page.locator('dl')).toContainText('/moved');

  // put it back
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Move…' }).click();
  await page.getByRole('dialog').last().getByLabel('New save path').fill(original);
  await page.getByRole('dialog').last().getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.locator('dl')).not.toContainText('/moved');
});
