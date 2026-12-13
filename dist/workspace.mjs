import {installToolHub} from './tool-hub.mjs?v=20261213-range';
import {pdfCanvasContext} from './pdf-canvas.mjs?v=20261213-range';
import {installProductShell} from './product-tools.mjs?v=20261213-resume';
import {installTasks} from './task-tools.mjs?v=20261213-range';
import {installCompare} from './compare-tools.mjs?v=20261213-range';
import {installTemplates} from './template-tools.mjs?v=20261213-range';
import * as pdfjs from './vendor/pdfjs/pdf.mjs';
import {PDFDocument} from './vendor/pdf-lib/pdf-lib.mjs';
import {zipSync} from './vendor/fflate/fflate.mjs';
import {parsePages,withDensity,dimensions} from './utils.mjs';
import {movePages,assemblePdf,viewportCrop} from './editor-core.mjs?v=20261213-range';
import {installPageTools} from './page-tools.mjs?v=20261213-resume';
import {installAnnotations} from './annotation-tools.mjs?v=20261213-range';
import {installOcr} from './ocr-tools.mjs?v=20261213-range';
import {imageToPdf} from './document-model.mjs?v=20261213-range';
import {installImposition} from './imposition-tools.mjs?v=20261213-resume';
import {installWorkflow} from './workflow-tools.mjs?v=20261213-range';
import {installPdfProof} from './pdf-proof.mjs?v=20261213-resume';
import {installFreeLayout} from './free-layout-tools.mjs?v=20261213-range';
import {installAutosave} from './autosave-tools.mjs?v=20261213-range';
import {installProjects} from './project-tools.mjs?v=20261213-resume';
import {embeddedDocument,installDocumentTabs} from './document-tabs.mjs?v=20261213-range';
import {installDocumentSearch} from './document-search.mjs?v=20261213-range';
import {installPageOperations} from './page-operations.mjs?v=20261213-range';
import {installShortcuts} from './keyboard-shortcuts.mjs?v=20261213-range';
import {validateFreeLayout} from './free-layout-core.mjs?v=20261213-range';

pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.mjs',import.meta.url).href;
const $=id=>document.getElementById(id);
const embedded=embeddedDocument();
if(embedded)document.body.classList.add('document-embedded');
let documentTabs;
let pages=[],sources=new Map(),selected=new Set(),history=[],future=[],results=[],busy=false,stopping=false,renderTask=null,passwordResolve=null,dragId=null,serial=0,toastTimer;
const thumbnailUrls=new Set();
let pageTools,annotationTools,ocrTools,impositionTools,workflowTools,proofTools,freeLayoutTools,autosaveTools,projectTools,searchTools,operationTools,compareTools,templateTools,taskTools,hubTools;
const productTools=installProductShell();
let annotationCache=new Map();const annotationTasks=new Set();
const sourceDisposals=new Set();
const MAX_INPUT=150*1024*1024,MAX_PAGES=500,MAX_IMAGES=256*1024*1024;
const bytes=n=>n>=1048576?`${(n/1048576).toFixed(1)} MB`:`${Math.max(1,Math.round(n/1024))} KB`;
// Preview the typed range everywhere, without changing history or the saved selection.
let previewIds = null;
const pendingPageCount = () => previewIds?.size ?? null;
const activeSelection = () => previewIds ?? selected;
const chosen = () => pages.filter(page => activeSelection().has(page.id));
const filename=()=>($('output-name').value.trim().replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')||'整理後的文件').slice(0,100);
function status(message,error=false){if(error)productTools.recordIssue('OPERATION_FAILED');$('status').textContent=message;$('status').hidden=!message;$('status').classList.toggle('error',error);}
function imageStatus(message,error=false){status(message,error);$('status').hidden=true;$('image-status').textContent=message;$('image-status').hidden=!message;$('image-status').classList.toggle('error',error);}
function showImageResults(){ taskTools?.placeResults();$('return-results').hidden=true;$('image-results').hidden=false;$('image-results').scrollIntoView({block:'start',behavior:'instant'});$('image-results-title').focus({preventScroll:true}); }
function toast(message){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,4500);}
function setBusy(value){busy=value;updateControls();}
function updateControls(selectionOnly=false){
  $('file-input').disabled=busy;$('dropzone').setAttribute('aria-disabled',String(busy));$('settings-fields').disabled=busy;$('max-edge').disabled=busy;$('editor-controls').disabled=busy;$('output-name').disabled=busy;
  $('reset').disabled=busy||!sources.size&&!freeLayoutTools?.isCreated();$('undo').disabled=busy||!history.length;if($('redo'))$('redo').disabled=busy||!future.length;
  $('export-pdf').disabled=$('convert').disabled=busy||!chosen().length;$('download-all').disabled=busy||!results.length;
  if(!selectionOnly)for(const control of $('page-grid').querySelectorAll('button,input'))control.disabled=busy||control.dataset.edge==='true';
  const count = activeSelection().size;
  const editing = previewIds !== null;
  $('delete-selected').disabled=$('move-selected').disabled=$('rotate-selected').disabled=busy||editing||!count;
  $('page-count').textContent=String(pages.length);$('selection-summary').textContent=pages.length?`${sources.size} 份來源 · 共 ${pages.length} 頁 · ${editing?'預選':'已選取'} ${count} 頁`:'加入 PDF 後，可拖曳頁面調整順序。';
  $('move-position').max=String(Math.max(1,pages.length-chosen().length+1));$('empty').hidden=pages.length>0;$('editor-controls').hidden=!pages.length;
  documentTabs?.refresh();
  $('image-import-fields').disabled=busy;
  pageTools?.refresh();ocrTools?.refresh();impositionTools?.refresh();workflowTools?.refresh();
  freeLayoutTools?.refresh();operationTools?.refresh();taskTools?.refresh();
  if(!selectionOnly){
    autosaveTools?.changed();projectTools?.refresh();searchTools?.refresh();
    compareTools?.refresh();templateTools?.refresh();productTools.refresh();
  }
  hubTools?.refresh();
}
function clearResults(){ $('previous-images').hidden=true;if($('return-results'))$('return-results').hidden=true;$('image-changed').hidden=true;for(const result of results){URL.revokeObjectURL(result.url);URL.revokeObjectURL(result.thumbnail);}results=[];$('gallery').replaceChildren();$('image-results').hidden=true;$('result-count').textContent='0';$('result-subtitle').textContent='';$('image-status').hidden=true;$('image-safe-retry').hidden=true;pageTools?.invalidateEstimate();}
function snapshot(){
  // Record the visible selection so undo and redo preserve the user's page choice.
  if(previewIds?.size)selected=new Set(previewIds);
  future=[];
  history.push({pages:[...pages],selected:new Set(selected)});
  if(history.length>30)history.shift();
}
function collectWorkspaceResources(){
  const live=new Set(),liveSources=new Set();
  for(const records of [pages,...history.map(state=>state.pages),...future.map(state=>state.pages),freeLayoutTools?.retainedRecords()||[]])for(const page of records){live.add(page.thumbnail);liveSources.add(page.sourceId);}
  for(const url of thumbnailUrls)if(!live.has(url)){URL.revokeObjectURL(url);thumbnailUrls.delete(url);}
  // A removed page remains restorable until its last undo snapshot expires.
  // Drop unreachable documents from the quota and terminate their PDF workers.
  for(const [id,source] of sources)if(!liveSources.has(id)){
    sources.delete(id);const disposal=source.task.destroy().catch(()=>{});
    sourceDisposals.add(disposal);void disposal.finally(()=>sourceDisposals.delete(disposal));
  }
}
function changed(){clearResults();resetRange();collectWorkspaceResources();drawSources();drawPages();}
function button(text,label,handler,className='secondary'){const b=document.createElement('button');b.type='button';b.textContent=text;b.className=className;b.setAttribute('aria-label',label);b.addEventListener('click',handler);return b;}
function drawSources(){
  $('source-list').replaceChildren();for(const source of sources.values()){const row=document.createElement('div');row.className='source-row';const mark=document.createElement('span');mark.className='source-mark';mark.style.setProperty('--source-color',source.color);mark.textContent=String(source.ordinal);const name=document.createElement('span');name.textContent=source.name;name.title=source.name;const count=document.createElement('small');count.textContent=`${source.count} 頁`;row.append(mark,name,count);$('source-list').append(row);}
}
function drawPages(focusId){
  const fragment=document.createDocumentFragment();
  pages.forEach((page,index)=>{
    const source=sources.get(page.sourceId),card=document.createElement('article');card.className='page-card';card.dataset.id=page.id;card.classList.toggle('selected',selected.has(page.id));card.draggable=true;card.style.setProperty('--source-color',source.color);
    const top=document.createElement('div');top.className='page-card-top';const label=document.createElement('label');const check=document.createElement('input');check.type='checkbox';check.checked=selected.has(page.id);check.setAttribute('aria-label',`選取第 ${index+1} 頁`);check.onchange=()=>{if(busy)return;const previewing=previewIds!==null;
      if(previewing)selected=previewIds;
      resetRange();
      check.checked?selected.add(page.id):selected.delete(page.id);
      clearResults();
      if(previewing)syncChecks(selected);
      else card.classList.toggle('selected',check.checked);
      updateControls();};label.append(check,document.createTextNode(`第 ${index+1} 頁`));const handle=document.createElement('span');handle.textContent='⠿';handle.className='drag-handle';handle.title='拖曳此頁調整順序';top.append(label,handle);
    const preview=button('',`編輯第 ${index+1} 頁`,()=>document.body.dataset.workflow==='edit'?annotationTools.openTool(page,index,'native'):pageTools.openEditor(page,index),'page-thumb');const img=document.createElement('img');img.src=page.thumbnail;img.alt=`${source.name} 原第 ${page.index+1} 頁`;img.loading='lazy';img.draggable=false;preview.append(img);
    const origin=document.createElement('p');origin.className='page-origin';origin.textContent=`${source.ordinal}. ${source.name}`;origin.title=source.name;const meta=document.createElement('p');meta.className='page-origin';meta.textContent=`原第 ${page.index+1} 頁${page.rotation?' · 已旋轉 '+page.rotation+'°':''}${page.crop?' · 已裁切':''}`;
    const actions=document.createElement('div');actions.className='page-actions';const up=button('上移',`上移第 ${index+1} 頁`,()=>moveOne(page.id,index-1));up.dataset.edge=String(index===0);const down=button('下移',`下移第 ${index+1} 頁`,()=>moveOne(page.id,index+1));down.dataset.edge=String(index===pages.length-1);const remove=button('移除',`移除第 ${index+1} 頁`,()=>removePages([page.id]),'secondary danger');actions.append(up,down,remove);const edits=document.createElement('div');edits.className='page-actions page-edit-actions';edits.append(button('旋轉',`旋轉第 ${index+1} 頁`,()=>rotatePages([page])),button('框選／裁切',`框選第 ${index+1} 頁`,()=>pageTools.openEditor(page,index)));edits.append(button('原文編輯',`編輯第 ${index+1} 頁原文`,()=>annotationTools.openTool(page,index,'native')));edits.append(button('標記／替換',`標記第 ${index+1} 頁`,()=>annotationTools.open(page,index)));if(page.annotations?.length)meta.textContent+=' · '+page.annotations.length+' 個標記';if(page.ocr)meta.textContent+=' · 已擷取文字';card.append(top,preview,origin,meta,actions,edits);
    card.addEventListener('dragstart',event=>{if(busy||event.target.closest('input')){event.preventDefault();return;}dragId=page.id;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',page.id);card.classList.add('dragging');});
    card.addEventListener('dragover',event=>{if(!dragId||busy)return;event.preventDefault();event.dataTransfer.dropEffect='move';card.classList.add('drop-target');});
    card.addEventListener('dragleave',()=>card.classList.remove('drop-target'));
    card.addEventListener('drop',event=>{if(!dragId||busy)return;event.preventDefault();event.stopPropagation();const from=pages.findIndex(p=>p.id===dragId),to=pages.findIndex(p=>p.id===page.id);if(from!==to)moveOne(dragId,to);dragId=null;});
    card.addEventListener('dragend',()=>{dragId=null;for(const c of $('page-grid').children)c.classList.remove('dragging','drop-target');});fragment.append(card);
  });
  $('page-grid').replaceChildren(fragment);updateControls();if(focusId){const card=[...$('page-grid').children].find(c=>c.dataset.id===focusId);card?.querySelector('button')?.focus();}
}
function moveOne(id,index){if(busy||index<0||index>=pages.length)return;snapshot();pages=movePages(pages,[id],index+1);changed();status(`已移至第 ${index+1} 頁。`);}
function removePages(ids){if(busy)return;const set=new Set(ids);if(!set.size)return;
  if(set.size===pages.length&&!confirm(`移除工作區「${workspaceName()}」的全部 ${pages.length} 頁？\n重新整理後將無法復原。原始檔案不會被刪除。`))return;
  snapshot();pages=pages.filter(p=>!set.has(p.id));for(const id of set)selected.delete(id);changed();status(`已移除 ${set.size} 頁，可按「復原操作」還原。`);}
function askPassword(name,incorrect){$('password-message').textContent=`${name}：${incorrect?'密碼不正確，請再試一次。':'請輸入開啟文件的密碼。'}`;$('password').value='';$('password-dialog').showModal();$('password').focus();return new Promise(resolve=>passwordResolve=resolve);}
function finishPassword(value){const resolve=passwordResolve;passwordResolve=null;$('password').value='';$('password-dialog').close();resolve?.(value);}
$('password-form').addEventListener('submit',event=>{event.preventDefault();finishPassword($('password').value);});
$('password-cancel').addEventListener('click',()=>finishPassword(null));$('password-dialog').addEventListener('cancel',event=>{event.preventDefault();finishPassword(null);});
function getSourcePage(source,index){
  // PDF.js 5.4.624 shares its page-count mapper across documents. Restore the
  // active document's count before lookup when PDFs of different sizes coexist.
  pdfjs.PagesMapper.instance.pagesNumber=source.pdf.numPages;
  return source.pdf.getPage(index+1);
}
async function createEditedSource(source,index,edit,signal){
  signal?.throwIfAborted();const data=await assemblePdf([{...edit,sourceId:source.id,index,rotation:0,crop:null,ocr:null}],new Map([[source.id,source]]),'頁面標記',{signal});signal?.throwIfAborted();
  const task=pdfjs.getDocument({data,cMapUrl:new URL('./vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL('./vendor/pdfjs/standard_fonts/',import.meta.url).href,wasmUrl:new URL('./vendor/pdfjs/wasm/',import.meta.url).href,isEvalSupported:false});annotationTasks.add(task);
  let released=false;const abort=()=>{void task.destroy().catch(()=>{});},release=async()=>{if(released)return;released=true;signal?.removeEventListener('abort',abort);annotationTasks.delete(task);await task.destroy();};signal?.addEventListener('abort',abort,{once:true});
  try{const pdf=await task.promise;signal?.throwIfAborted();return{pdf,task,release};}catch(error){await release().catch(()=>{});throw error;}
}
async function editedSource(source,index,edit,{transient=false,signal}={}){
  if(edit.annotations?.length){
    if(transient){const prepared=await createEditedSource(source,index,edit,signal);return{source:prepared,index:0,release:prepared.release};}
    let cached=annotationCache.get(edit.annotations);
    if(!cached){cached=createEditedSource(source,index,edit);annotationCache.set(edit.annotations,cached);cached.catch(()=>annotationCache.delete(edit.annotations));if(annotationCache.size>8){const [key,old]=annotationCache.entries().next().value;annotationCache.delete(key);void old.then(s=>s.release()).catch(()=>{});}}
    return{source:await cached,index:0};
  }
  return{source,index};
}
const nativeAnnotations=new WeakMap();
async function getTextPage(source,record){
  if(!record.annotations?.some(m=>m.type==='native'))return getSourcePage(source,record.index);
  let marks=nativeAnnotations.get(record.annotations);if(!marks){marks=record.annotations.filter(m=>m.type==='native');nativeAnnotations.set(record.annotations,marks);}
  const prepared=await editedSource(source,record.index,{...record,annotations:marks});return getSourcePage(prepared.source,prepared.index);
}
async function inspectNativeText(source,index){const {inspectNativeText}=await import('./native-text-analysis.mjs?v=20261213-range');return inspectNativeText(source.doc.getPage(index),await getSourcePage(source,index));}
async function renderBlob(source,index,dpi,type='png',thumbnail=false,edit={},options={}){
  const signal=options.signal;signal?.throwIfAborted();const prepared=await editedSource(source,index,edit,options);({source,index}=prepared);
  let page,canvas,localRender;const abort=()=>localRender?.cancel();signal?.addEventListener('abort',abort,{once:true});
  try{
    page=await getSourcePage(source,index);signal?.throwIfAborted();const rotation=(page.rotate+(edit.rotation||0))%360,base=page.getViewport({scale:1,rotation}),region=viewportCrop(base,edit.crop);
    let scale=thumbnail?Math.min(1,360/Math.max(region.width,region.height)):dpi/72;if(options.maxEdge>0)scale=Math.min(scale,options.maxEdge/Math.max(region.width,region.height));
    const viewport=page.getViewport({scale,rotation,offsetX:-region.x*scale,offsetY:-region.y*scale});canvas=document.createElement('canvas');const ceiling=options.maxEdge||Infinity,{width,height}=dimensions(Math.min(ceiling,region.width*scale),Math.min(ceiling,region.height*scale));canvas.width=width;canvas.height=height;
    localRender=page.render({canvasContext:pdfCanvasContext(canvas,{alpha:false}),viewport,background:'#fff'});renderTask=localRender;await localRender.promise;signal?.throwIfAborted();if(renderTask===localRender)renderTask=null;
    const raw=await canvasBlob(canvas,type==='png'?'image/png':'image/jpeg',options.quality??.95),effectiveDpi=Math.max(1,Math.round(scale*72)),blob=thumbnail?raw:await withDensity(raw,effectiveDpi,type);signal?.throwIfAborted();return{blob,width,height,dpi:effectiveDpi};
  }finally{signal?.removeEventListener('abort',abort);if(renderTask===localRender)renderTask=null;if(canvas)canvas.width=canvas.height=0;page?.cleanup();await prepared.release?.();}
}
async function pageViewport(source,edit){const page=await getSourcePage(source,edit.index),rotation=(page.rotate+(edit.rotation||0))%360,base=page.getViewport({scale:1,rotation}),region=viewportCrop(base,edit.crop);const view=page.getViewport({scale:1,rotation,offsetX:-region.x,offsetY:-region.y});view.width=region.width;view.height=region.height;return view;}
function updateRecords(edits){const replacements=new Map(edits.map(p=>[p.id,p]));snapshot();pages=pages.map(p=>replacements.get(p.id)||p);changed();}
function canvasBlob(canvas,type='image/png',quality=.95){return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('圖片太大，請降低解析度。')),type,quality));}
async function commitEdits(edits,{signal,onProgress}={}){
  setBusy(true);const replacements=new Map(),created=[];
  try{for(const [index,edit]of edits.entries()){signal?.throwIfAborted();onProgress?.(index+1,edits.length);const source=sources.get(edit.sourceId);const {blob}=await renderBlob(source,edit.index,72,'jpeg',true,edit);const thumbnail=URL.createObjectURL(blob);created.push(thumbnail);replacements.set(edit.id,{...edit,thumbnail});signal?.throwIfAborted();await new Promise(resolve=>setTimeout(resolve,0));}
    signal?.throwIfAborted();snapshot();for(const url of created)thumbnailUrls.add(url);pages=pages.map(page=>replacements.get(page.id)||page);changed();status(`已更新 ${edits.length} 頁，PDF 與圖片皆會套用新設定。`);
  }catch(error){for(const url of created)URL.revokeObjectURL(url);throw error;}finally{setBusy(false);}
}
async function rotatePages(items){if(busy||!items.length)return;try{await commitEdits(items.map(page=>({...page,rotation:((page.rotation||0)+90)%360})));}catch(error){status(`旋轉失敗：${error.message}`,true);}}
$('rotate-selected').onclick=()=>rotatePages(chosen());
async function addFiles(files,{replaceId,insertAt}={}){
  if(busy){toast('請等待目前的處理完成。');return;}if(typeof files!=='function'){files=Array.from(files);if(!files.length)return;}setBusy(true);const errors=[];let added=0;
  try{files=Array.from(typeof files==='function'?await files():files);for(const file of files){let task,pdf,source,committed=false,password='',cancelled=false;const thumbnails=[];
    try{
      const isImage=/\.(png|jpe?g)$/i.test(file.name)||['image/png','image/jpeg'].includes(file.type);
      if(!isImage&&!/\.pdf$/i.test(file.name)&&file.type!=='application/pdf')throw new Error('請加入 PDF、JPG 或 PNG 檔案');
      const total=[...sources.values()].reduce((sum,s)=>sum+s.size,0);if(file.size>100*1024*1024||total+file.size>MAX_INPUT)throw new Error('單檔上限 100 MB，工作區來源總計上限 150 MB');
      status(`正在加入 ${file.name}…`);const original=isImage?await imageToPdf(file,{mode:$('image-page-size').value,landscape:$('image-orientation').value==='landscape',margin:Number($('image-margin').value)}):new Uint8Array(await file.arrayBuffer());
      if(total+Math.max(file.size,original.length)>MAX_INPUT)throw new Error('圖片轉換後超過工作區 150 MB 上限，請縮小圖片或分批處理');
      task=pdfjs.getDocument({data:original.slice(),cMapUrl:new URL('./vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL('./vendor/pdfjs/standard_fonts/',import.meta.url).href,wasmUrl:new URL('./vendor/pdfjs/wasm/',import.meta.url).href,isEvalSupported:false});
      task.onPassword=(callback,reason)=>{askPassword(file.name,reason===pdfjs.PasswordResponses.INCORRECT_PASSWORD).then(value=>{if(value===null){cancelled=true;void task.destroy();}else{password=value;callback(value);}});};
      pdf=await task.promise;if(pdf.numPages>MAX_PAGES)throw Error('單份來源 PDF 最多 500 頁，請先拆分文件。');if(pages.length+(replaceId?0:pdf.numPages)>MAX_PAGES)throw new Error('工作區最多 500 頁，請分批處理');
      const doc=await PDFDocument.load(original,{password,updateMetadata:false});password='';
      if(doc.getPageCount()!==pdf.numPages)throw new Error('文件頁數解析不一致，請先重新儲存這份 PDF');
      const form=doc.getForm();if(form.getFields().length)form.flatten({updateFieldAppearances:false});
      const ordinal=++serial;source={id:`s${ordinal}`,ordinal,name:file.name,size:Math.max(file.size,original.length),count:pdf.numPages,doc,pdf,task,color:['#2955df','#0b887c','#a04cab','#bd6b15'][((ordinal-1)%4)]};
      const replacement=replaceId?await operationTools.chooseReplacement(source):null;if(replaceId&&replacement===null){cancelled=true;throw Error('已取消替換');}
      const indices=replaceId?[replacement]:Array.from({length:pdf.numPages},(_,i)=>i);
      const newPages=[];for(const index of indices){status(`正在建立 ${file.name} 的縮圖（${index+1} / ${pdf.numPages}）…`);const {blob}=await renderBlob(source,index,72,'jpeg',true);const thumbnail=URL.createObjectURL(blob);thumbnails.push(thumbnail);thumbnailUrls.add(thumbnail);newPages.push({id:replaceId||`${source.id}-p${index}`,sourceId:source.id,index,thumbnail});}
      if(replaceId||insertAt!==undefined)snapshot();else{history=[];future=[];}
      sources.set(source.id,source);if(replaceId){const index=pages.findIndex(p=>p.id===replaceId);if(index<0)throw Error('找不到要替換的頁面');pages=pages.map((page,i)=>i===index?newPages[0]:page);}else if(insertAt!==undefined)pages=[...pages.slice(0,insertAt),...newPages,...pages.slice(insertAt)];else pages.push(...newPages);for(const page of newPages)selected.add(page.id);committed=true;
      // Invalid files and cancelled password/replacement prompts leave the gallery usable.
      if(!added){clearResults();workflowTools?.restoreCap();}
      added++;resetRange();collectWorkspaceResources();drawSources();drawPages();
    }catch(error){errors.push(`${file.name}：${cancelled?'已取消加入':error.name==='InvalidPDFException'?'無法讀取 PDF，檔案可能已損毀。請重新選擇檔案。':error.message||'無法讀取這份文件'}`);}
    finally{password='';if(!committed){for(const url of thumbnails){URL.revokeObjectURL(url);thumbnailUrls.delete(url);}await task?.destroy().catch(()=>{});}}
  }
  status(`已加入 ${added} 份檔案，共 ${pages.length} 頁。${errors.length?'\n'+errors.join('\n'):'可調整頁序，或直接選擇輸出方式。'}`,errors.length>0);
  }catch(error){status(`加入失敗：${error.message}。工作區仍保留。`,true);}finally{$('file-input').value='';setBusy(false);}
}
$('file-input').addEventListener('change',event=>addFiles(event.target.files));
$('dropzone').addEventListener('keydown',event=>{if((event.key==='Enter'||event.key===' ')&&!busy){event.preventDefault();$('file-input').click();}});
window.addEventListener('dragover',event=>{event.preventDefault();if(!dragId&&!busy)$('dropzone').classList.add('dragging');});
window.addEventListener('dragleave',event=>{if(!event.relatedTarget)$('dropzone').classList.remove('dragging');});
window.addEventListener('drop',event=>{event.preventDefault();$('dropzone').classList.remove('dragging');if(event.dataTransfer?.files.length)documentTabs?.drop([...event.dataTransfer.files]);});
$('select-all').onclick=()=>{resetRange();selected=new Set(pages.map(p=>p.id));clearResults();drawPages();};$('select-none').onclick=()=>{resetRange();selected.clear();clearResults();drawPages();};
const rangeInput=$('pages');
rangeInput.closest('.range-picker').insertAdjacentHTML('afterend',
  '<button type="button" id="cancel-range" class="secondary" hidden>取消選頁</button><p id="range-notice" role="status"></p>');
rangeInput.setAttribute('aria-describedby','range-notice');
rangeInput.enterKeyHint='done';
const cancelRange=$('cancel-range'), rangeNotice=$('range-notice');
let appliedText = '';
function syncChecks(ids){
  // Keep thumbnail nodes, keyboard focus and scroll position intact while typing.
  for(const card of $('page-grid').children){
    const checked=ids.has(card.dataset.id);
    if(card.classList.contains('selected')===checked)continue;
    card.classList.toggle('selected',checked);
    card.querySelector('input').checked=checked;
  }
}
function resetRange(value=''){
  previewIds=null;
  appliedText=rangeInput.value=value;
  rangeInput.removeAttribute('aria-invalid');
  rangeNotice.textContent='';
  rangeNotice.classList.remove('error');
  cancelRange.hidden=true;
  $('previous-images').hidden=!results.length || (results.length===selected.size && results.every(r=>selected.has(r.record.id)));
}
function readRange(){
  return new Set(parsePages(rangeInput.value,pages.length).map(i=>pages[i-1].id));
}
function rangeError(error){
  rangeInput.setAttribute('aria-invalid','true');
  rangeNotice.classList.add('error');
  rangeNotice.textContent=error.message;
}
function applyRange(){
  if(busy)return;
  let ids;
  try{ids=readRange();}
  catch(error){rangeError(error);rangeInput.focus();return;}
  if(ids.size!==selected.size||[...ids].some(id=>!selected.has(id)))clearResults();
  selected=ids;
  resetRange(rangeInput.value);
  syncChecks(selected);
  updateControls();
  status('已選取 '+ids.size+' 頁。');
}
function cancelPreview(){
  resetRange(appliedText);
  syncChecks(selected);
  pageTools.invalidateEstimate();
  updateControls(true);
  rangeInput.focus({preventScroll:true});
}
rangeInput.oninput=()=>{
  if(busy)return;
  rangeInput.removeAttribute('aria-invalid');
  rangeNotice.classList.remove('error');
  cancelRange.hidden=false;
  if($('status').textContent==='已選取 '+selected.size+' 頁。')status('');
  try{
    previewIds=readRange();
    rangeNotice.textContent='預選 '+previewIds.size+' 頁，可直接輸出。要整理頁面，請按「套用」或 Enter。';
  }catch(error){
    previewIds=new Set();
    rangeError(error);
  }
  syncChecks(previewIds);
  $('previous-images').hidden=!results.length;
  pageTools.invalidateEstimate();
  updateControls(true);
};
rangeInput.onkeydown=event=>{
  if(event.isComposing||busy)return;
  if(event.key==='Enter'){event.preventDefault();applyRange();}
  if(event.key==='Escape'&&previewIds){event.preventDefault();cancelPreview();}
};
cancelRange.onclick=cancelPreview;
$('apply-range').onclick=applyRange;
$('move-selected').onclick=()=>{try{const next=movePages(pages,selected,Number($('move-position').value));snapshot();pages=next;changed();status(`已移動 ${selected.size} 頁，兩種輸出都會使用新順序。`);}catch(error){status(error.message,true);}};
$('delete-selected').onclick=()=>removePages(selected);
$('undo').insertAdjacentHTML('afterend','<button id="redo" class="secondary" disabled title="Ctrl+Shift+Z / Ctrl+Y">重做操作</button>');
function undo(){if(busy||!history.length)return;future.push({pages:[...pages],selected:new Set(selected)});const previous=history.pop();pages=previous.pages;selected=previous.selected;changed();status('已復原上一次頁面操作。');}
function redo(){if(busy||!future.length)return;history.push({pages:[...pages],selected:new Set(selected)});const next=future.pop();pages=next.pages;selected=next.selected;changed();status('已重做頁面操作。');}
$('undo').onclick=undo;$('redo').onclick=redo;
function duplicatePages(){if(busy||!chosen().length)return;if(pages.length+chosen().length>MAX_PAGES){status('工作區最多 500 頁。',true);return;}snapshot();const copies=[];pages=pages.flatMap(page=>{if(!selected.has(page.id))return[page];const copy={...structuredClone(page),id:crypto.randomUUID()};copies.push(copy.id);return[page,copy];});selected=new Set(copies);changed();status(`已複製 ${copies.length} 頁，可復原。`);}

async function releaseWorkspace(){freeLayoutTools?.clear();clearResults();for(const url of thumbnailUrls)URL.revokeObjectURL(url);thumbnailUrls.clear();await Promise.all([...sourceDisposals,...[...sources.values()].map(s=>s.task.destroy().catch(()=>{}))]);await Promise.all([...annotationTasks].map(t=>t.destroy().catch(()=>{})));annotationTasks.clear();annotationCache=new Map();pages=[];selected.clear();sources.clear();history=[];future=[];serial=0;resetRange();drawSources();drawPages();workflowTools?.clear();}
function workspaceName(){const name=projectTools.name();return name==='原有工作區'||name==='未命名工作區'?sources.values().next().value?.name||name:name;}
$('reset').onclick=async()=>{
  if(busy||!confirm(`清空工作區「${workspaceName()}」？\n將移除 ${pages.length} 頁、A4 排版、復原紀錄和本機草稿。清空後無法復原，建議先下載專案備份。`))return;
  setBusy(true);await releaseWorkspace();const cleared=await autosaveTools?.clear();status(cleared===false?'已清空畫面，但本機草稿尚未刪除，請在自動儲存區重試。':'已清空工作區與本機草稿。',cleared===false);setBusy(false);};
function download(blob,name){
  // WebKit may treat an iframe's blob link as frame navigation instead of a download.
  if(embedded){embedded.host.download(blob,name);return;}
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
// Only exports driven by the checked pages confirm a pending range. Custom splits,
// independent A4 layouts and downloads of old images leave it cancellable.
function markSelectionExported(records){
  workflowTools.markExported(records);
  if(!previewIds?.size)return;
  selected=previewIds;
  resetRange(rangeInput.value);
  updateControls();
}
$('export-pdf').onclick=async()=>{if(busy||!chosen().length)return;setBusy(true);status('正在合併選取的頁面…');try{await new Promise(resolve=>setTimeout(resolve,30));const records=[...chosen()],data=await assemblePdf(records,sources,filename());download(new Blob([data],{type:'application/pdf'}),`${filename()}.pdf`);markSelectionExported(records);status(`已輸出 ${chosen().length} 頁的新 PDF，請查看瀏覽器的下載項目。`);}catch(error){status(`PDF 輸出失敗：${error.message}。工作區已保留，可重試。`,true);}finally{setBusy(false);}};

function showImage(url,title){$('preview-image').src=url;$('preview-title').textContent=title;if(!$('preview-dialog').open)$('preview-dialog').showModal();}
let previewUrl=null;
$('preview-close').onclick=()=>$('preview-dialog').close();$('preview-dialog').addEventListener('close',()=>{$('preview-image').removeAttribute('src');if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;});
async function pngForClipboard(result){if(result.type==='png')return result.blob;const bitmap=await createImageBitmap(result.blob),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;try{canvas.getContext('2d').drawImage(bitmap,0,0);return await withDensity(await canvasBlob(canvas),result.dpi,'png');}finally{bitmap.close();canvas.width=canvas.height=0;}}
async function copyImage(result,control){if(!window.isSecureContext||!navigator.clipboard?.write||!window.ClipboardItem){showImage(result.url,`第 ${result.position} 頁圖片`);toast('請在圖片上按右鍵或長按，選擇複製或儲存。');return;}control.disabled=true;try{await navigator.clipboard.write([new ClipboardItem({'image/png':pngForClipboard(result)})]);workflowTools?.markExported([result.record]);toast(`已複製第 ${result.position} 頁，可直接貼上。`);imageStatus(`已複製第 ${result.position} 頁圖片 · ${result.width} × ${result.height} px，可貼到 Word、簡報或聊天視窗。`);}catch{showImage(result.url,`第 ${result.position} 頁圖片`);toast('無法存取剪貼簿，請在圖片上按右鍵或長按複製。');}finally{control.disabled=false;}}
function appendResult(result){const card=document.createElement('article');card.className='card';const stage=button('',`放大第 ${result.position} 頁圖片`,()=>showImage(result.url,`第 ${result.position} 頁 · ${result.width} × ${result.height} px`),'image-stage');const img=document.createElement('img');img.src=result.thumbnail;img.alt=`第 ${result.position} 頁輸出圖片`;img.loading='lazy';stage.append(img);const body=document.createElement('div');body.className='card-body';const title=document.createElement('strong');title.textContent=`第 ${result.position} 頁 · ${result.type==='png'?'PNG':'JPG'}`;const meta=document.createElement('p');meta.className='card-meta';meta.textContent=`${result.width} × ${result.height} px · ${result.dpi} DPI · ${bytes(result.blob.size)}`;const actions=document.createElement('div');actions.className='card-actions';const copy=button('複製圖片',`複製第 ${result.position} 頁圖片`,()=>copyImage(result,copy),'copy');actions.append(copy,button('下載',`下載第 ${result.position} 頁圖片`,()=>{download(result.blob,result.name);workflowTools?.markExported([result.record]);imageStatus(`已交給瀏覽器下載：${result.name}。請查看瀏覽器下載清單。`);}));body.append(title,meta,actions);card.append(stage,body);$('gallery').append(card);$('result-count').textContent=String(results.length);}
$('convert').onclick=async()=>{
  if(busy)return;
  if(previewIds && !previewIds.size){rangeInput.focus();rangeInput.scrollIntoView({block:'center'});return;}
  // Validate output options before retiring the previous batch.
  if(!chosen().length)return;let options;try{options=pageTools.imageOptions();}catch(error){imageStatus(error.message,true);showImageResults();return;}if(previewIds)applyRange();
  const chosenPages=chosen(),dpi=Number($('dpi').value),type=$('format').value;clearResults();setBusy(true);stopping=false;showImageResults();imageStatus(`正在產生圖片，共 ${chosenPages.length} 頁 · ${dpi} DPI。完成後可在這裡複製或下載。`);$('cancel').hidden=false;$('progress').hidden=false;$('progress').max=chosenPages.length;$('progress').value=0;let total=0;
  try{for(const page of chosenPages){if(stopping)break;const position=pages.indexOf(page)+1;imageStatus(`正在轉換第 ${position} 頁（${results.length+1} / ${chosenPages.length}）…`);const rendered=await renderBlob(sources.get(page.sourceId),page.index,dpi,type,false,page,options);if(stopping)break;if(total+rendered.blob.size>MAX_IMAGES)throw new Error('本次圖片超過 256 MB，請分批選取頁面轉換');const result={...rendered,record:page,position,type,get name(){return `${filename()}_p${String(position).padStart(3,'0')}_${rendered.dpi}dpi.${type==='png'?'png':'jpg'}`;},url:URL.createObjectURL(rendered.blob),thumbnail:URL.createObjectURL(await (await fetch(page.thumbnail)).blob())};results.push(result);total+=result.blob.size;appendResult(result);$('progress').value=results.length;await new Promise(resolve=>setTimeout(resolve,0));}imageStatus(stopping?`已停止，保留 ${results.length} 張已完成圖片。`:`完成！${results.length} 張圖片可複製或下載。`);}
  catch(error){imageStatus(stopping?`已停止，保留 ${results.length} 張已完成圖片。`:`轉換中斷：${error.message.replace(/。$/,'')}。${results.length?'已完成圖片仍可下載。':'尚未產生圖片，請調整設定後重試。'}`,!stopping);$('image-safe-retry').hidden=stopping||!/安全範圍|圖片太大/.test(error.message);}
  finally{$('cancel').hidden=true;$('cancel').disabled=false;$('progress').hidden=true;$('result-subtitle').textContent=`${results.length} 張 · ${type==='png'?'PNG':'JPG'} · 共 ${bytes(total)}${options.maxEdge?' · 長邊 ≤ '+options.maxEdge+' px':''}`;setBusy(false);if(results.length)showImageResults();}
};
$('cancel').onclick=()=>{stopping=true;$('cancel').disabled=true;renderTask?.cancel();imageStatus('正在停止轉換…');};
$('image-safe-retry').onclick=()=>{if(!busy){workflowTools.temporaryCap();$('convert').click();}};
$('dpi').onchange=()=>pageTools?.refresh();
for(const id of ['dpi','format','jpeg-quality','max-edge']) {
  $(id).addEventListener('input',()=>{
    if($('image-results').hidden || !$('cancel').hidden)return;
    clearResults();
    $('image-changed').hidden=false;
    $('download-all').disabled=true;
    hubTools?.refresh();
  });
}
$('download-all').onclick=async()=>{if(busy||!results.length)return;setBusy(true);imageStatus('正在打包圖片…');try{await new Promise(resolve=>setTimeout(resolve,30));const entries={};for(const result of results)entries[result.name]=new Uint8Array(await result.blob.arrayBuffer());download(new Blob([zipSync(entries,{level:0})],{type:'application/zip'}),`${filename()}_images.zip`);workflowTools?.markExported(results.map(result=>result.record));imageStatus(`已打包 ${results.length} 張圖片。請到瀏覽器下載清單查看 ${filename()}_images.zip。`);}catch{imageStatus('圖片打包失敗，請逐張下載或分批轉換。',true);}finally{setBusy(false);}};

// The optional browser tool shares selection and output settings with the UI.
if(document.modelContext?.registerTool){const lifecycle=new AbortController();window.addEventListener('pagehide',()=>lifecycle.abort(),{once:true});try{Promise.resolve(document.modelContext.registerTool({name:'configure_pdf_image_output',title:'選取頁面與設定圖片輸出',description:'Select current workspace page numbers and configure image resolution and format. Does not start conversion or download.',inputSchema:{type:'object',properties:{dpi:{type:'integer',enum:[150,300,450,600]},format:{type:'string',enum:['png','jpeg']},pages:{type:'string'}},required:['dpi','format','pages'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:false},execute(input){if(busy)throw new Error('正在處理檔案。');if(!input||![150,300,450,600].includes(input.dpi)||!['png','jpeg'].includes(input.format)||typeof input.pages!=='string')throw new Error('無效設定。');const indices=parsePages(input.pages,pages.length);selected=new Set(indices.map(i=>pages[i-1].id));$('dpi').value=String(input.dpi);$('format').value=input.format;resetRange(input.pages);$('dpi').onchange();clearResults();drawPages();workflowTools?.savePreferences();return{dpi:input.dpi,format:input.format,selectedPages:indices};}},{signal:lifecycle.signal})).catch(()=>{});}catch{}}
const sharedApi={$,pendingPageCount,embeddedDocument:embedded,temporaryCap:()=>workflowTools.temporaryCap(),getImageCount:()=>results.length,refreshToolHub:()=>hubTools?.refresh(),openMarks:(record,tool)=>annotationTools.openTool(record,pages.indexOf(record),tool),openCrop:record=>pageTools.openEditor(record,pages.indexOf(record)),projects:()=>projectTools,showTask:value=>taskTools.select(value),showAllTools:()=>taskTools?.showAll(),showTextTools:()=>taskTools?.showText(),layoutTemplate:()=>freeLayoutTools.template(),applyLayoutTemplate:(...args)=>freeLayoutTools.applyTemplate(...args),addFiles,duplicatePages,undo,redo,autosave:()=>autosaveTools,validateProject:async value=>{for(const source of value.project.sources){const doc=await PDFDocument.load(await value.documents.get(source.key).arrayBuffer(),{updateMetadata:false});if(doc.getPageCount()!==source.count||doc.isEncrypted)throw Error('專案來源 PDF 不完整或仍有加密。');}},getPages:()=>pages,getSources:()=>sources,getSourcePage,getTextPage,inspectNativeText,cancelRendering:()=>renderTask?.cancel(),recognizeRegion:(record,region)=>ocrTools.recognizeRegion(record,region),chosen,isBusy:()=>busy,setBusy,status,toast,filename,bytes,renderBlob,pageViewport,commitEdits,updateRecords,download,showImage,markSelectionExported,markExported:records=>workflowTools?.markExported(records),previewChosen:()=>proofTools.openChosen(),showProof:options=>proofTools.show(options),needsLeaveWarning:fallback=>autosaveTools?.needsWarning(fallback)??fallback,autosaveChanged:()=>autosaveTools?.changed(),hasLayoutContent:()=>freeLayoutTools?.isCreated()||false,hasLayoutDraft:()=>freeLayoutTools?.hasPending()||false,hasEditorDraft:()=>!!(pageTools?.hasDraft?.()||annotationTools?.hasDraft?.()||ocrTools?.hasDraft?.()),addLayoutPiece:record=>freeLayoutTools.addPiece(record),openFreeLayout:()=>$('free-layout').click(),layoutChanged:()=>{collectWorkspaceResources();drawSources();updateControls();}};
annotationTools=installAnnotations(sharedApi);ocrTools=installOcr(sharedApi);
impositionTools=installImposition(sharedApi);
pageTools=installPageTools(sharedApi);
proofTools=installPdfProof(sharedApi);freeLayoutTools=installFreeLayout(sharedApi);workflowTools=installWorkflow(sharedApi);operationTools=installPageOperations(sharedApi);searchTools=installDocumentSearch(sharedApi);installShortcuts({...sharedApi,annotations:annotationTools,layout:freeLayoutTools,search:searchTools});
compareTools=installCompare(sharedApi);templateTools=installTemplates(sharedApi);
setBusy(true);projectTools=await installProjects({...sharedApi,documentTabs:()=>documentTabs});
taskTools=installTasks({...sharedApi,openCrop:record=>pageTools.openEditor(record,pages.indexOf(record))});

const restoredAssetUrls=new Map();
function captureWorkspace(){
  const layout=freeLayoutTools.capture(), ids=new Set([...pages,...layout.items.filter(i=>i.type==='page').map(i=>i.record)].map(p=>p.sourceId));
  const retained=[...sources.values()].filter(s=>ids.has(s.id));for(const source of retained)source.storageKey??=crypto.randomUUID();
  return {sources:retained,project:{version:1,pages:structuredClone(pages),selected:[...selected],name:$('output-name').value,
    sources:retained.map(s=>({id:s.id,key:s.storageKey,name:s.name,size:s.size,count:s.count,ordinal:s.ordinal})),layout,
    pageOptions:operationTools.capture(),editor:annotationTools.captureDraft()||pageTools.captureDraft()||ocrTools.captureDraft(),receipts:workflowTools.captureReceipts()}};
}
async function serializeSource(source,indices=Array.from({length:source.count},(_,i)=>i)){
  // Copy to a fresh PDF to persist unlocked content without any encryption
  // dictionary or original password from the input wrapper.
  const document=await PDFDocument.create();const copied=await document.copyPages(source.doc,indices);
  for(const page of copied)document.addPage(page);return new Blob([await document.save()],{type:'application/pdf'});
}
async function readStoredSource(saved,blob,loaded){
  const data=new Uint8Array(await blob.arrayBuffer());
  const task=pdfjs.getDocument({data:data.slice(),cMapUrl:new URL('./vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL('./vendor/pdfjs/standard_fonts/',import.meta.url).href,wasmUrl:new URL('./vendor/pdfjs/wasm/',import.meta.url).href,isEvalSupported:false});
  // Saved and copied PDFs are already unlocked.
  task.onPassword=()=>void task.destroy();
  const source={...saved,task};
  loaded.set(saved.id,source);
  source.pdf=await task.promise;
  source.doc=await PDFDocument.load(data,{updateMetadata:false});
  if(source.pdf.numPages!==saved.count||source.doc.getPageCount()!==saved.count)throw Error('來源文件頁數不一致。');
  source.ordinal=Number.isInteger(saved.ordinal)&&saved.ordinal>0?saved.ordinal:loaded.size;
  source.size=Math.max(saved.size||0,data.length);
  source.color=['#2955df','#0b887c','#a04cab','#bd6b15'][(source.ordinal-1)%4];
}

async function copyDocumentPages(){
  const records=chosen();
  setBusy(true);
  try{
    const bySource=new Map();
    for(const record of records){
      if(!bySource.has(record.sourceId))bySource.set(record.sourceId,new Map());
      const indices=bySource.get(record.sourceId);
      if(!indices.has(record.index))indices.set(record.index,indices.size);
    }
    const documents=new Map();
    for(const [id,indices] of bySource){
      const source=sources.get(id);
      documents.set(id,{name:source.name,count:indices.size,blob:await serializeSource(source,[...indices.keys()])});
    }
    const copied=await Promise.all(records.map(async record=>{
      const response=await fetch(record.thumbnail);
      if(!response.ok)throw Error('縮圖無法讀取。');
      return {...structuredClone(record),index:bySource.get(record.sourceId).get(record.index),thumbnail:await response.blob()};
    }));
    return {documents,pages:copied};
  }finally{setBusy(false);}
}

async function pasteDocumentPages(payload){
  if(busy||!payload)return;
  if(pages.length+payload.pages.length>MAX_PAGES){status('貼上後會超過工作區 500 頁上限。',true);return;}
  const total=[...sources.values()].reduce((sum,source)=>sum+source.size,0);
  const extra=[...payload.documents.values()].reduce((sum,source)=>sum+source.blob.size,0);
  if(total+extra>MAX_INPUT){status('貼上後會超過工作區來源 150 MB 上限。',true);return;}
  const last=chosen().at(-1),position=last?pages.indexOf(last)+1:pages.length;
  const loaded=new Map(),ids=new Map(),urls=[];
  setBusy(true);
  let copies;
  try{
    for(const [key,{name,count,blob}] of payload.documents){
      const ordinal=serial+ids.size+1,id=`s${ordinal}`;
      ids.set(key,id);
      await readStoredSource({id,name,count,ordinal},blob,loaded);
    }
    copies=payload.pages.map(record=>{
      const thumbnail=URL.createObjectURL(record.thumbnail);
      urls.push(thumbnail);
      return {...structuredClone(record),id:crypto.randomUUID(),sourceId:ids.get(record.sourceId),thumbnail};
    });
  }catch(error){
    for(const url of urls)URL.revokeObjectURL(url);
    await Promise.all([...loaded.values()].map(source=>source.task.destroy().catch(()=>{})));
    status(`貼上失敗：${error.message}`,true);
  }
  try{
    if(!copies)return;
    snapshot();
    for(const [id,source] of loaded)sources.set(id,source);
    for(const url of urls)thumbnailUrls.add(url);
    serial+=loaded.size;
    pages.splice(position,0,...copies);
    selected=new Set(copies.map(page=>page.id));
    changed();
    status(`已貼上 ${copies.length} 頁，可復原。下載整份文件前，可按「全選」。`);
  }finally{setBusy(false);}
}

async function restoreWorkspace(project,documents,assets){
  if(project.layout.items.length)validateFreeLayout(project.layout);
  const previous={pages,sources,selected,history,future,serial};
  const loaded=new Map(),urls=new Map();let adopted=false;
  const asset=(key,scope='')=>{const cacheKey=scope+key;if(!urls.has(cacheKey)){if(!assets.get(key))throw Error('草稿縮圖遺失。');const url=URL.createObjectURL(assets.get(key));urls.set(cacheKey,url);restoredAssetUrls.set(url,key);}return urls.get(cacheKey);};
  const record=page=>{const thumbnail=asset(page.thumbnail);thumbnailUrls.add(thumbnail);return {...page,thumbnail};};
  try{
    for(const saved of project.sources)await readStoredSource({...saved,storageKey:saved.key},documents.get(saved.key),loaded);
    const restoredPages=project.pages.map(record);
    sources=loaded;pages=restoredPages;selected=new Set(project.selected.filter(id=>pages.some(p=>p.id===id)));serial=Math.max(0,...[...sources.values()].map(s=>s.ordinal));history=[];future=[];
    freeLayoutTools.restore(project.layout,record,key=>asset(key,'preview:'),key=>assets.get(key)?.size||0);operationTools.restore(project.pageOptions);$('output-name').value=project.name;workflowTools.restoreReceipts(project.receipts);adopted=true;
    drawSources();drawPages();setBusy(false);
    if(project.editor?.kind==='marks')await annotationTools.restoreDraft(project.editor);
    else if(project.editor?.kind==='crop')await pageTools.restoreDraft(project.editor);
    else if(project.editor?.kind==='ocr')await ocrTools.restoreDraft(project.editor);
    else freeLayoutTools.resume(project.layout);
  }catch(error){if(!adopted){freeLayoutTools.clear();({pages,sources,selected,history,future,serial}=previous);workflowTools.clear();drawSources();drawPages();for(const source of loaded.values())await source.task.destroy().catch(()=>{});for(const url of urls.values()){URL.revokeObjectURL(url);thumbnailUrls.delete(url);}restoredAssetUrls.clear();}throw error;}
}
function canCaptureWorkspace(){
  if(!busy)return true;
  if(freeLayoutTools?.isInteracting())return false;
  for(const [dialog,control]of [['mark-dialog','mark-fields'],['crop-dialog','crop-controls'],['free-dialog','free-controls'],['ocr-dialog','ocr-save']])if($(dialog)?.open)return !$(control).disabled;
  return false;
}
autosaveTools=installAutosave({$,workspaceName,databaseName:projectTools.databaseName,initialEnabled:embedded?.autosaveEnabled,isWorkspaceValid:()=>projectTools.verifyActive(),onWorkspaceMissing:()=>projectTools.reloadCurrent(),capture:captureWorkspace,hasEditorDraft:sharedApi.hasEditorDraft,canCapture:canCaptureWorkspace,serializeSource,restore:restoreWorkspace,restoredAssets:()=>restoredAssetUrls});
hubTools=installToolHub(sharedApi);
productTools.connect(sharedApi);
documentTabs=installDocumentTabs({
  $,embedded,id:projectTools.active,rememberTab:projectTools.rememberTab,canCreate:!!projectTools.create,create:projectTools.create,discardFailed:projectTools.discardFailed,
  name:workspaceName,addFiles,refreshToolHub:sharedApi.refreshToolHub,recent:()=>projectTools.storageList(),
  count:()=>chosen().length,editingRange:()=>previewIds!==null,isBusy:()=>busy,status,download,
  autosaveEnabled:()=>autosaveTools.isEnabled(),
  needsWarning:()=>autosaveTools.needsWarning(workflowTools.hasPending()),
  copy:copyDocumentPages,paste:pasteDocumentPages,
  async dispose(){setBusy(true);await releaseWorkspace();},
  async importFile(file){
    $('output-name').value=file.name.replace(/\.pdf$/i,'').slice(0,100);
    await addFiles([file]);
    return pages.length>0||freeLayoutTools.isCreated();
  },
  async close(){
    if(autosaveTools.isEnabled()){
      if(pages.length||freeLayoutTools.isCreated()||autosaveTools.needsWarning(workflowTools.hasPending())){
        setBusy(true);
        try{await autosaveTools.saveNow(true);}
        catch(error){setBusy(false);throw error;}
      }
    }
    else if(workflowTools.hasPending()&&!confirm('這份文件有尚未輸出的內容。要關閉分頁嗎？'))return false;
    autosaveTools.navigate();
    return true;
  },
});
setBusy(true);if(documentTabs.primaryClosed())autosaveTools.navigate();else{await autosaveTools.init();if(!projectTools.isNavigating()&&!document.querySelector('dialog[open]'))setBusy(false);}
documentTabs.ready();
