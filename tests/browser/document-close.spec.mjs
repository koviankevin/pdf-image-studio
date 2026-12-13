import {confirmWorkspace} from '../support/workspace-confirm.mjs';
import {test,expect} from './fixtures.mjs';
import {createFixtures} from '../support/pdfs.mjs';
import {downloadBytes,inspectPdf} from '../support/ocr-pdf.mjs';

async function loadPrimary(page) {
  const {sources}=await createFixtures(),source=sources.get('A');
  await page.goto('/');await expect(page.locator('#file-input')).toBeEnabled();
  await page.locator('#file-input').setInputFiles({name:source.name,mimeType:'application/pdf',buffer:Buffer.from(source.bytes)});
  await expect(page.locator('#page-count')).toHaveText('2');
  await page.locator('#project-panel summary').click();
  await page.locator('#project-name').fill('影片示範測試文件');await page.locator('#project-rename').click();
  await expect(page.locator('#project-current')).toContainText('影片示範測試文件');
  await expect(page.locator('#file-input')).toBeEnabled();
  return source;
}

test('the first named document has a close control and can leave an empty document host',{tag:'@compatibility'},async({page})=>{
  await page.setViewportSize({width:320,height:720});
  await page.addInitScript(()=>{const NativeWorker=Worker;window.liveCloseWorkers=new Set();window.Worker=class extends NativeWorker{constructor(...args){super(...args);liveCloseWorkers.add(this);}terminate(){liveCloseWorkers.delete(this);return super.terminate();}};});
  await loadPrimary(page);
  const before=await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf')));
  await expect.poll(()=>page.evaluate(()=>liveCloseWorkers.size)).toBe(1);
  const close=page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true});
  await expect(close).toBeVisible();await page.locator('.document-tabs').screenshot({path:test.info().outputPath('primary-close-320.png')});await close.click();
  await expect(page.locator('.document-tab')).toHaveCount(0);
  await expect(page.locator('#document-empty')).toBeVisible();
  await expect(page.locator('#main-content')).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>liveCloseWorkers.size)).toBe(0);
  await page.reload();await expect(page.locator('#document-empty')).toBeVisible();await expect(page.locator('.document-tab')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>liveCloseWorkers.size)).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:test.info().outputPath('closed-documents-320.png')});
  const {sources}=await createFixtures(),b=sources.get('B');await page.locator('#document-files').setInputFiles({name:b.name,mimeType:'application/pdf',buffer:Buffer.from(b.bytes)});
  await expect(page.frameLocator('.document-frame').locator('#page-count')).toHaveText('3');await expect(page.frameLocator('.document-frame').locator('#file-input')).toBeEnabled();
  await page.getByRole('button',{name:`關閉 ${b.name} 分頁`,exact:true}).click();await expect(page.locator('#document-empty')).toBeVisible();
  await page.locator('#return-document-workspace').click();await expect(page.locator('#page-count')).toHaveText('2');await expect(page.locator('#file-input')).toBeEnabled();
  expect(await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf')))).toEqual(before);
});

