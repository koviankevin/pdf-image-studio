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

// The page numbers confirmed by an edit or download must survive a redraw and reload.
async function checked(page, numbers) {
  await expect(page.locator('#page-grid input:checked')).toHaveCount(numbers.length);
  for (const n of numbers) await expect(page.locator('#page-grid input').nth(n-1)).toBeChecked();
}
async function crop(page, batch=false) {
  await page.locator('#task-start').click();
  await expectControlEnabled(page.locator('#crop-controls'));
  await expect(page.locator('#crop-title')).toContainText('第 2 頁');
  await page.locator('#crop-width').fill('60');
  await page.locator('#crop-more > summary').click();
  if (batch) await page.locator('.batch-crop-settings > summary').click();
  await page.locator(batch?'#crop-batch-apply':'#crop-apply').click();
  await expect(page.locator('#crop-dialog')).toBeHidden();
  await expect(page.locator('#file-input')).toBeEnabled();
}
test('mobile crop keeps only the previewed page through undo, redo and PNG ZIP',async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await load(page);
  await page.locator('#dpi').selectOption('150');
  await page.locator('#pages').fill('2');
  await crop(page);
  await checked(page,[2]);
  await expect(page.locator('#cancel-range')).toBeHidden();
  await expect(page.locator('#convert-selected')).toContainText('1 張');
  await page.locator('#undo').click();
  await checked(page,[2]);
  await expect(page.locator('.page-card').nth(1)).not.toContainText('已裁切');
  await page.locator('#redo').click();
  await checked(page,[2]);
  await expect(page.locator('.page-card').nth(1)).toContainText('已裁切');
  await page.locator('#pages').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await page.screenshot({path:info.outputPath('applied-crop.png')});
  await page.locator('#convert').click();
  await expect(page.locator('#download-all')).toBeEnabled();
  const files=unzipSync(await output(page,'#download-all'));
  expect(Object.keys(files)).toEqual([expect.stringMatching(/_p002_150dpi\.png$/)]);
  const image=Buffer.from(Object.values(files)[0]);
  expect([400,401]).toContain(image.readUInt32BE(16));
  expect(image.readUInt32BE(20)).toBe(Math.ceil(420*(150/72)));
});

test('batch crop commits the checked pages only on success and saves the actual output',async({page})=>{
  await load(page);
  await preview(page);
  await expect(page.locator('#status')).not.toHaveText('已選取 2 頁。');
  await page.locator('#task-start').click();
  await expectControlEnabled(page.locator('#crop-controls'));
  await page.locator('#crop-close').click();
  await page.locator('#cancel-range').click();
  await checked(page,[1,3]);
  await page.locator('#pages').fill('2,4');
  await crop(page,true);
  await checked(page,[2,4]);
  await expect(page.locator('#autosave-status')).toContainText('已儲存');
  await page.reload();
  await expect(page.locator('#file-input')).toBeEnabled();
  await checked(page,[2,4]);
  await page.locator('[data-task="organize"]').click();
  const doc=await inspectPdf(page,await output(page,'#export-pdf'));
  expect(doc.map(p=>[Math.round(p.width),Math.round(p.height)])).toEqual([[192,420],[216,460]]);
});

for (const via of ['direct','preview','split','imposed']) {
  test('successful '+via+' download resumes the downloaded selection after reload',async({page})=>{
    await load(page);
    await page.locator('[data-task="all"]').click();
    await preview(page);
    if (via==='preview') await page.locator('#preview-pdf').click();
    if (via==='split') await page.locator('.split-settings summary').click();
    if (via==='imposed') await page.locator('#impose-pdf').click();
    const download={direct:'#export-pdf',preview:'#proof-download',split:'#split-pdf',imposed:'#nup-download'}[via];
    const bytes=await output(page,download);
    if (via==='imposed') await page.locator('#nup-close').click();
    if (via==='preview') await page.locator('#proof-close').click();
    const first=await inspectPdf(page,via==='split'?Object.values(unzipSync(bytes))[0]:bytes);
    expect(first).toHaveLength(1);
    expect(first[0].text).toContain('SOURCE_A_PAGE_2');
    await expect(page.locator('#autosave-status')).toContainText('已儲存');
    await page.reload();
    await expect(page.locator('#file-input')).toBeEnabled();
    await checked(page,[2]);
    if (via==='imposed') await page.locator('#impose-pdf').click();
    expect(await inspectPdf(page,await output(page,via==='imposed'?download:'#export-pdf'))).toEqual(first);
  });
}

