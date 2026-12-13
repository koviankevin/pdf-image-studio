import {test,expect} from './fixtures.mjs';
import {createFixtures} from '../support/pdfs.mjs';

test.use({allTools:false});
async function start(page, second=false){
  const {sources}=await createFixtures();
  const file=key=>({name:sources.get(key).name,mimeType:'application/pdf',buffer:Buffer.from(sources.get(key).bytes)});
  await page.goto('/');
  await expect(page.locator('#file-input')).toBeEnabled();
  await page.locator('#file-input').setInputFiles(file('A'));
  await expect(page.locator('#page-count')).toHaveText('2');
  await expect(page.locator('#autosave-status')).toContainText('已儲存');
  if(!second)return file;
  await page.locator('#document-files').setInputFiles(file('B'));
  const b=page.frameLocator('.document-frame');
  await expect(b.locator('#page-count')).toHaveText('3');
  await expect(b.locator('#autosave-status')).toContainText('已儲存');
  return {b,file};
}
test('tab hotkeys and header drops cannot modify a hidden document',{tag:'@compatibility'},async({page})=>{
  const {b,file}=await start(page,true);
  await page.locator('.document-tab-name').last().click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await expect(page.locator('#page-count')).toHaveText('2');
  await expect(b.locator('#page-count')).toHaveText('3');
  await page.locator('.document-tabs').evaluate((el,bytes)=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)],'extra.pdf',{type:'application/pdf'}));
    el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  },[...file('A').buffer]);
  await expect(b.locator('#page-count')).toHaveText('5');
  await expect(page.locator('#page-count')).toHaveText('2');
});
test('opting out of B cannot erase A, including on reload',{tag:'@compatibility'},async({page})=>{
  const {b}=await start(page,true);
  page.once('dialog',d=>d.accept());
  await b.locator('#autosave-enabled').uncheck();
  await expect(b.locator('#autosave-status')).toContainText('已移除');
  page.once('dialog',d=>d.accept());
  await page.reload();
  await expect(page.locator('#file-input')).toBeEnabled();
  await expect(page.locator('#page-count')).toHaveText('2');
  await expect(page.locator('#autosave-enabled')).toBeChecked();
});
test('cancel destructive actions and respect deletion on close',{tag:'@compatibility'},async({page})=>{
  await start(page);
  for(const selector of ['#reset','#autosave-delete','#autosave-enabled']){
    let message='';
    page.once('dialog',async d=>{message=d.message();await d.dismiss();});
    await page.locator(selector).click();
    expect(message).toContain('工作區');
    await expect(page.locator('#page-count')).toHaveText('2');
    await expect(page.locator('#autosave-enabled')).toBeChecked();
    await expect(page.locator('#autosave-delete')).toBeEnabled();
  }
  page.once('dialog',d=>d.accept());
  await page.locator('#autosave-delete').click();
  await expect(page.locator('#autosave-status')).toContainText('已刪除');
  await page.locator('.document-tab button').last().click();
  await expect(page.locator('#document-empty')).toBeVisible();
  await page.locator('#return-document-workspace').click();
  await expect(page.locator('#file-input')).toBeEnabled();
  await expect(page.locator('#page-count')).toHaveText('0');
});
test('closed host lists real saved workspaces on reload',async({page})=>{
  const {file}=await start(page,true);
  await page.locator('.document-tab').first().locator('button').last().click();
  await expect(page.locator('.document-tab')).toHaveCount(1);
  await page.reload();
  await page.locator('#recent-documents button').filter({hasText:file('B').name}).click();
  await expect(page.frameLocator('.document-frame').locator('#page-count')).toHaveText('3');
});

test('mobile image controls precede every thumbnail and old results are retired',{tag:'@compatibility'},async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const file=await start(page);
  await page.locator('#file-input').setInputFiles([file('A'),file('B'),file('B')]);
  await expect(page.locator('#page-count')).toHaveText('10');
  await expect(page.locator('#file-input')).toBeEnabled();
  await page.evaluate(()=>window.scrollTo(0,0));
  await expect(page.locator('#convert')).toBeInViewport({ratio:1});
  await expect(page.locator('#task-start')).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:test.info().outputPath('ten-page-mobile.png')});
  await page.locator('#image-scope button').click();
  await page.locator('#pages').fill('1');
  await page.locator('#apply-range').click();
  await page.locator('#convert').click();
  await expect(page.locator('#result-count')).toHaveText('1');
  await expect(page.locator('#download-all')).toBeEnabled();
  await page.locator('#dpi').selectOption('600');
  await expect(page.locator('#gallery .card')).toHaveCount(0);
  await expect(page.locator('#image-changed')).toBeVisible();
  await expect(page.locator('#download-all')).toBeDisabled();
  await expect(page.locator('[data-feature="image-download"] button')).toBeDisabled();
  await page.locator('#convert').click();
  await expect(page.locator('#download-all')).toBeEnabled();
  await expect(page.locator('#gallery')).toContainText('600 DPI');
  await page.locator('#format').selectOption('jpeg');
  await expect(page.locator('#gallery .card')).toHaveCount(0);
  await expect(page.locator('#image-results')).toBeHidden();
});

