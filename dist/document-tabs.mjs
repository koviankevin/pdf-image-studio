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
    close: api.close,
    refresh: refreshClipboard,
    shortcut(key) {
      if (document.querySelector('dialog[open]')) return false;
      const button = $(key === 'c' ? 'copy-document-pages' : 'paste-document-pages');
      if (button.disabled) return false;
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
      host.finishCopy(payload);
      api.status(`已複製 ${payload.pages.length} 頁，可切換文件後貼上。`);
    } catch (error) {
      host.finishCopy();
      api.status(`複製頁面失敗：${error.message}`, true);
    }
  }

  function refreshClipboard() {
    const count = host.clipboard()?.pages.length ?? 0;
    $('copy-document-pages').disabled = api.isBusy() || !api.count() || host.copying();
    $('paste-document-pages').disabled = api.isBusy() || !count || host.copying();
    $('page-clipboard-status').textContent = host.copying() ? '正在複製頁面…' : count ? `剪貼簿有 ${count} 頁 · ${api.count() ? '貼在最後勾選頁之後' : '貼在文件末尾'}` : '勾選後可跨文件分頁貼上。';
  }

  const paste = () => api.paste(host.clipboard());
  $('copy-document-pages').onclick = copy;
  $('paste-document-pages').onclick = paste;
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
    if (event.target.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]') || !getSelection()?.isCollapsed) return;
    const key = event.key.toLowerCase();
    if ((key === 'c' || key === 'v') && (embedded ? controller : host.current())?.shortcut(key)) event.preventDefault();
  });
  refreshClipboard();
  return {
    open: (id, name) => host.open(id, name, api.autosaveEnabled()),
    has: id => host.has(id),
    refresh() { refreshClipboard(); host.updateName(embedded?.id ?? api.id); },
    ready() { if (embedded) host.ready(window, embedded.id, controller); },
  };
}

function createHost(api, primary) {
  const {$} = api, main = $('main-content');
  main.insertAdjacentHTML('beforebegin', `<nav class="document-tabs" aria-label="文件分頁">
    <div class="document-tab-list" id="document-tab-list" role="group" aria-label="已開啟文件"></div>
    <button type="button" class="secondary" id="open-document-files">＋ 開啟 PDF 分頁</button>
    <input id="document-files" type="file" accept=".pdf,application/pdf" multiple hidden>
    <p class="field-hint" id="document-tab-status" role="status"></p>
  </nav>`);
  const list = $('document-tab-list');
  let active = api.id, clipboard, copying = false, opening = false;
  const tabs = new Map([[active, {controller: primary}]]);
  const say = message => { $('document-tab-status').textContent = message; };
  const refresh = () => { for (const tab of tabs.values()) tab.controller?.refresh(); };

  function updateName(id) {
    const tab = tabs.get(id);
    if (!tab?.button) return;
    const name = tab.controller?.name() || tab.name || '目前工作區';
    if (tab.button.textContent === name) return;
    tab.button.textContent = tab.button.title = name;
    if (tab.frame) {
      tab.frame.title = name;
      tab.close.setAttribute('aria-label', `關閉 ${name} 分頁`);
    }
  }

  function select(id, focus = true) {
    active = id;
    for (const [key, tab] of tabs) {
      const current = key === id;
      tab.button.setAttribute('aria-pressed', String(current));
      if (tab.frame) tab.frame.hidden = !current;
      if (current && focus) {
        tab.button.focus({preventScroll: true});
        tab.button.scrollIntoView({block: 'nearest', inline: 'nearest'});
      }
    }
    main.hidden = active !== api.id;
    document.body.classList.toggle('document-frame-active', main.hidden);
  }

  async function close(id) {
    const tab = tabs.get(id);
    if (!tab?.frame || tab.closing) return;
    if (tab.controller?.isBusy()) { say('請先完成或停止這份文件目前的工作。'); return; }
    tab.closing = true;
    try {
      if (tab.controller && !await tab.controller.close()) return;
      if (active === id) select(api.id);
      clearTimeout(tab.timer);
      tab.resolve?.(null);
      tab.frame.remove();
      tab.button.parentElement.remove();
      tabs.delete(id);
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
    if (tab.frame) {
      tab.close = document.createElement('button');
      tab.close.textContent = '×';
      tab.close.onclick = () => void close(id);
      row.append(tab.close);
    }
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
    open,
    download: api.download,
    has: id => tabs.has(id),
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
  addButton(active, tabs.get(active));
  select(active, false);
  window.addEventListener('beforeunload', event => {
    if ([...tabs.values()].some(tab => tab.frame && tab.controller?.needsWarning())) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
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
    try {
      for (const file of files) {
        if (tabs.size >= LIMIT) throw Error(`同時最多開啟 ${LIMIT} 個分頁，請先關閉一個。`);
        const id = await api.create(file.name);
        const tab = await open(id, file.name, autosaveEnabled);
        if (!tab) break;
        await tab.importFile(file);
      }
    } catch (error) {
      say(error.message);
    } finally {
      opening = $('open-document-files').disabled = false;
    }
  };
  return host;
}