test('closing a preview or downloading a custom split leaves the pending range cancellable',async({page})=>{
  await load(page);
  await page.locator('[data-task="all"]').click();
  await preview(page);
  await page.locator('#preview-pdf').click();
  await expect(page.locator('#proof-download')).toBeEnabled();
  await page.locator('#proof-close').click();
  await page.locator('.split-settings summary').click();
  await page.locator('#split-mode').selectOption('ranges');
  await page.locator('#split-ranges').fill('4');
  const zip=unzipSync(await output(page,'#split-pdf'));
  expect((await inspectPdf(page,Object.values(zip)[0]))[0].text).toContain('SOURCE_B_PAGE_2');
  await page.locator('#cancel-range').click();
  await checked(page,[1,3]);
});

test('browser tabs independently remember a primary document and an explicitly closed host',async({page,context})=>{
  const {sources}=await createFixtures();
  const file=id=>({name:id+'.pdf',mimeType:'application/pdf',buffer:Buffer.from(sources.get(id).bytes)});
  await page.goto('/');
  await expect(page.locator('#file-input')).toBeEnabled();
  await page.locator('#file-input').setInputFiles(file('A'));
  await expect(page.locator('#autosave-status')).toContainText('已儲存');
  const other=await context.newPage(),closed=await context.newPage();
  for (const tab of [other,closed]) {
    await tab.goto(page.url());
    await expect(tab.locator('#page-count')).toHaveText('2');
    await expect(tab.locator('#file-input')).toBeEnabled();
  }
  await closed.locator('.document-tab button').last().click();
  await expect(closed.locator('#document-empty')).toBeVisible();
  await page.locator('#document-files').setInputFiles(file('B'));
  await expect(page.frameLocator('.document-frame').locator('#autosave-status')).toContainText('已儲存');
  await page.reload();
  await expect(page.locator('#page-count')).toHaveText('3');
  await other.reload();
  await expect(other.locator('#file-input')).toBeEnabled();
  await expect(other.locator('.document-tab-name')).toHaveText('A.pdf');
  await expect(other.locator('#page-count')).toHaveText('2');
  await page.reload();
  await expect(page.locator('.document-tab-name')).toHaveText('B.pdf');
  await closed.reload();
  await expect(closed.locator('#document-empty')).toBeVisible();
  await expect(closed.locator('.document-tab')).toHaveCount(0);
  await closed.locator('#return-document-workspace').click();
  await expect(closed.locator('.document-tab-name')).toHaveText('A.pdf');
  await other.close();
  await closed.close();
});

test('a failed or cancelled import preserves all PNG bytes until a file is added',async({page})=>{
  const file=await load(page);
  await page.locator('#dpi').selectOption('150');
  await page.locator('#convert').click();
  await expect(page.locator('#download-all')).toBeEnabled();
  const images=async()=>unzipSync(await output(page,'#download-all'));
  const before=await images();
  expect(Object.keys(before)).toHaveLength(5);
  const bad={name:'bad.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\ninvalid')};
  await page.locator('#file-input').setInputFiles(bad);
  await expect(page.locator('#status')).toContainText('已加入 0 份');
  await expect(page.locator('#result-count')).toHaveText('5');
  const {sources}=await createFixtures(),doc=sources.get('A').doc;
  doc.encrypt({userPassword:'test',ownerPassword:'fixture-owner'});
  await page.locator('#file-input').setInputFiles({...file('A'),buffer:Buffer.from(await doc.save())});
  await page.locator('#password-cancel').click();
  await expect(page.locator('#status')).toContainText('已取消加入');
  const after=await images();
  expect(Object.keys(after)).toEqual(Object.keys(before));
  for(const name in before) expect(Buffer.from(before[name]).equals(Buffer.from(after[name]))).toBe(true);
  await page.locator('#file-input').setInputFiles([bad,file('A')]);
  await expect(page.locator('#page-count')).toHaveText('7');
  await expect(page.locator('#result-count')).toHaveText('0');
  await expect(page.locator('#image-results')).toBeHidden();
});
