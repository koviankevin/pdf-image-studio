import {test,expect,expectControlEnabled} from './fixtures.mjs';
import {createFixtures,pageById} from '../support/pdfs.mjs';
import {downloadBytes,inspectPdf} from '../support/ocr-pdf.mjs';

async function inputs(page) {
  const {sources} = await createFixtures();
  const file = id => {
    const source = sources.get(id);
    return {name:source.name,mimeType:'application/pdf',buffer:Buffer.from(source.bytes)};
  };
  await page.goto('/');
  await expect(page.locator('#file-input')).toBeEnabled();
  await page.locator('#file-input').setInputFiles(file('A'));
  await expect(page.locator('#page-count')).toHaveText('2');
  await page.locator('#document-files').setInputFiles(file('B'));
  const frame = page.frameLocator('.document-frame');
  await expect(frame.locator('#page-count')).toHaveText('3');
  await expect(frame.locator('#file-input')).toBeEnabled();
  return {frame,a:file('A').name,b:file('B').name};
}

test('independent PDF tabs copy editable pages, undo paste and reopen the saved result',{tag:'@compatibility'},async({page},testInfo)=>{
  const {frame,a,b} = await inputs(page);
  const tab = name => page.getByRole('button',{name,exact:true});
  await frame.locator('#select-none').click();
  await frame.getByRole('checkbox',{name:'選取第 3 頁'}).check();
  await frame.getByRole('button',{name:'旋轉第 3 頁',exact:true}).click();
  await frame.getByRole('button',{name:'標記第 3 頁',exact:true}).click();
  await expectControlEnabled(frame.locator('#mark-fields'));
  await frame.locator('[data-tool="text"]').click();
  await frame.locator('#mark-text').fill('COPY MARK');
  await frame.locator('#mark-center').click();
  await frame.locator('#mark-save').click();
  const source = await inspectPdf(page,await downloadBytes(page,frame.locator('#export-pdf')));
  expect(source[0].text).toContain('COPY MARK');
  await frame.locator('#copy-document-pages').click();
  await expect(frame.locator('#page-clipboard-status')).toContainText('剪貼簿有 1 頁');

  await tab(a).click();
  await expect(page.locator('#page-count')).toHaveText('2');
  await tab(b).click();
  await expect(frame.locator('#undo')).toBeEnabled();
  await expect(frame.getByRole('checkbox',{name:'選取第 3 頁'})).toBeChecked();
  await page.screenshot({path:testInfo.outputPath('document-tabs-desktop.png')});
  await page.getByRole('button',{name:`關閉 ${b} 分頁`}).click();
  await expect(page.locator('.document-frame')).toHaveCount(0);

  await page.getByRole('checkbox',{name:'選取第 2 頁'}).uncheck();
  await tab(a).press('Control+v');
  await expect(page.locator('#page-count')).toHaveText('2');
  await page.getByRole('checkbox',{name:'選取第 2 頁'}).press('Control+v');
  await expect(page.locator('#page-count')).toHaveText('3');
  await page.locator('#undo').click();
  await expect(page.locator('#page-count')).toHaveText('2');
  await page.locator('#redo').click();
  await expect(page.locator('#page-count')).toHaveText('3');
  await page.locator('#select-all').click();
  const result = await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf')));
  expect(result.map(entry=>entry.text.split('\n')[0])).toEqual(['A1','B3','A2'].map(id=>pageById(id).text));
  expect(result[1]).toEqual(source[0]);

  await page.locator('#project-panel summary').click();
  const saved = page.locator('#project-list option').filter({hasText:b});
  await page.locator('#project-list').selectOption(await saved.getAttribute('value'));
  await page.locator('#project-open-tab').click();
  await expect(frame.locator('#page-count')).toHaveText('3');
  const reopened = await inspectPdf(page,await downloadBytes(page,frame.locator('#export-pdf')));
  expect(reopened).toEqual(source);
  await tab(a).click();
  await page.locator('#autosave-now').click();
  await expect(page.locator('#autosave-status')).toContainText('已儲存');
  await page.reload();
  await expect(page.locator('#page-count')).toHaveText('3');
  expect(await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf')))).toEqual(result);
});

test('document switches and page paste remain reachable at 320px',async({page},testInfo)=>{
  await page.setViewportSize({width:320,height:720});
  const {frame,a,b} = await inputs(page);
  await frame.locator('#copy-document-pages').click();
  await expect(frame.locator('#page-clipboard-status')).toContainText('剪貼簿有 3 頁');
  await page.getByRole('button',{name:a,exact:true}).click();
  await page.locator('#select-none').click();
  await page.locator('#paste-document-pages').click();
  await expect(page.locator('#page-count')).toHaveText('5');
  await expect(page.locator('#page-grid .page-card').last()).toContainText('原第 3 頁');
  await page.getByRole('button',{name:b,exact:true}).click();
  await expect(frame.locator('#page-count')).toHaveText('3');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await page.screenshot({path:testInfo.outputPath('document-tabs-mobile.png')});
});
