import {expect} from '@playwright/test';

export async function confirmWorkspace(page,selector) {
  let message;
  page.once('dialog', async dialog => {
    message = dialog.message();
    await dialog.accept();
  });
  if (selector === '#autosave-enabled') await page.locator(selector).uncheck();
  else await page.locator(selector).click();
  expect(message).toContain('工作區');
}
