import {test,expect,expectControlEnabled} from './fixtures.mjs';
import {createFixtures} from '../support/pdfs.mjs';
import {downloadBytes,inspectPdf} from '../support/ocr-pdf.mjs';
import {unzipSync} from '../../dist/vendor/fflate/fflate.mjs';

test.use({allTools:false});
async function load(page, separate=false) {
  const {sources}=await createFixtures();
  const file=id=>({name:id+'.pdf',mimeType:'application/pdf',buffer:Buffer.from(sources.get(id).bytes)});
  await page.goto('/');
  await expect(page.locator('#file-input')).toBeEnabled();
  await page.locator('#file-input').setInputFiles(separate ? file('A') : [file('A'),file('B')]);
  await expect(page.locator('#page-count')).toHaveText(separate?'2':'5');
  await expect(page.locator('#autosave-status')).toContainText('已儲存');
  if (separate) {
    await page.locator('#document-files').setInputFiles(file('B'));
    await expect(page.frameLocator('.document-frame').locator('#autosave-status')).toContainText('已儲存');
    await expect(page.locator('#open-document-files')).toBeEnabled();
  }
  return file;
}
async function preview(page) {
  await page.locator('#pages').fill('1,3');
  await page.locator('#apply-range').click();
  await page.locator('#pages').fill('2');
}
const output=async(page,selector)=>downloadBytes(page,page.locator(selector));

test('pending range drives split ZIP, PDF, checks and both crop entries',async({page})=>{
  await load(page);
  await page.locator('[data-task="all"]').click();
  await page.locator('.split-settings summary').click();
  await preview(page);
  await expect(page.locator('#page-grid input:checked')).toHaveCount(1);
  await expect(page.locator('#split-summary')).toContainText('1 份 PDF');
  const zip=Object.values(unzipSync(await output(page,'#split-pdf')));
  expect(zip).toHaveLength(1);
  const pdf=await inspectPdf(page,await output(page,'#export-pdf'));
  expect(pdf).toHaveLength(1);
  expect(pdf[0].text).toContain('SOURCE_A_PAGE_2');
  expect(await inspectPdf(page,zip[0])).toEqual(pdf);
  await page.locator('[data-task="capture"]').click();
  await page.locator('#tool-catalog summary').click();
  await page.locator('#tool-query').fill('框選複製');
  for (const selector of ['[data-feature="capture"] button','#task-start']) {
    await preview(page);
    await page.locator(selector).click();
    await expectControlEnabled(page.locator('#crop-controls'));
    await expect(page.locator('#crop-title')).toContainText('第 2 頁');
    await page.locator('#crop-close').click();
  }
});

test('preview protects bulk edits, escape restores checks and Enter permits undoable removal',async({page})=>{
  await load(page);
  await page.locator('[data-task="organize"]').click();
  await preview(page);
  for (const id of ['delete-selected','move-selected','rotate-selected','duplicate-pages','replace-page','copy-document-pages']) {
    await expect(page.locator('#'+id)).toBeDisabled();
  }
  await expect(page.locator('#range-notice')).toContainText('套用');
  await page.locator('#page-grid input').nth(1).press('Delete');
  await expect(page.locator('#page-count')).toHaveText('5');
  await expect(page.locator('#cancel-range')).toBeVisible();
  await page.locator('#pages').press('Escape');
  await expect(page.locator('#page-grid input:checked')).toHaveCount(2);
  await page.locator('#pages').fill('2');
  await page.locator('#pages').press('Enter');
  await page.locator('#delete-selected').click();
  await expect(page.locator('#page-count')).toHaveText('4');
  await expect(page.locator('.page-card').nth(1)).toContainText('B.pdf');
  await page.locator('#undo').click();
  await expect(page.locator('#page-count')).toHaveText('5');
  await expect(page.locator('#page-grid input').nth(1)).toBeChecked();
  await page.locator('#redo').click();
  await expect(page.locator('#page-count')).toHaveText('4');
});

