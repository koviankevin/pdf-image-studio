import {test,expect,expectControlEnabled} from './fixtures.mjs';
import {PDFDocument,StandardFonts} from '../../dist/vendor/pdf-lib/pdf-lib.mjs';
import {downloadBytes,inspectPdf} from '../support/ocr-pdf.mjs';
import {createHash} from 'node:crypto';

// Exercise the fresh user flow, rather than the all-tools editing fixture.
test.use({allTools:false});
async function ready(page){await page.goto('/');await expect(page.locator('#file-input')).toBeEnabled();}
async function load(page,size=[595.28,841.89]){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
 doc.addPage(size).drawText('SYNTHETIC HIGH RESOLUTION',{x:30,y:size[1]-50,size:16,font});
 await ready(page);await page.locator('#file-input').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())});
 await expect(page.locator('#page-count')).toHaveText('1');await expect(page.locator('#file-input')).toBeEnabled();
}
function pngInfo(bytes){const out={};for(let p=8;p<bytes.length;){const n=bytes.readUInt32BE(p),type=bytes.toString('ascii',p+4,p+8);if(type==='IHDR'){out.width=bytes.readUInt32BE(p+8);out.height=bytes.readUInt32BE(p+12);}if(type==='pHYs'){out.ppm=bytes.readUInt32BE(p+8);out.unit=bytes[p+16];}p+=n+12;}return out;}
async function clipboard(page){await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write:async items=>{const data=await (await items[0].getType('image/png')).arrayBuffer();window.clipboardPng=[...new Uint8Array(data)];}}}));}

test('fresh image workflow hides unrelated tools and avoids a floating PDF action',{tag:'@compatibility'},async({page})=>{
 await load(page);await expect(page.locator('[data-task="capture"]')).toHaveAttribute('aria-pressed','true');await expect(page.locator('#text-tools-step')).toBeHidden();await expect(page.locator('#quick-pdf')).toBeHidden();await expect(page.locator('#quick-a4')).toBeHidden();await expect(page.locator('#image-output .image-advanced')).not.toHaveAttribute('open','');expect(await page.locator('#quick-actions').evaluate(el=>getComputedStyle(el).position)).toBe('static');await expect(page.locator('#size-hint')).toContainText('2,481 × 3,508');
 await page.locator('[data-task="all"]').click();await expect(page.locator('#text-tools-step')).toBeVisible();await expect(page.locator('#pdf-output')).toBeVisible();await expect(page.locator('#max-edge')).toBeVisible();
});

test('one-time image landing migration preserves DPI and later explicit task choices',async({page})=>{
 await page.addInitScript(()=>{if(localStorage.getItem('shijian.image-flow.v1'))return;localStorage.setItem('shijian.task.v1','all');localStorage.setItem('shijian.output.v1',JSON.stringify({version:1,remember:true,settings:{dpi:600,format:'png',maxEdge:0,quality:.95}}));});
 await ready(page);await expect(page.locator('[data-task="capture"]')).toHaveAttribute('aria-pressed','true');await expect(page.locator('#dpi')).toHaveValue('600');await page.locator('[data-task="all"]').click();await page.reload();await expect(page.locator('[data-task="all"]')).toHaveAttribute('aria-pressed','true');await expect(page.locator('#dpi')).toHaveValue('600');
});

for(const task of ['edit','organize'])test(`existing ${task} task survives the image landing update`,async({page})=>{
 await page.addInitScript(value=>{if(!localStorage.getItem('shijian.image-flow.v1'))localStorage.setItem('shijian.task.v1',value);},task);await ready(page);await expect(page.locator(`[data-task="${task}"]`)).toHaveAttribute('aria-pressed','true');
});

