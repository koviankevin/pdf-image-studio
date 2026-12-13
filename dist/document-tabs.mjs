const LIMIT = 5;

export function embeddedDocument() {
  if (window === window.parent) return null;
  const id = new URLSearchParams(location.search).get('document');
  try {
    const host = window.parent.shijianDocuments;
    return host?.owns(window, id) ? {host, id, autosaveEnabled: host.autosaveEnabled(id)} : null;
  } catch {
    return null;
  }
}

export function installDocumentTabs(api) {
  const {$} = api;
  const embedded = api.embedded;
  let host = embedded?.host;
  const controller = {
    name: api.name,
    needsWarning: api.needsWarning,
    isBusy: api.isBusy,
    autosaveEnabled: api.autosaveEnabled,
    importFile: api.importFile,
    addFiles: api.addFiles,
    close: api.close,
    refresh() { refreshClipboard(); api.refreshToolHub?.(); },
    shortcut(key) {
      if (document.querySelector('dialog[open]')) return false;
      const button = $(key === 'c' ? 'copy-document-pages' : 'paste-document-pages');
      if (button.disabled || !button.getClientRects().length) return false;
      button.click();
      return true;
    },
  };

  if (!embedded) host = createHost(api, controller);
  $('editor-controls').insertAdjacentHTML('beforebegin', `<div class="page-clipboard" role="group" aria-label="紙間頁面剪貼簿">
    <button type="button" class="secondary" id="copy-document-pages">複製到頁面剪貼簿</button>
    <button type="button" class="secondary" id="paste-document-pages">貼上頁面</button>
    <span class="field-hint" id="page-clipboard-status">勾選後可跨文件分頁貼上。</span>
  </div>`);

  async function copy() {
    if (api.isBusy() || !api.count() || !host.beginCopy()) return;
    try {
      const payload = await api.copy();
      host.finishCopy({...payload,sourceName:api.name()});
      api.status(`已複製 ${payload.pages.length} 頁，可切換文件後貼上。`);
    } catch (error) {
      host.finishCopy();
      api.status(`複製頁面失敗：${error.message}`, true);
    }
  }

  function refreshClipboard() {
    const count = host.clipboard()?.pages.length ?? 0;
    $('copy-document-pages').disabled = api.isBusy() || api.editingRange() || !api.count() || host.copying();
    $('paste-document-pages').disabled = api.isBusy() || api.editingRange() || !count || host.copying();
    $('page-clipboard-status').textContent = api.editingRange() ? '請先套用或取消選頁，再複製或貼上。' : host.copying() ? '正在複製頁面…' : count ? `剪貼簿有 ${count} 頁 · 從「${host.clipboard().sourceName}」到「${api.name()}」 · ${api.count() ? '貼在最後勾選頁之後' : '貼在文件末尾'}` : '勾選後可跨文件分頁貼上。';
  }

  const paste = () => api.paste(host.clipboard());
  $('copy-document-pages').onclick = copy;
  $('paste-document-pages').onclick = paste;
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
    if (event.target.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]') || !getSelection()?.isCollapsed) return;
    if (!event.target.closest('#page-grid,.page-clipboard') || document.body.dataset.workflow === 'capture') return;
    const key = event.key.toLowerCase();
    if ((key === 'c' || key === 'v') && (embedded ? controller : host.current())?.shortcut(key)) event.preventDefault();
  });
  refreshClipboard();
  return {
    primaryClosed: () => !embedded && host.primaryClosed(),
    drop(files) {
      const target = embedded ? controller : host.current();
      if (target && !target.isBusy()) return target.addFiles(files);
      const message = target ? '請等待目前的文件處理完成後再拖入。' : '請先開啟文件或等候文件載入。';
      if (embedded) api.status(message, true);
      else $('document-tab-status').textContent = message;
    },
    open: (id, name) => host.open(id, name, api.autosaveEnabled()),
    has: id => host.has(id),
    multiple: () => host.multiple(),
    checkSwitch: id => host.checkSwitch(id),
    refresh() { refreshClipboard(); host.updateName(embedded?.id ?? api.id); },
    ready() { if (embedded) host.ready(window, embedded.id, controller); },
  };
}