test('mobile estimate, downloaded PNG and controls agree even when starting from none',async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await load(page);
  await page.locator('#dpi').selectOption('150');
  await page.locator('#select-none').click();
  await expect(page.locator('#size-hint')).toContainText('勾選');
  await page.locator('#pages').fill('2');
  // Canvas dimensions round up after applying the DPI scale (420 * scale exceeds 875 by a fraction).
  const pixels=[320,420].map(pt=>Math.ceil(pt*(150/72)));
  await expect(page.locator('#size-hint')).toContainText(pixels.join(' × '));
  for (const id of ['task-start','quick-images','convert','export-pdf','preview-pdf','estimate-size']) await expect(page.locator('#'+id)).toBeEnabled();
  await page.locator('#image-output .image-advanced summary').click();
  await page.locator('#estimate-size').click();
  await expect(page.locator('#estimate-result')).toContainText('共 1 張');
  await page.locator('#convert').scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath('estimate.png')});
  await page.locator('#convert').click();
  await expect(page.locator('#download-all')).toBeEnabled();
  const png=Buffer.from(await output(page,'#gallery .card-actions button:last-child'));
  expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual(pixels);
  await page.locator('#pages').fill('9');
  await expect(page.locator('#previous-images')).toBeVisible();
  await page.locator('#pages').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await page.screenshot({path:info.outputPath('invalid.png')});
  await page.locator('#cancel-range').click();
  await expect(page.locator('#page-grid input').nth(1)).toBeChecked();
  await page.locator('#select-none').click();
  await page.locator('#pages').fill('3');
  await page.locator('[data-task="organize"]').click();
  await expect(page.locator('#task-start')).toContainText('1 頁');
  await expect(page.locator('#quick-count')).toContainText('1 / 5');
  await expect(page.locator('#quick-pdf')).toBeEnabled();
});

test('both A4 entries require valid pages for initialization and reopen the existing sheet independently',async({page})=>{
  await load(page);
  await page.locator('[data-task="layout"]').click();
  await page.locator('#pages').fill('9');
  await expect(page.locator('#range-notice')).toContainText('頁碼須');
  for (const id of ['task-start','free-layout']) await expect(page.locator('#'+id)).toBeDisabled();
  await page.locator('#pages').fill('2');
  await expect(page.locator('#free-layout')).toBeEnabled();
  await page.locator('#task-start').click();
  await expectControlEnabled(page.locator('#free-controls'));
  await expect(page.locator('#free-sheet [data-item]')).toHaveCount(1);
  await page.locator('#free-close').click();
  await page.locator('#pages').fill('9');
  for (const id of ['task-start','free-layout']) {
    await page.locator('#'+id).click();
    await expectControlEnabled(page.locator('#free-controls'));
    await expect(page.locator('#free-sheet [data-item]')).toHaveCount(1);
    await page.locator('#free-close').click();
  }
});

test('a failed separate import restores the preceding document, including in a batch',async({page})=>{
  const file=await load(page,true);
  const bad={name:'損毀.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\ninvalid')};
  const current=page.locator('.document-tab-name[aria-pressed=true]');
  await expect(current).toHaveText('B.pdf');
  await page.locator('#document-files').setInputFiles(bad);
  await expect(page.locator('#document-tab-status')).toContainText('未加入');
  await expect(current).toHaveText('B.pdf');
  await page.locator('#document-files').setInputFiles([{...file('A'),name:'C.pdf'},bad]);
  await expect(page.locator('.document-tab-name').nth(2)).toHaveText('C.pdf');
  await expect(page.locator('#open-document-files')).toBeEnabled();
  await expect(page.locator('.document-tab')).toHaveCount(3);
  await expect(current).toHaveText('C.pdf');
});

test('new saved workspace resumes after refresh with other tabs open, original remains available',async({page})=>{
  const file=await load(page,true);
  await page.locator('.document-tab-name').first().click();
  await page.locator('#project-panel summary').click();
  await page.locator('#project-new').click();
  await expect(page.locator('.document-tab')).toHaveCount(3);
  const third=page.frameLocator('.document-frame').last();
  await expect(third.locator('#file-input')).toBeEnabled();
  await third.locator('#file-input').setInputFiles({...file('B'),name:'C.pdf'});
  await expect(third.locator('#page-count')).toHaveText('3');
  await expect(third.locator('#autosave-status')).toContainText('已儲存');
  await page.reload();
  await expect(page.locator('#page-count')).toHaveText('3');
  await expect(page.locator('.page-origin').first()).toContainText('C.pdf');
  await page.locator('#project-panel summary').click();
  await expect(page.locator('#project-list option')).toHaveCount(3);
  await page.locator('#project-list').selectOption('legacy');
  await page.locator('#project-open-tab').click();
  await expect(page.frameLocator('.document-frame').locator('#page-count')).toHaveText('2');
});
