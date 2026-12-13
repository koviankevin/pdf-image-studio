const tasks = {
  capture: ['PDF 轉圖片', '加入 PDF，選擇清晰度後產生圖片，再複製或下載。'],
  edit: ['修改文字', '勾選一頁 → 原文編輯；掃描頁用文字替換。編輯完成後儲存此頁，再預覽輸出。'],

  organize: ['合併整理', '在下方一起加入要合併的檔案，再拖曳排序。上方分開開啟的分頁不會一起輸出。'],
  layout: ['排成 A4', '勾選需要的頁面 → 選固定拼版或自由排版 → 預覽並下載 A4 PDF。'],
  text: ['辨識文字', '勾選需要的頁面 → 執行 OCR → 對照原稿校對，再複製文字或下載 PDF。'],
  all: ['全部工具', '顯示所有工具；也可切換任務，只留下相關設定。'],
};
export function installTasks(api) {
  const {$} = api, key = 'shijian.task.v1'; let task = 'capture';
  document.querySelector('.workspace').insertAdjacentHTML('beforebegin', `<section class="task-panel" aria-labelledby="task-title"><div class="task-heading"><h2 id="task-title">先選一種任務</h2><span>隨時切換，文件與設定都會保留</span></div><div id="task-options" class="task-options" role="group" aria-label="選擇工作任務"></div><p id="task-hint" class="field-hint" aria-live="polite"></p><button id="task-start" class="secondary" hidden></button></section>`);
  // Mark existing controls, including tools installed by other modules. Do not
  // duplicate buttons or change values: every path uses the original handlers.
  const groups = [
    ['#pdf-output', 'organize layout text edit'], ['#a4-output', 'layout'],
    ['.split-settings,.batch-label-settings,#compare-open,.page-operation-bar', 'organize'],
    ['#text-tools-step,.document-search', 'text'], ['#image-output', 'capture'],
    ['#quick-pdf', 'organize text edit'], ['#quick-images', 'capture'], ['#quick-a4', 'layout'],
  ];
  const elements = groups.flatMap(([selector, modes]) => [...document.querySelectorAll(selector)].map(el => {el.dataset.tasks = modes; return el;}));
  for (const [id, [name]] of Object.entries(tasks)) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'secondary'; button.dataset.task = id; button.textContent = name;
    button.onclick = () => apply(id); $('task-options').append(button);
  }
  const image = $('image-output'), advanced = image.querySelector('.image-advanced');
  const dropTitle = $('dropzone').querySelector('strong'), defaultTitle = dropTitle.textContent;
  const start = $('task-start'), pdf = $('pdf-output'), a4 = $('a4-output');
  const output = $('export-pdf'), originalOutput = output.textContent;
  const advancedSlot = document.createComment('image options');
  advanced.before(advancedSlot);
  const slot = document.createComment('image output');
  image.before(slot);
  start.insertAdjacentHTML('beforebegin','<button id="task-impose" class="primary" hidden>多頁拼成一張 A4</button>');
  $('task-impose').onclick = () => $('impose-pdf').click();
  $('convert').insertAdjacentHTML('beforebegin','<div id="image-scope"><span></span><button class="secondary" type="button">選擇頁面</button></div>');
  $('editor-controls').insertAdjacentHTML('beforeend', `<div id="selection-actions" hidden>
    <button type="button" id="convert-selected" class="primary"></button>
    <button type="button" id="return-results" class="secondary" hidden>回到圖片結果</button>
  </div>`);
  $('convert-selected').onclick = () => $('convert').click();
  const results = $('image-results');
  function placeResults() {
    if (task === 'capture' && results.nextElementSibling !== $('page-grid')) $('page-grid').before(results);
  }
  $('return-results').onclick = () => {
    placeResults();
    $('return-results').hidden = true;
    results.scrollIntoView({block:'start'});
    $('image-results-title').focus({preventScroll:true});
  };
  $('image-scope').querySelector('button').onclick = () => {
    if (!results.hidden) {
      $('page-grid').after(results);
      $('return-results').hidden = false;
    }
    $('editor-controls').scrollIntoView({block:'start'});
    $('pages').focus({preventScroll:true});
  };
  function arrange(previous) {
    const capture = task === 'capture', layout = task === 'layout';
    if (capture) {
      $('dropzone').after(image);
      image.append(start,advanced);
      $('page-grid').before($('image-results'));
      if (previous === 'all') advanced.open = false;
    } else {
      advancedSlot.after(advanced);
      slot.after(image);
      $('task-impose').after(start);
      $('page-grid').after($('image-results'));
    }
    if (layout) pdf.before(a4);
    else pdf.after(a4);
    $('task-impose').hidden = !layout;
    output.textContent = layout ? '下載原頁序 PDF（不拼版）' : originalOutput;
    $('preview-pdf').textContent = layout ? '預覽原頁序（不拼版）' : '預覽輸出 PDF';
    output.classList.toggle('primary', !layout);
    output.classList.toggle('secondary', layout);
    $('impose-pdf').classList.toggle('primary',layout);
    $('impose-pdf').classList.toggle('copy',!layout);
    dropTitle.textContent = task === 'organize' ? '一起加入要合併的 PDF 或圖片' : defaultTitle;
  }
  function canStart() { return !api.isBusy() && (task === 'layout' ? !$('free-layout').disabled : api.chosen().length > 0); }
  function refresh() {
    for (const button of $('task-options').children) button.disabled = api.isBusy();
    start.disabled = !canStart();
    const selected = api.chosen(), total = api.getPages().length;
    if(task==='layout')start.textContent=api.hasLayoutContent()?'繼續編輯 A4 自由排版':
      api.pendingPageCount()===0?'請先修正頁碼':'開啟 A4 自由排版';
    $('task-impose').disabled = api.isBusy() || !selected.length;
    $('selection-actions').hidden = !total || task !== 'capture';
    const pending = api.pendingPageCount(), count = selected.length;
    const disabled = api.isBusy() || (!count && pending === null);
    $('convert-selected').disabled = $('convert').disabled = disabled;
    $('convert-selected').textContent = pending === 0 ? '檢查頁碼' : count ? '產生所選 ' + count + ' 張圖片' : '請先選擇頁面';
    $('convert').textContent = pending === 0 ? '檢查頁碼' : count ? '產生圖片（' + count + ' 張）' : '產生圖片';
    if (results.hidden || task !== 'capture' || results.nextElementSibling === $('page-grid')) $('return-results').hidden = true;
    $('image-scope').hidden = !total || task !== 'capture';
    $('image-scope').querySelector('span').textContent = pending === 0 ? '請確認頁碼' : (pending === null ? '已選 ' : '預選 ') + count + ' / ' + total + ' 頁';
    $('image-scope').querySelector('button').disabled = api.isBusy();
    if (task === 'organize') {
      const files = new Set(selected.map(p=>p.sourceId)).size;
      start.textContent = !files ? (pending===0 ? '請先修正頁碼' : total ? '請先勾選頁面' : '請加入並勾選頁面') : (files > 1 ? '預覽合併結果' : '預覽這份 PDF') + '（' + files + ' 份來源 · ' + selected.length + ' 頁）';
    }
  }
  function apply(value) {
    const previous = task;
    task = Object.hasOwn(tasks, value) ? value : 'capture';
    document.body.dataset.workflow = task;
    arrange(previous);
    if (task === 'all') document.querySelector('#image-output .image-advanced').open = true;
    for (const el of elements) el.classList.toggle('task-hidden', task !== 'all' && !el.dataset.tasks.split(' ').includes(task));
    for (const button of $('task-options').children) button.setAttribute('aria-pressed', String(button.dataset.task === task));
    $('task-hint').textContent = tasks[task][1];
    $('task-start').hidden = task === 'all';
    $('task-start').textContent = {edit:'編輯第一個勾選頁的原文',capture:'框選局部圖片（首個勾選頁）', organize:'預覽合併結果', layout:'開啟 A4 自由排版', text:'辨識勾選頁的文字'}[task] || '';
    if (task === 'text') document.querySelector('.ocr-settings').open = true;
    try {localStorage.setItem(key, task);} catch { /* UI preference is optional. */ }
    refresh();api.refreshToolHub?.();
  }
  $('task-start').onclick = () => {
    if (!canStart()) return;
    if (task === 'edit') void api.openMarks(api.chosen()[0],'native');
    else if (task === 'capture') api.openCrop(api.chosen()[0]);
    else $(task === 'organize' ? 'preview-pdf' : task === 'layout' ? 'free-layout' : 'ocr-start').click();
  };
  // Old default 'all' was saved even without an explicit choice. Move it once
  // to the image workflow; subsequent explicit choices and other tasks survive.
  try {const saved = localStorage.getItem(key), upgraded = localStorage.getItem('shijian.image-flow.v1'); if (Object.hasOwn(tasks, saved) && (saved !== 'all' || upgraded)) task = saved; localStorage.setItem('shijian.image-flow.v1', '1');} catch { /* The image workflow is usable without storage. */ }
  apply(task); return {refresh, placeResults, select:apply, showAll: () => apply('all'), showText: () => {if(task!=='all')apply('text');document.querySelector('.ocr-settings').open=true;}};
}