test('search locates the visible import settings and cross-document controls',async({page})=>{
  await start(page);
  await page.locator('#tool-catalog summary').click();
  for(const [query,id] of [['PDF 轉圖片','images'],['加文字','annotations'],['回報','diagnostics'],['複製圖片','capture'],['合併 PDF','import'],['貼上','page-clipboard'],['分頁','document-open'],['圖片轉 PDF','image-import']]){
    await page.locator('#tool-query').fill(query);
    await expect(page.locator('[data-feature="'+id+'"]')).toBeVisible();
  }
  await page.locator('[data-feature="image-import"] button').click();
  await expect(page.locator('#image-page-size')).toBeVisible();
  await expect(page.locator('.image-import-settings summary')).toBeFocused();
  await expect(page.locator('[data-task="organize"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#task-start')).toContainText('1 份來源 · 2 頁');
});

test('merge scope and A4 primary actions correspond to actual output',async({page})=>{
  const {downloadBytes,inspectPdf}=await import('../support/ocr-pdf.mjs');
  const file=await start(page);
  await page.locator('[data-task="organize"]').click();
  await page.locator('#file-input').setInputFiles(file('B'));
  await expect(page.locator('#task-start')).toContainText('2 份來源 · 5 頁');
  await page.locator('#task-start').click();
  const normal=await inspectPdf(page,await downloadBytes(page,page.locator('#proof-download')));
  expect(normal).toHaveLength(5);
  await page.locator('#proof-close').click();
  await page.locator('[data-task="layout"]').click();
  await expect(page.locator('#export-pdf')).toContainText('不拼版');
  await page.locator('#task-impose').click();
  await expect(page.locator('#nup-download')).toBeEnabled();
  const imposed=await inspectPdf(page,await downloadBytes(page,page.locator('#nup-download')));
  expect(imposed).toHaveLength(3);
  expect(imposed[0].text).toContain('SOURCE_A_PAGE_1');
  expect(imposed[0].text).toContain('SOURCE_A_PAGE_2');
});

test('edit thumbnail opens original text and focuses the selected line',async({page})=>{
  const {createNativePdf}=await import('../support/native-pdf.mjs');
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.locator('#file-input')).toBeEnabled();
  await page.locator('#file-input').setInputFiles({name:'word.pdf',mimeType:'application/pdf',buffer:await createNativePdf(page)});
  await page.locator('[data-task="edit"]').click();
  await page.locator('.page-thumb').first().click();
  await expect(page.locator('#mark-native-list option')).toHaveCount(2,{timeout:30000});
  await page.locator('#mark-native-use').click();
  await expect(page.locator('#mark-save')).toBeEnabled({timeout:30000});
  await expect(page.locator('#mark-text')).toBeFocused();
  await expect(page.locator('#mark-native-list')).toContainText('已選取');
  await expect(page.locator('#mark-save')).toBeInViewport();
  await page.screenshot({path:test.info().outputPath('native-mobile.png')});
  const original=await page.locator('#mark-text').inputValue();
  await page.locator('#mark-text').fill('The text does not fit. '.repeat(25));
  await expect(page.locator('#mark-save')).toBeDisabled();
  await expect(page.locator('#mark-replacement-status')).toContainText('超出');
  await expect(page.locator('#mark-replacement-status')).toBeInViewport();
  await page.screenshot({path:test.info().outputPath('overflow-mobile.png')});
  await page.locator('#mark-text').fill(original);
  await expect(page.locator('#mark-save')).toBeEnabled();
  await page.locator('#mark-close').click();
});

test('review jumps across low-confidence OCR lines without losing typed corrections',async({page})=>{
  // Fixed confidence values make the boundary deterministic across OCR engines.
  await page.route('**/vendor/ocr/tesseract.mjs',route=>route.fulfill({
    contentType:'application/javascript',body:`export default {createWorker:async()=>({
      setParameters:async()=>{},terminate:async()=>{},
      recognize:async()=>({data:{blocks:[{paragraphs:[{lines:[80,79].map((confidence,i)=>({
        text:'line '+i,confidence,bbox:{x0:0,y0:20*i,x1:100,y1:20*i+15}
      }))}]}]}})
    })}`
  }));
  await start(page);
  await page.locator('[data-task="text"]').click();
  await page.locator('#ocr-mode').selectOption('force');
  await page.locator('#task-start').click();
  const next=page.locator('#ocr-next-uncertain');
  await expect(next).toContainText('共 2 行');
  await next.click();
  const line=page.locator('#ocr-lines textarea').nth(1);
  await expect(line).toBeFocused();
  await line.fill('已校對');
  await next.click();
  await expect(page.locator('#ocr-page')).toHaveValue('1');
  await expect(line).toBeFocused();
  await next.click();
  await expect(line).toHaveValue('已校對');
  await expect(page.locator('#ocr-page')).toHaveValue('0');
  await page.locator('#ocr-close').click();
});
