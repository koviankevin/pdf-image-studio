import {test,expect,expectControlEnabled} from './fixtures.mjs';
import {confirmWorkspace} from '../support/workspace-confirm.mjs';
import {createFixtures} from '../support/pdfs.mjs';
import {downloadBytes} from '../support/ocr-pdf.mjs';
import {unzipSync} from '../../dist/vendor/fflate/fflate.mjs';

test.use({allTools:false});
async function load(page, second=false) {
  const {sources}=await createFixtures();
  const file=key=>({name:sources.get(key).name,mimeType:'application/pdf',buffer:Buffer.from(sources.get(key).bytes)});
  await page.goto('/');
  await expect(page.locator('#file-input')).toBeEnabled();
  await page.locator('#file-input').setInputFiles(file('A'));
  await expect(page.locator('#page-count')).toHaveText('2');
  await expect(page.locator('#autosave-status')).toContainText('已儲存');
  if (!second) return file;
  await page.locator('#document-files').setInputFiles({...file('B'),name:'部門內部簽呈_下學期會議議程_第二份文件.pdf'});
  const b=page.frameLocator('.document-frame');
  await expect(b.locator('#page-count')).toHaveText('3');
  await expect(b.locator('#autosave-status')).toContainText('已儲存');
  return b;
}

test('only page focus can delete and the last pages require confirmation',async({page})=>{
  await load(page);
  await page.locator('[data-task="capture"]').click();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await expect(page.locator('#page-count')).toHaveText('2');
  await page.locator('[data-task="organize"]').click();
  await page.keyboard.press('Delete');
  const check=page.locator('#page-grid input').first();
  await check.press('Backspace');
  await expect(page.locator('#page-count')).toHaveText('2');
  let message;
  page.once('dialog',async d=>{message=d.message();await d.dismiss();});
  await check.press('Delete');
  expect(message).toContain('全部 2 頁');
  await expect(page.locator('#page-count')).toHaveText('2');
  await confirmWorkspace(page,'#delete-selected');
  await expect(page.locator('#page-count')).toHaveText('0');
  await page.locator('#undo').click();
  await expect(page.locator('#page-count')).toHaveText('2');
});

test('deleted drafts stay deleted across a read-only crop preview and a tab close',async({page})=>{
  await load(page);
  await confirmWorkspace(page,'#autosave-delete');
  await expect(page.locator('#autosave-status')).toContainText('已刪除');
  await page.locator('#task-start').click();
  await expectControlEnabled(page.locator('#crop-controls'));
  await expect(page.locator('#autosave-status')).toContainText('再編輯或按');
  await page.locator('#crop-close').click();
  await page.locator('.document-tab button').last().click();
  await expect(page.locator('#recent-documents')).toContainText('沒有已儲存');
  await page.locator('#return-document-workspace').click();
  await expect(page.locator('#file-input')).toBeEnabled();
  await expect(page.locator('#page-count')).toHaveText('0');
});

test('cancel workspace change keeps both documents usable, accepting opens a third tab',async({page})=>{
  const b=await load(page,true);
  page.once('dialog',d=>d.accept());
  await b.locator('#autosave-enabled').uncheck();
  await expect(b.locator('#autosave-status')).toContainText('已移除');
  await page.locator('.document-tab-name').first().click();
  await page.locator('#project-panel summary').click();
  let message;
  page.once('dialog',async d=>{message=d.message();await d.dismiss();});
  await page.locator('#project-new').click();
  await expect(page.locator('#project-status')).toContainText('已取消');
  expect(message).toContain('保留所有分頁');
  await expect(page.locator('#file-input')).toBeEnabled();
  await expect(page.locator('#project-list option')).toHaveCount(2);
  await page.locator('#output-name').fill('原稿仍可編輯');
  await expect(page.locator('#autosave-status')).toContainText('已儲存');
  page.once('dialog',d=>d.accept());
  await page.locator('#project-new').click();
  await expect(page.locator('.document-tab')).toHaveCount(3);
  await page.locator('.document-tab-name').nth(1).click();
  const other=page.frameLocator('.document-frame').first();
  await expect(other.locator('#page-count')).toHaveText('3');
  await expect(other.locator('#autosave-enabled')).not.toBeChecked();
  await page.locator('.document-tab-name').first().click();
  await expect(page.locator('#output-name')).toHaveValue('原稿仍可編輯');
});

test('a failed separate import releases only its empty workspace',async({page})=>{
  await load(page);
  await page.locator('#document-files').setInputFiles({name:'損毀文件.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\ninvalid')});
  await expect(page.locator('#document-tab-status')).toContainText('未加入');
  await expect(page.locator('.document-tab')).toHaveCount(1);
  await page.locator('#project-panel summary').click();
  await expect(page.locator('#project-list option')).toHaveCount(1);
  await expect(page.locator('#page-count')).toHaveText('2');
  await page.reload();
  await expect(page.locator('#page-count')).toHaveText('2');
  await expect(page.locator('#project-list option')).toHaveCount(1);
});