function createHost(api, primary) {
  const {$} = api, main = $('main-content');
  main.insertAdjacentHTML('beforebegin', `<nav class="document-tabs" aria-label="文件分頁">
    <div class="document-tab-list" id="document-tab-list" role="group" aria-label="已開啟文件"></div>
    <button type="button" class="secondary" id="open-document-files">＋ 分開開啟 PDF</button>
    <input id="document-files" type="file" accept=".pdf,application/pdf" multiple hidden>
    <p class="field-hint" id="document-tab-status" role="status"></p>
  </nav>`);
  main.insertAdjacentHTML('afterend', `<section id="document-empty" class="document-empty" tabindex="-1" hidden>
    <h1>目前沒有開啟文件</h1><p>可從上方開啟其他 PDF。已儲存的工作區仍保留在這台裝置。</p>
    <div id="recent-documents" aria-live="polite"></div>
    <button type="button" class="secondary" id="return-document-workspace">回到工作區</button>
  </section>`);
  const list = $('document-tab-list'), closedKey = 'shijian.closed-document.v1';
  let primaryClosed = false;
  try { primaryClosed = sessionStorage.getItem(closedKey) === String(api.id); } catch { /* Closing still works without session storage. */ }
  let active = api.id, clipboard, copying = false, opening = false;
  const tabs = new Map(primaryClosed ? [] : [[active, {controller: primary, primary: true}]]);
  const say = message => { $('document-tab-status').textContent = message; };
  const refresh = () => { for (const tab of tabs.values()) tab.controller?.refresh(); };

  function updateName(id) {
    const tab = tabs.get(id);
    if (!tab?.button) return;
    const name = tab.controller?.name() || tab.name || '目前工作區';
    if (tab.button.textContent === name) return;
    tab.button.textContent = tab.button.title = name;
    if (tab.frame) tab.frame.title = name;
    tab.close.setAttribute('aria-label', `關閉 ${name} 分頁`);
    if (id === active && tab.button.isConnected) {
      const row = tab.button.parentElement.getBoundingClientRect(), bounds = list.getBoundingClientRect();
      if (row.right > bounds.right) list.scrollLeft += row.right - bounds.right;
      else if (row.left < bounds.left) list.scrollLeft -= bounds.left - row.left;
    }
  }

  let recentRequest = 0;
  async function showRecent(request) {
    const box = $('recent-documents');
    box.textContent = '正在查詢本機草稿…';
    try {
      const rows = await api.recent();
      if (request !== recentRequest) return;
      box.replaceChildren();
      const saved = rows.filter(item => item.hasDraft && !item.deleting).sort((a,b) => b.savedAt - a.savedAt);
      if (saved.length) {
        const heading = document.createElement('h2');
        heading.textContent = '繼續編輯本機草稿';
        box.append(heading);
      }
      for (const item of saved) {
        const button = document.createElement('button');
        button.className = 'secondary';
        button.textContent = [item.name, item.pages + ' 頁', item.sheets && 'A4 × ' + item.sheets,
          item.savedAt && new Date(item.savedAt).toLocaleString('zh-TW')].filter(Boolean).join(' · ');
        button.onclick = () => open(item.id,item.name,true);
        box.append(button);
      }
      if (rows.some(row => row.error)) box.append('部分草稿暫時無法讀取，請回到工作區查看。');
      else if (!saved.length) box.textContent = '這台裝置上沒有已儲存的草稿。';
    } catch {
      if (request === recentRequest) box.textContent = '暫時無法列出草稿，請回到工作區查看。';
    }
  }

  function select(id, focus = true) {
    active = id;
    api.rememberTab(!primaryClosed && id !== api.id ? id : null);
    for (const [key, tab] of tabs) {
      const current = key === id;
      tab.button.setAttribute('aria-pressed', String(current));
      if (tab.frame) tab.frame.hidden = !current;
      if (current && focus) {
        tab.button.focus({preventScroll: true});
        tab.button.parentElement.scrollIntoView({block: 'nearest', inline: 'nearest'});
      }
    }
    main.hidden = !tabs.get(active)?.primary;
    main.inert = main.hidden;
    $('document-empty').hidden = tabs.size > 0;
    document.body.classList.toggle('document-frame-active', main.hidden);
    recentRequest++;
    if (!tabs.size) void showRecent(recentRequest);
    else $('recent-documents').replaceChildren();
    if (!tabs.size && focus) $('document-empty').focus({preventScroll: true});
  }

  async function close(id, previous) {
    const tab = tabs.get(id);
    if (!tab || tab.closing) return;
    if (tab.controller?.isBusy()) { say('請先完成或停止這份文件目前的工作。'); return; }
    tab.closing = true;
    try {
      if (tab.controller && !await tab.controller.close()) return;
      if (tab.primary) {
        primaryClosed = true;
        try { sessionStorage.setItem(closedKey, String(api.id)); } catch { /* Do not delete a saved draft to close a tab. */ }
        await api.dispose();
      }
      clearTimeout(tab.timer);
      tab.resolve?.(null);
      tab.frame?.remove();
      tab.button.parentElement.remove();
      tabs.delete(id);
      if(active===id)select(tabs.has(previous) ? previous : tabs.keys().next().value ?? null);
      else select(active,false);
      say('');
    } catch (error) {
      say(error.message);
    } finally {
      tab.closing = false;
    }
  }

  function addButton(id, tab) {
    const row = document.createElement('div');
    row.className = 'document-tab';
    tab.button = document.createElement('button');
    tab.button.className = 'document-tab-name';
    tab.button.onclick = () => select(id);
    row.append(tab.button);
    tab.close = document.createElement('button');
    tab.close.textContent = '×';
    tab.close.onclick = () => void close(id);
    row.append(tab.close);
    list.append(row);
    updateName(id);
  }

  function open(id, name, autosaveEnabled) {
    if (tabs.has(id)) { select(id); return tabs.get(id).ready; }
    if (tabs.size >= LIMIT) throw Error(`同時最多開啟 ${LIMIT} 個分頁，請先關閉一個。`);
    const frame = document.createElement('iframe'), tab = {frame, name, autosaveEnabled};
    tab.ready = new Promise(resolve => { tab.resolve = resolve; });
    frame.className = 'document-frame';
    frame.src = `?document=${encodeURIComponent(id)}`;
    tabs.set(id, tab);
    addButton(id, tab);
    document.body.append(frame);
    select(id);
    tab.timer = setTimeout(() => {
      say(`「${name}」仍在載入。若無法開啟，可以關閉分頁後從工作區清單重開。`);
      tab.resolve(null);
    }, 30000);
    return tab.ready;
  }

  const host = {
    primaryClosed: () => primaryClosed,
    open,
    download: api.download,
    has: id => tabs.has(id),
    multiple: () => opening || tabs.size > 1,
    checkSwitch(id) {
      if (tabs.has(id)) return true;
      if (opening || tabs.size >= LIMIT) throw Error('請先完成檔案載入，或關閉一個分頁後再試。');
      const pending = [...tabs.values()].some(t => t.frame && t.controller?.needsWarning());
      return !pending || confirm('其他分頁有尚未儲存的內容。要保留所有分頁，並用新分頁開啟工作區嗎？');
    },
    current: () => tabs.get(active)?.controller,
    autosaveEnabled(id) {
      const tab = tabs.get(id);
      return tab?.controller?.autosaveEnabled() ?? tab?.autosaveEnabled;
    },
    updateName,
    owns: (child, id) => tabs.get(id)?.frame?.contentWindow === child,
    ready(child, id, controller) {
      if (!host.owns(child, id)) return;
      const tab = tabs.get(id);
      clearTimeout(tab.timer);
      tab.controller = controller;
      tab.resolve(controller);
      updateName(id);
    },
    clipboard: () => clipboard,
    copying: () => copying,
    beginCopy() {
      if (copying) return false;
      copying = true;
      refresh();
      return true;
    },
    finishCopy(payload) {
      if (payload) clipboard = structuredClone(payload);
      copying = false;
      refresh();
    },
  };
  window.shijianDocuments = host;
  if (!primaryClosed) addButton(active, tabs.get(active));
  select(primaryClosed ? null : active, false);
  $('return-document-workspace').onclick = () => {
    try { sessionStorage.removeItem(closedKey); } catch { /* Reload can still restore the saved workspace. */ }
    location.reload();
  };
  window.addEventListener('beforeunload', event => {
    if ([...tabs.values()].some(tab => tab.frame && tab.controller?.needsWarning())) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  const tabBar = document.querySelector('.document-tabs');
  tabBar.addEventListener('dragover',event=>{
    if (!event.dataTransfer?.types.includes('Files')) return;
    const target = host.current();
    say(target ? '放開後加入目前文件「' + target.name() + '」' : '請先開啟文件');
  });
  tabBar.addEventListener('dragleave',event=>{ if(!tabBar.contains(event.relatedTarget)) say(''); });
  tabBar.addEventListener('drop',()=>say(''));
  $('open-document-files').disabled = !api.canCreate;
  $('open-document-files').onclick = () => $('document-files').click();
  $('document-files').onchange = async () => {
    const files = [...$('document-files').files];
    $('document-files').value = '';
    if (!files.length || opening) return;
    if (tabs.size + files.length > LIMIT) { say(`同時最多開啟 ${LIMIT} 個分頁，請減少檔案數量或先關閉分頁。`); return; }
    opening = $('open-document-files').disabled = true;
    const autosaveEnabled = host.current()?.autosaveEnabled() ?? primary.autosaveEnabled();
    say('');
    const failed = [];
    try {
      for (const file of files) {
        if (tabs.size >= LIMIT) throw Error(`同時最多開啟 ${LIMIT} 個分頁，請先關閉一個。`);
        const id = await api.create(file.name);
        const previous = active;
        const tab = await open(id, file.name, autosaveEnabled);
        if (!tab) break;
        if (!await tab.importFile(file)) {
          // Only release an empty tab created by this specific import.
          failed.push(file.name);
          if (tabs.get(id)?.controller === tab) await close(id,previous);
          if (!tabs.has(id)) await api.discardFailed(id);
        }
      }
      if (failed.length) say('未加入「' + failed.join('」、「') + '」。請確認檔案可讀取或密碼正確，再按「分開開啟 PDF」重試。');
    } catch (error) {
      say(error.message);
    } finally {
      opening = $('open-document-files').disabled = false;
    }
  };
  return host;
}