test('closing the first document preserves another tab, its undo and clipboard, and allows reopening the first',{tag:'@compatibility'},async({page})=>{
  await loadPrimary(page);const original=await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf')));
  await page.locator('#copy-document-pages').click();await expect(page.locator('#page-clipboard-status')).toContainText('剪貼簿有 2 頁');
  const {sources}=await createFixtures(),b=sources.get('B');
  await page.locator('#document-files').setInputFiles({name:b.name,mimeType:'application/pdf',buffer:Buffer.from(b.bytes)});
  const other=page.frameLocator('.document-frame').first();await expect(other.locator('#page-count')).toHaveText('3');await expect(other.locator('#file-input')).toBeEnabled();
  await page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true}).click();await expect(page.locator('.document-tab')).toHaveCount(1);
  await expect(page.locator('#main-content')).toBeHidden();await expect(other.locator('#page-count')).toHaveText('3');
  await other.locator('#paste-document-pages').click();await expect(other.locator('#page-count')).toHaveText('5');
  await other.locator('#undo').click();await expect(other.locator('#page-count')).toHaveText('3');await other.locator('#redo').click();await expect(other.locator('#page-count')).toHaveText('5');
  const pasted=await inspectPdf(page,await downloadBytes(page,other.locator('#export-pdf')));expect(pasted.slice(-2)).toEqual(original);
  await other.locator('#project-panel summary').click();const option=other.locator('#project-list option').filter({hasText:'影片示範測試文件'});await other.locator('#project-list').selectOption(await option.getAttribute('value'));await other.locator('#project-open-tab').click();
  await expect(page.locator('.document-frame')).toHaveCount(2);const reopened=page.frameLocator('.document-frame').last();await expect(reopened.locator('#page-count')).toHaveText('2');await expect(reopened.locator('#file-input')).toBeEnabled();await expect(page.locator('#main-content')).toBeHidden();
  expect(await inspectPdf(page,await downloadBytes(page,reopened.locator('#export-pdf')))).toEqual(original);
  await page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true}).click();await expect(page.locator('.document-frame')).toHaveCount(1);await expect(other.locator('#page-count')).toHaveText('5');
  await page.getByRole('button',{name:`關閉 ${b.name} 分頁`,exact:true}).click();await expect(page.locator('#document-empty')).toBeVisible();await expect(page.locator('.document-tab')).toHaveCount(0);
});

test('a failed save keeps the first document open, and retry retains the latest edit',async({page})=>{
  await loadPrimary(page);await expect(page.locator('#autosave-status')).toContainText('已儲存');
  await page.evaluate(()=>{window.originalClosePut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='state')throw new DOMException('Synthetic quota','QuotaExceededError');return originalClosePut.apply(this,args);};});
  await page.getByRole('button',{name:'旋轉第 1 頁',exact:true}).click();await expect(page.locator('#file-input')).toBeEnabled();
  const before=await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf'))),close=page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true});
  await close.click();await expect(page.locator('#document-tab-status')).toContainText('尚未儲存');await expect(close).toBeVisible();await expect(page.locator('#main-content')).toBeVisible();await expect(page.locator('#file-input')).toBeEnabled();
  await page.evaluate(()=>{IDBObjectStore.prototype.put=originalClosePut;});await close.click();await expect(page.locator('#document-empty')).toBeVisible();await page.locator('#return-document-workspace').click();await expect(page.locator('#file-input')).toBeEnabled();await expect(page.locator('#page-count')).toHaveText('2');
  expect(await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf')))).toEqual(before);
});

test('disabling autosave asks before closing and cancellation leaves the first document intact',async({page})=>{
  await loadPrimary(page);await confirmWorkspace(page,'#autosave-enabled');await expect(page.locator('#autosave-status')).toContainText('已移除');
  const close=page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true});let cancel=true,asked=0;
  page.on('dialog',async dialog=>{expect(dialog.type()).toBe('confirm');asked++;if(cancel)await dialog.dismiss();else await dialog.accept();});
  await close.click();await expect.poll(()=>asked).toBe(1);await expect(page.locator('.document-tab')).toHaveCount(1);await expect(page.locator('#page-count')).toHaveText('2');
  cancel=false;await close.click();await expect(page.locator('#document-empty')).toBeVisible();expect(asked).toBe(2);
});

test('image processing must stop before the first document can close',async({page})=>{
  await loadPrimary(page);await page.evaluate(()=>{const original=HTMLCanvasElement.prototype.toBlob;window.heldCloseImage=false;HTMLCanvasElement.prototype.toBlob=function(callback,...args){return original.call(this,blob=>{if(this.width>1000){heldCloseImage=true;window.releaseCloseImage=()=>callback(blob);}else callback(blob);},...args);};});
  await page.locator('#convert').click();await expect.poll(()=>page.evaluate(()=>heldCloseImage)).toBe(true);
  try{await page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true}).click();await expect(page.locator('#document-tab-status')).toContainText('請先完成或停止');await expect(page.locator('.document-tab')).toHaveCount(1);await page.locator('#cancel').click();}finally{await page.evaluate(()=>window.releaseCloseImage?.());}
  await expect(page.locator('#file-input')).toBeEnabled();await page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true}).click();await expect(page.locator('#document-empty')).toBeVisible();
});