for(const width of [1440,320])test(`image progress and completion stay visible at ${width}px`,{tag:'@compatibility'},async({page})=>{
 await page.setViewportSize({width,height:900});await load(page);await page.locator('#dpi').selectOption('150');
 await page.evaluate(()=>{const original=HTMLCanvasElement.prototype.toBlob;window.encodingImage=false;HTMLCanvasElement.prototype.toBlob=function(callback,...args){return original.call(this,blob=>{if(this.width>1000){window.encodingImage=true;window.releaseImage=()=>callback(blob);}else callback(blob);},...args);};});
 await page.locator('#quick-images').click();try{await expect.poll(()=>page.evaluate(()=>window.encodingImage)).toBe(true);await expect(page.locator('#image-status')).toContainText('正在');await expect(page.locator('#image-status')).toBeInViewport();await expect(page.locator('#progress')).toBeVisible();await expect(page.locator('#cancel')).toBeVisible();await expect(page.locator('#proof-dialog')).toBeHidden();await page.locator('#image-results').screenshot({path:test.info().outputPath('progress.png')});}finally{await page.evaluate(()=>window.releaseImage?.());}
 await expect(page.locator('#file-input')).toBeEnabled();await expect(page.locator('#gallery .card')).toHaveCount(1);await expect(page.locator('#image-status')).toContainText('完成');await expect(page.getByRole('button',{name:'複製第 1 頁圖片',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'下載第 1 頁圖片',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.locator('#image-results').screenshot({path:test.info().outputPath('completed.png')});
});

test('A4 produces an actual 600 DPI PNG and copies the same full-resolution bytes',async({page})=>{
 await load(page);await clipboard(page);await page.locator('#dpi').selectOption('600');await page.locator('#convert').click();await expect(page.locator('#file-input')).toBeEnabled();await expect(page.locator('#gallery .card')).toHaveCount(1);
 const bytes=await downloadBytes(page,page.getByRole('button',{name:'下載第 1 頁圖片',exact:true}));expect(pngInfo(bytes)).toEqual({width:4961,height:7016,ppm:Math.round(600/.0254),unit:1});await expect(page.locator('#image-status')).toContainText('下載清單');await expect(page.locator('#image-status')).toContainText('_600dpi.png');await page.getByRole('button',{name:'複製第 1 頁圖片',exact:true}).click();await expect(page.locator('#image-status')).toContainText('已複製');expect(createHash('sha256').update(Buffer.from(await page.evaluate(()=>window.clipboardPng))).digest('hex')).toBe(createHash('sha256').update(bytes).digest('hex'));await test.info().attach('actual-a4-600dpi.png',{body:bytes,contentType:'image/png'});
});

test('oversized 600 DPI output reports the failure beside results and offers explicit smaller retry',{tag:'@compatibility'},async({page})=>{
 await load(page,[1600,2000]);await page.locator('[data-task="organize"]').click();const before=await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf')));await page.locator('[data-task="capture"]').click();await page.locator('#dpi').selectOption('600');await page.locator('#convert').click();await expect(page.locator('#file-input')).toBeEnabled();await expect(page.locator('#image-status')).toContainText('安全範圍');await expect(page.locator('#image-status')).toBeInViewport();await expect(page.locator('#gallery .card')).toHaveCount(0);await expect(page.locator('#image-safe-retry')).toBeVisible();await expect(page.locator('#proof-dialog')).toBeHidden();
 await page.locator('#image-safe-retry').click();await expect(page.locator('#file-input')).toBeEnabled();await expect(page.locator('#dpi')).toHaveValue('600');await expect(page.locator('#max-edge')).toHaveValue('4096');const bytes=await downloadBytes(page,page.getByRole('button',{name:'下載第 1 頁圖片',exact:true}));expect(pngInfo(bytes)).toEqual({width:3277,height:4096,ppm:Math.round(147/.0254),unit:1});
 await expect(page.locator('#image-cap')).toContainText('本次重試');
 await page.locator('#format').selectOption('jpeg');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('shijian.output.v1')).settings.maxEdge)).toBe(0);
 const next=await PDFDocument.create();next.addPage([300,400]);
 await page.locator('#file-input').setInputFiles({name:'next.pdf',mimeType:'application/pdf',buffer:Buffer.from(await next.save())});
 await expect(page.locator('#page-count')).toHaveText('2');
 await expect(page.locator('#max-edge')).toHaveValue('0');
 await expect(page.locator('#file-input')).toBeEnabled();
 await page.locator('#page-grid input[type="checkbox"]').last().uncheck();
 await page.locator('[data-task="organize"]').click();expect(await inspectPdf(page,await downloadBytes(page,page.locator('#export-pdf')))).toEqual(before);
});

