const tasks = {
  capture: ['PDF 轉圖片', '加入 PDF → 選清晰度 → 產生圖片。每張都能複製或下載；只要局部時可點頁面框選。'],
  edit: ['修改文字', '勾選一頁 → 原文編輯；掃描頁用文字替換。編輯完成後儲存此頁，再預覽輸出。'],

  organize: ['合併整理', '加入多份文件 → 勾選、拖曳調整頁序 → 預覽並下載新 PDF。'],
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
  function canStart() { return !api.isBusy() && (task === 'layout' ? !$('free-layout').disabled : api.chosen().length > 0); }
  function refresh() {
    for (const button of $('task-options').children) button.disabled = api.isBusy();
    $('task-start').disabled = !canStart();
  }
  function apply(value) {
    task = Object.hasOwn(tasks, value) ? value : 'capture';
    document.body.dataset.workflow = task;
    if (task === 'all') document.querySelector('#image-output .image-advanced').open = true;
    for (const el of elements) el.classList.toggle('task-hidden', task !== 'all' && !el.dataset.tasks.split(' ').includes(task));
    for (const button of $('task-options').children) button.setAttribute('aria-pressed', String(button.dataset.task === task));
    $('task-hint').textContent = tasks[task][1];
    $('task-start').hidden = task === 'all';
    $('task-start').textContent = {edit:'編輯第一個勾選頁的原文',capture:'框選第一個勾選頁', organize:'預覽合併結果', layout:'開啟 A4 自由排版', text:'辨識勾選頁的文字'}[task] || '';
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
  apply(task); return {refresh, select:apply, showAll: () => apply('all'), showText: () => {if(task!=='all')apply('text');document.querySelector('.ocr-settings').open=true;}};
}