test('closing and reopening a layout-only first document preserves its A4 output',async({page})=>{
  await loadPrimary(page);await page.locator('#free-layout').click();await expect(page.locator('#free-preview')).toBeEnabled();await page.locator('#free-add-title').click();await page.locator('#free-text').fill('關閉保留版面');await page.locator('#free-text').blur();
  await page.locator('#free-preview').click();await expect(page.locator('#proof-download')).toBeEnabled();const before=await inspectPdf(page,await downloadBytes(page,page.locator('#proof-download')));await page.locator('#proof-close').click();await page.locator('#free-close').click();
  await confirmWorkspace(page,'#delete-selected');await expect(page.locator('#page-count')).toHaveText('0');
  await page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true}).click();await expect(page.locator('#document-empty')).toBeVisible();await page.locator('#return-document-workspace').click();await expect(page.locator('#file-input')).toBeEnabled();await expect(page.locator('#page-count')).toHaveText('0');
  await page.locator('#free-layout').click();await expect(page.locator('#free-preview')).toBeEnabled();await expect(page.locator('#free-sheet')).toContainText('關閉保留版面');await page.locator('#free-preview').click();await expect(page.locator('#proof-download')).toBeEnabled();
  expect(await inspectPdf(page,await downloadBytes(page,page.locator('#proof-download')))).toEqual(before);
});

test('refreshing the workspace list cannot overwrite a name being typed',{tag:'@compatibility'},async({page})=>{
  await loadPrimary(page);await expect(page.locator('#autosave-status')).toContainText('已儲存');await page.locator('#project-panel summary').click();await expect(page.locator('#project-panel')).not.toHaveAttribute('open','');
  await page.evaluate(()=>{const descriptor=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete');let held=false;Object.defineProperty(IDBTransaction.prototype,'oncomplete',{...descriptor,set(callback){const tx=this,hold=!held&&tx.mode==='readonly'&&tx.objectStoreNames.contains('catalog');if(hold)held=true;descriptor.set.call(tx,function(event){if(hold){window.catalogListHeld=true;window.releaseCatalogList=()=>callback.call(tx,event);}else callback.call(tx,event);});}});});
  await page.locator('#project-panel summary').click();await expect.poll(()=>page.evaluate(()=>window.catalogListHeld)).toBe(true);await page.locator('#project-name').fill('正在輸入的新名稱');await page.evaluate(async()=>{releaseCatalogList();await new Promise(resolve=>setTimeout(resolve,0));});
  await expect(page.locator('#project-name')).toHaveValue('正在輸入的新名稱');await page.locator('#project-rename').click();await expect(page.locator('#project-current')).toContainText('正在輸入的新名稱');
});

test('closing an exported document saves it even before the first automatic save',{tag:'@compatibility'},async({page})=>{
  await page.addInitScript(()=>{const original=setTimeout;window.setTimeout=(callback,delay,...args)=>original(callback?.name==='flush'?()=>{}:callback,delay,...args);});
  await loadPrimary(page);await downloadBytes(page,page.locator('#export-pdf'));
  const storedPages=()=>page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('shijian.workspace.v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise((resolve,reject)=>{const r=db.transaction('state','readonly').objectStore('state').get('current');r.onsuccess=()=>resolve(r.result?.project?.pages?.length??0);r.onerror=()=>reject(r.error);});}finally{db.close();}});
  expect(await storedPages()).toBe(0);await page.getByRole('button',{name:'關閉 影片示範測試文件 分頁',exact:true}).click();await expect(page.locator('#document-empty')).toBeVisible();expect(await storedPages()).toBe(2);
  await page.locator('#return-document-workspace').click();await expect(page.locator('#page-count')).toHaveText('2');
});