test('crop dialog changes DPI locally and exports the predicted pixels with the selected density',{tag:'@compatibility'},async({page})=>{
 await page.setViewportSize({width:320,height:900});await load(page);await clipboard(page);await page.getByRole('button',{name:'框選第 1 頁',exact:true}).click();await expectControlEnabled(page.locator('#crop-controls'));await page.locator('#crop-dpi').selectOption('600');await expect(page.locator('#dpi')).toHaveValue('600');await page.locator('#crop-width').fill('50');await page.locator('#crop-height').fill('25');await expect(page.locator('#crop-output-settings')).toContainText('2,481 × 1,754');await page.locator('#crop-copy').click();await expect(page.locator('#crop-status')).toContainText('已複製');expect(pngInfo(Buffer.from(await page.evaluate(()=>window.clipboardPng)))).toEqual({width:2481,height:1754,ppm:Math.round(600/.0254),unit:1});await page.locator('#crop-dialog').screenshot({path:test.info().outputPath('crop-600dpi-mobile.png')});expect(await page.locator('#crop-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);await page.locator('#crop-close').click();await expect(page.locator('#autosave-status')).toContainText('已儲存');await page.reload();await expect(page.locator('#file-input')).toBeEnabled();await expect(page.locator('#dpi')).toHaveValue('600');
});

test('crop size and actual encoding errors are not mistaken for clipboard permission denial',{tag:'@compatibility'},async({page})=>{
 await load(page,[1600,2000]);await clipboard(page);await page.getByRole('button',{name:'框選第 1 頁',exact:true}).click();await expectControlEnabled(page.locator('#crop-controls'));await page.locator('#crop-dpi').selectOption('600');await page.locator('#crop-copy').click();await expect(page.locator('#crop-status')).toContainText('安全尺寸');await expect(page.locator('#crop-status')).not.toContainText('無法存取剪貼簿');await expect(page.locator('#crop-safe-size')).toBeVisible();await page.locator('#crop-safe-size').click();await expect(page.locator('#crop-max-edge')).toHaveValue('4096');await expect(page.locator('#crop-output-settings')).toContainText('3,277 × 4,096');await page.locator('#crop-width').fill('10');await page.locator('#crop-height').fill('10');
 await page.evaluate(()=>{window.originalBlobEncoder=HTMLCanvasElement.prototype.toBlob;HTMLCanvasElement.prototype.toBlob=function(callback){callback(null);};});await page.locator('#crop-copy').click();await expect(page.locator('#crop-status')).toContainText('圖片產生失敗');await expect(page.locator('#crop-status')).toContainText('圖片太大');await page.evaluate(()=>{HTMLCanvasElement.prototype.toBlob=window.originalBlobEncoder;navigator.clipboard.write=async()=>{throw new DOMException('Denied','NotAllowedError');};});await page.locator('#crop-copy').click();await expect(page.locator('#crop-status')).toContainText('無法存取剪貼簿');const fallback=await downloadBytes(page,page.locator('#crop-download'));expect(pngInfo(fallback).width).toBe(1334);await expectControlEnabled(page.locator('#crop-controls'));
});

test('stopping image processing leaves a visible zero-result status and a usable retry',async({page})=>{
 await load(page,[300,400]);await page.evaluate(()=>{const original=HTMLCanvasElement.prototype.toBlob;window.encodingImage=false;HTMLCanvasElement.prototype.toBlob=function(callback,...args){return original.call(this,blob=>{if(this.width>1000){window.encodingImage=true;window.releaseImage=()=>callback(blob);}else callback(blob);},...args);};});await page.locator('#convert').click();await expect.poll(()=>page.evaluate(()=>window.encodingImage)).toBe(true);await page.locator('#cancel').click();await expect(page.locator('#image-status')).toContainText('正在停止');await page.evaluate(()=>window.releaseImage());await expect(page.locator('#file-input')).toBeEnabled();await expect(page.locator('#image-status')).toContainText('已停止');await expect(page.locator('#result-count')).toHaveText('0');await expect(page.locator('#download-all')).toBeDisabled();await expect(page.locator('#convert')).toBeEnabled();
});

test('JPEG results keep the selected density when copied as PNG',async({page})=>{
 await load(page);await clipboard(page);await page.locator('#dpi').selectOption('150');await page.locator('#format').selectOption('jpeg');await page.locator('#convert').click();await expect(page.locator('#file-input')).toBeEnabled();await page.getByRole('button',{name:'複製第 1 頁圖片',exact:true}).click();await expect(page.locator('#image-status')).toContainText('已複製');expect(pngInfo(Buffer.from(await page.evaluate(()=>window.clipboardPng)))).toEqual({width:1241,height:1754,ppm:Math.round(150/.0254),unit:1});
});