test('active tab close stays attached and capture cannot paste pages from another tab',async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  const b=await load(page,true);
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});
    await expect(page.locator('.document-tab:last-child button').last()).toBeInViewport({ratio:1});
    await expect(page.locator('.document-tab-name').first()).toBeInViewport({ratio:1});
    await page.screenshot({path:info.outputPath('tabs-'+width+'.png')});
  }
  await page.locator('.document-tab-name').first().click();
  await page.locator('[data-task="capture"]').press('Control+c');
  await expect(page.locator('#page-clipboard-status')).not.toContainText('剪貼簿有');
  await page.locator('[data-task="organize"]').click();
  await page.locator('#copy-document-pages').click();
  await expect(page.locator('#page-clipboard-status')).toContainText('剪貼簿有 2 頁');
  await page.locator('.document-tab-name').last().press('Enter');
  await page.keyboard.press('Control+v');
  await b.locator('#page-grid input').first().press('Control+v');
  await expect(b.locator('#page-count')).toHaveText('3');
  await b.locator('[data-task="organize"]').click();
  await expect(b.locator('#page-clipboard-status')).toContainText('第二份文件.pdf');
  await b.locator('#paste-document-pages').click();
  await expect(b.locator('#page-count')).toHaveText('5');
});

test('the generic file entry preserves the selected task',async({page})=>{
  const file=await load(page);
  await page.locator('#tool-catalog summary').click();
  await page.locator('#tool-query').fill('加入 PDF');
  for(const task of ['capture','edit','text']){
    await page.locator('[data-task="'+task+'"]').click();
    await page.locator('[data-feature="import"] button').click();
    await expect(page.locator('body')).toHaveAttribute('data-workflow',task);
    await expect(page.locator('#dropzone')).toBeFocused();
  }
  await page.locator('[data-task="capture"]').click();
  await page.locator('[data-feature="import"] button').click();
  await page.locator('#file-input').setInputFiles(file('A'));
  await expect(page.locator('#page-count')).toHaveText('4');
  await expect(page.locator('#convert')).toBeVisible();
  await expect(page.locator('#quick-pdf')).toBeHidden();
});

test('mobile reselect, Enter, invalid range and current names for single and ZIP output',async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  const file=await load(page);
  await page.locator('#file-input').setInputFiles(file('A'));
  await expect(page.locator('#page-count')).toHaveText('4');
  await page.locator('#output-name').fill('原稿');
  await page.locator('#dpi').selectOption('150');
  await page.locator('#convert').click();
  await expect(page.locator('#download-all')).toBeEnabled();
  await page.locator('#image-scope button').click();
  await expect(page.locator('.page-card').first()).toBeInViewport();
  await expect(page.locator('#return-results')).toBeVisible();
  await page.screenshot({path:info.outputPath('choose.png')});
  await page.locator('#return-results').click();
  await expect(page.locator('#image-results-title')).toBeInViewport();
  await page.locator('#image-scope button').click();
  await page.locator('#pages').fill('2');
  await page.locator('#pages').press('Enter');
  await expect(page.locator('#convert-selected')).toContainText('1 張');
  await expect(page.locator('#convert-selected')).toBeInViewport();
  await page.locator('#convert-selected').click();
  await expect(page.locator('#download-all')).toBeEnabled();
  await expect(page.locator('#result-count')).toHaveText('1');
  await expect(page.locator('#gallery')).toContainText('第 2 頁');
  await page.locator('#pages').fill('9');
  await expect(page.locator('#result-count')).toHaveText('1');
  await page.locator('#convert').click();
  await expect(page.locator('#range-notice')).toContainText('頁碼須');
  await expect(page.locator('#previous-images')).toBeVisible();
  const previous=unzipSync(await downloadBytes(page,page.locator('#download-all')));
  expect(Object.keys(previous)).toEqual(['原稿_p002_150dpi.png']);
  await page.locator('#pages').fill('');
  await page.locator('#cancel-range').click();
  await expect(page.locator('#pages')).toHaveValue('2');
  await expect(page.locator('#result-count')).toHaveText('1');
  await expect(page.locator('#previous-images')).toBeHidden();
  await page.locator('#select-none').click();
  await page.locator('#pages').fill('2,4');
  await expect(page.locator('#convert')).toContainText('2 張');
  await page.locator('#convert').click();
  await expect(page.locator('#download-all')).toBeEnabled();
  await expect(page.locator('#result-count')).toHaveText('2');
  await page.locator('#output-name').fill('學生試卷');
  const one=page.waitForEvent('download');
  const bytes=await downloadBytes(page,page.getByRole('button',{name:'下載第 2 頁圖片',exact:true}));
  expect((await one).suggestedFilename()).toBe('學生試卷_p002_150dpi.png');
  const zip=page.waitForEvent('download');
  const files=unzipSync(await downloadBytes(page,page.locator('#download-all')));
  expect((await zip).suggestedFilename()).toBe('學生試卷_images.zip');
  expect(Object.keys(files)).toEqual(['學生試卷_p002_150dpi.png','學生試卷_p004_150dpi.png']);
  expect(Buffer.from(files['學生試卷_p002_150dpi.png']).equals(Buffer.from(bytes))).toBe(true);
});
