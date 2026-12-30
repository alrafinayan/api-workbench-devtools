'use strict';
/* API Workbench DevTools — browser UI. Pure logic lives in logic.js. */
(function () {
  var L = window.ApiWorkbenchLogic;
  var $ = function (id) { return document.getElementById(id); };

  var SAMPLES = {
    users: {
      status: 'ok',
      data: {
        users: [
          { id: 1, name: 'Ayesha Rahman', email: 'ayesha@example.com', city: 'Dhaka', roles: ['admin', 'editor'], active: true },
          { id: 2, name: 'Rahim Uddin', email: 'rahim@example.com', city: 'Chattogram', roles: ['viewer'], active: true },
          { id: 3, name: 'Nusrat Jahan', email: 'nusrat@example.com', city: 'Dhaka', roles: ['editor'], active: false }
        ],
        total: 3, page: 1, perPage: 20
      },
      meta: { requestId: 'req_8f42', tookMs: 37 }
    },
    order: {
      orderId: 'ORD-2026-1042',
      customer: { id: 77, name: 'Tanvir Hasan', phone: '+8801XXXXXXXXX', address: { city: 'Uttara, Dhaka', postcode: '1230' } },
      items: [
        { sku: 'BOOK-001', title: 'English Grammar in Use', qty: 2, unitPrice: 850 },
        { sku: 'PEN-210', title: 'Gel pen (pack of 10)', qty: 1, unitPrice: 240 }
      ],
      totals: { subtotal: 1940, delivery: 60, discount: 100, grandTotal: 1900, currency: 'BDT' },
      payment: { method: 'bkash', status: 'paid', transactionId: 'TRX9K2LM' },
      placedAt: '2026-12-30T10:15:00+06:00'
    },
    error: {
      error: {
        code: 'VALIDATION_FAILED',
        message: '2 fields failed validation',
        details: [
          { field: 'email', issue: 'must be a valid email address' },
          { field: 'age', issue: 'must be at least 13' }
        ]
      },
      status: 422,
      traceId: 'trace-5b1e-9c'
    },
    weather: {
      city: 'Dhaka', country: 'BD',
      current: { tempC: 27.4, feelsLikeC: 30.1, humidity: 68, condition: 'Partly cloudy', windKph: 11 },
      forecast: [
        { day: 'Thu', highC: 29, lowC: 19, rainChance: 10 },
        { day: 'Fri', highC: 28, lowC: 18, rainChance: 20 },
        { day: 'Sat', highC: 27, lowC: 17, rainChance: 40 }
      ]
    }
  };

  var input = $('jsonInput');
  var current = null;      // parsed value of the main input, or null
  var currentValid = false;
  var SNIPPET_KEY = 'api-workbench-snippets-v1';
  var HISTORY_KEY = 'api-workbench-history-v1';

  /* ---------- helpers ---------- */
  var toastTimer = null;
  function toast(message) {
    var el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2200);
  }

  function copyText(text, label) {
    function done() { toast((label || 'Copied') + ' to clipboard'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* clipboard unavailable */ }
    ta.remove();
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 500);
    toast('Downloaded ' + filename);
  }

  function preview(value, max) {
    var s = typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value);
    if (s === undefined) s = String(value);
    max = max || 90;
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function loadStore(key) {
    try {
      var raw = localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function saveStore(key, items) {
    try { localStorage.setItem(key, JSON.stringify(items)); } catch (e) { /* storage full/blocked */ }
  }

  /* ---------- parsing + refresh ---------- */
  function refresh(recordHistory) {
    var text = input.value;
    $('inputMeta').textContent = text.length + ' characters · ' +
      (text ? text.split('\n').length : 0) + ' lines';
    var badge = $('validBadge');
    var errorBox = $('errorBox');
    if (!text.trim()) {
      current = null; currentValid = false;
      badge.textContent = 'empty'; badge.className = 'badge';
      errorBox.hidden = true;
      renderAll();
      return;
    }
    var result = L.parseJson(text);
    if (result.ok) {
      current = result.value; currentValid = true;
      badge.textContent = '✓ valid JSON'; badge.className = 'badge ok';
      errorBox.hidden = true;
      if (recordHistory) pushHistory(text);
    } else {
      current = null; currentValid = false;
      badge.textContent = '✗ invalid JSON'; badge.className = 'badge bad';
      var where = result.line ? ' at line ' + result.line + ', column ' + result.column : '';
      errorBox.textContent = result.error + where +
        (result.context ? '\nNear: ' + result.context : '');
      errorBox.hidden = false;
    }
    renderAll();
  }

  function requireValid(action) {
    if (currentValid) return true;
    toast('Fix the JSON first — ' + action + ' needs a valid document');
    return false;
  }

  function renderAll() {
    renderTree();
    renderStats();
    renderTypeScript();
    if (currentValid) runQuery(false);
  }

  /* ---------- tree view ---------- */
  function renderTree() {
    var host = $('treeView');
    host.textContent = '';
    if (!currentValid) {
      host.innerHTML = '<span class="empty-note">Paste valid JSON to see its tree.</span>';
      return;
    }
    host.appendChild(treeNode(current, '$', null));
  }

  function treeNode(value, path, label) {
    var li = document.createElement('li');
    var isContainer = Array.isArray(value) || L.isPlainObject(value);
    if (isContainer) {
      var keys = Array.isArray(value)
        ? value.map(function (_, i) { return i; })
        : Object.keys(value);
      var toggle = document.createElement('button');
      toggle.type = 'button'; toggle.className = 'toggle'; toggle.textContent = '▾';
      toggle.setAttribute('aria-label', 'Expand or collapse ' + path);
      toggle.addEventListener('click', function () {
        var collapsed = li.classList.toggle('collapsed');
        toggle.textContent = collapsed ? '▸' : '▾';
      });
      li.appendChild(toggle);
      li.appendChild(labelSpan(label, path));
      var meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = Array.isArray(value)
        ? ' [ ' + keys.length + ' item' + (keys.length === 1 ? '' : 's') + ' ]'
        : ' { ' + keys.length + ' key' + (keys.length === 1 ? '' : 's') + ' }';
      li.appendChild(meta);
      if (keys.length) {
        var ul = document.createElement('ul');
        keys.forEach(function (key) {
          var childPath = Array.isArray(value)
            ? path + '[' + key + ']'
            : path + (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? '.' + key : '[' + JSON.stringify(key) + ']');
          ul.appendChild(treeNode(value[key], childPath, key));
        });
        li.appendChild(ul);
      }
    } else {
      var spacer = document.createElement('span');
      spacer.className = 'toggle'; spacer.textContent = '·';
      li.appendChild(spacer);
      li.appendChild(labelSpan(label, path));
      var val = document.createElement('span');
      var t = L.typeOf(value);
      val.className = t === 'string' ? 'str' : t === 'number' ? 'num' : t === 'boolean' ? 'bool' : 'nul';
      val.textContent = ' ' + preview(value, 120);
      li.appendChild(val);
    }
    return li;
  }

  function labelSpan(label, path) {
    var span = document.createElement('span');
    if (label === null || label === undefined) {
      span.className = 'key'; span.textContent = '$';
    } else if (typeof label === 'number') {
      span.className = 'idx'; span.textContent = '[' + label + ']';
    } else {
      span.className = 'key'; span.textContent = JSON.stringify(label) + ':';
    }
    span.title = 'Copy path ' + path;
    span.addEventListener('click', function () { copyText(path, 'Path ' + path); });
    return span;
  }

  function setAllCollapsed(collapsed) {
    document.querySelectorAll('#treeView li').forEach(function (li) {
      if (li.querySelector(':scope > ul')) {
        li.classList.toggle('collapsed', collapsed);
        var btn = li.querySelector(':scope > .toggle');
        if (btn) btn.textContent = collapsed ? '▸' : '▾';
      }
    });
  }

  /* ---------- query ---------- */
  function runQuery(announce) {
    var out = $('queryOutput');
    if (!currentValid) { out.textContent = 'Paste valid JSON first.'; return; }
    var query = $('queryInput').value;
    try {
      var results = L.queryPath(current, query);
      if (!results.length) {
        out.textContent = 'No matches for ' + query;
      } else {
        out.textContent = results.map(function (r) {
          return r.path + '  =  ' + L.formatJson(r.value);
        }).join('\n');
      }
      if (announce) toast(results.length + ' match' + (results.length === 1 ? '' : 'es'));
    } catch (err) {
      out.textContent = 'Query error: ' + err.message;
    }
  }

  /* ---------- search ---------- */
  function runSearch() {
    var list = $('searchResults');
    list.textContent = '';
    if (!requireValid('search')) return;
    var query = $('searchInput').value;
    var results = L.searchPaths(current, query);
    $('searchMeta').textContent = query.trim()
      ? results.length + ' match' + (results.length === 1 ? '' : 'es') + ' for “' + query.trim() + '” — click a path to copy it.'
      : 'Type something to search keys and values.';
    if (!results.length) {
      list.innerHTML = '<li class="empty-row">No matches.</li>';
      return;
    }
    results.slice(0, 200).forEach(function (r) {
      var li = document.createElement('li');
      var tag = document.createElement('span');
      tag.className = 'tag ' + r.matchType; tag.textContent = r.matchType;
      var pathBtn = document.createElement('button');
      pathBtn.type = 'button'; pathBtn.className = 'path'; pathBtn.textContent = r.path;
      pathBtn.addEventListener('click', function () { copyText(r.path, 'Path ' + r.path); });
      var val = document.createElement('span');
      val.className = 'val'; val.textContent = preview(r.value);
      li.append(tag, pathBtn, val);
      list.appendChild(li);
    });
    if (results.length > 200) {
      var more = document.createElement('li');
      more.className = 'empty-row';
      more.textContent = '…and ' + (results.length - 200) + ' more (showing first 200).';
      list.appendChild(more);
    }
  }

  /* ---------- diff ---------- */
  function runDiff() {
    var list = $('diffResults');
    list.textContent = '';
    if (!requireValid('diff')) return;
    var other = L.parseJson($('diffInput').value);
    if (!other.ok) {
      $('diffMeta').textContent = 'Second document is invalid: ' + other.error +
        (other.line ? ' (line ' + other.line + ', column ' + other.column + ')' : '');
      return;
    }
    var changes = L.diffJson(current, other.value);
    var counts = { added: 0, removed: 0, changed: 0 };
    changes.forEach(function (c) { counts[c.type] += 1; });
    $('diffMeta').textContent = changes.length
      ? changes.length + ' difference(s): ' + counts.added + ' added, ' +
        counts.removed + ' removed, ' + counts.changed + ' changed'
      : 'Documents are identical.';
    if (!changes.length) {
      list.innerHTML = '<li class="empty-row">✓ No differences.</li>';
      return;
    }
    changes.forEach(function (c) {
      var li = document.createElement('li');
      var tag = document.createElement('span');
      tag.className = 'tag ' + c.type; tag.textContent = c.type;
      var pathBtn = document.createElement('button');
      pathBtn.type = 'button'; pathBtn.className = 'path'; pathBtn.textContent = c.path;
      pathBtn.addEventListener('click', function () { copyText(c.path, 'Path ' + c.path); });
      var val = document.createElement('span');
      val.className = 'val';
      val.textContent = c.type === 'added' ? '+ ' + preview(c.newValue)
        : c.type === 'removed' ? '− ' + preview(c.oldValue)
        : preview(c.oldValue) + ' → ' + preview(c.newValue);
      li.append(tag, pathBtn, val);
      list.appendChild(li);
    });
  }

  /* ---------- TypeScript ---------- */
  function renderTypeScript() {
    var out = $('tsOutput');
    if (!currentValid) { out.textContent = 'Paste valid JSON to generate interfaces.'; return; }
    out.textContent = L.generateTypeScript(current, $('tsRootName').value || 'ApiResponse');
  }

  /* ---------- stats ---------- */
  function renderStats() {
    var grid = $('statsGrid');
    var arrays = $('arrayStats');
    grid.textContent = ''; arrays.textContent = '';
    if (!currentValid) {
      grid.innerHTML = '<p class="hint">Paste valid JSON to see statistics.</p>';
      return;
    }
    var s = L.jsonStats(current);
    var cards = [
      [s.depth, 'max depth'], [s.keyCount, 'object keys'], [s.nodeCount, 'total nodes'],
      [s.typeCounts.object, 'objects'], [s.typeCounts.array, 'arrays'],
      [s.typeCounts.string, 'strings'], [s.typeCounts.number, 'numbers'],
      [s.typeCounts.boolean, 'booleans'], [s.typeCounts.null, 'nulls'],
      [s.maxArrayLength, 'longest array'], [s.totalArrayItems, 'array items'],
      [L.minifyJson(current).length, 'minified chars']
    ];
    cards.forEach(function (card) {
      var div = document.createElement('div');
      div.className = 'stat-card';
      var b = document.createElement('b'); b.textContent = card[0];
      var span = document.createElement('span'); span.textContent = card[1];
      div.append(b, span);
      grid.appendChild(div);
    });
    if (!s.arrayLengths.length) {
      arrays.innerHTML = '<li class="empty-row">No arrays in this document.</li>';
    }
    s.arrayLengths.slice(0, 10).forEach(function (a) {
      var li = document.createElement('li');
      var pathBtn = document.createElement('button');
      pathBtn.type = 'button'; pathBtn.className = 'path'; pathBtn.textContent = a.path;
      pathBtn.addEventListener('click', function () { copyText(a.path, 'Path ' + a.path); });
      var val = document.createElement('span');
      val.className = 'val'; val.textContent = a.length + ' item' + (a.length === 1 ? '' : 's');
      li.append(pathBtn, val);
      arrays.appendChild(li);
    });
  }

  /* ---------- snippets + history ---------- */
  function renderSnippets() {
    var list = $('snippetList');
    var snippets = loadStore(SNIPPET_KEY);
    list.textContent = '';
    if (!snippets.length) {
      list.innerHTML = '<li class="empty-row">No saved snippets yet — name the current JSON above and save it.</li>';
    }
    snippets.forEach(function (snippet, index) {
      list.appendChild(snippetRow(snippet.name, snippet.savedAt, function () {
        input.value = snippet.content; refresh(false); toast('Loaded “' + snippet.name + '”');
      }, function () {
        var items = loadStore(SNIPPET_KEY);
        items.splice(index, 1); saveStore(SNIPPET_KEY, items); renderSnippets();
        toast('Deleted “' + snippet.name + '”');
      }));
    });

    var history = loadStore(HISTORY_KEY);
    var hList = $('historyList');
    hList.textContent = '';
    if (!history.length) {
      hList.innerHTML = '<li class="empty-row">Valid documents you load or format will appear here.</li>';
    }
    history.forEach(function (entry, index) {
      hList.appendChild(snippetRow(entry.name, entry.savedAt, function () {
        input.value = entry.content; refresh(false); toast('Restored from history');
      }, function () {
        var items = loadStore(HISTORY_KEY);
        items.splice(index, 1); saveStore(HISTORY_KEY, items); renderSnippets();
      }));
    });
  }

  function snippetRow(name, savedAt, onLoad, onDelete) {
    var li = document.createElement('li');
    var label = document.createElement('span');
    label.innerHTML = '';
    var strong = document.createElement('strong'); strong.textContent = name;
    var when = document.createElement('span');
    when.className = 'val';
    when.textContent = savedAt ? ' · ' + new Date(savedAt).toLocaleString() : '';
    label.append(strong, when);
    var actions = document.createElement('span');
    actions.className = 'row-actions';
    var loadBtn = document.createElement('button');
    loadBtn.type = 'button'; loadBtn.textContent = 'Load';
    loadBtn.addEventListener('click', onLoad);
    var delBtn = document.createElement('button');
    delBtn.type = 'button'; delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', onDelete);
    actions.append(loadBtn, delBtn);
    li.append(label, actions);
    return li;
  }

  function pushHistory(text) {
    var history = loadStore(HISTORY_KEY);
    if (history.length && history[0].content === text) return;
    var name = 'Document · ' + text.length + ' chars';
    try {
      var value = JSON.parse(text);
      if (L.isPlainObject(value)) {
        var keys = Object.keys(value).slice(0, 3).join(', ');
        if (keys) name = '{ ' + keys + (Object.keys(value).length > 3 ? ', …' : '') + ' }';
      } else if (Array.isArray(value)) {
        name = 'Array of ' + value.length;
      }
    } catch (e) { /* keep generic name */ }
    history.unshift({ name: name, content: text, savedAt: Date.now() });
    saveStore(HISTORY_KEY, history.slice(0, 12));
    renderSnippets();
  }

  /* ---------- wiring ---------- */
  document.querySelectorAll('[data-sample]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      input.value = L.formatJson(SAMPLES[btn.dataset.sample]);
      refresh(true);
      toast('Loaded the ' + btn.textContent.trim() + ' sample');
    });
  });

  var debounce = null;
  input.addEventListener('input', function () {
    clearTimeout(debounce);
    debounce = setTimeout(function () { refresh(false); }, 180);
  });

  $('btnFormat').addEventListener('click', function () {
    if (!requireValid('format')) return;
    input.value = L.formatJson(current); refresh(true);
  });
  $('btnMinify').addEventListener('click', function () {
    if (!requireValid('minify')) return;
    input.value = L.minifyJson(current); refresh(false);
  });
  $('btnSort').addEventListener('click', function () {
    if (!requireValid('sort keys')) return;
    input.value = L.formatJson(L.sortKeysDeep(current)); refresh(true);
    toast('Keys sorted at every depth');
  });
  $('btnCopyInput').addEventListener('click', function () { copyText(input.value, 'JSON'); });
  $('btnDownloadJson').addEventListener('click', function () {
    if (!requireValid('download')) return;
    download('payload.json', L.formatJson(current) + '\n');
  });
  $('btnClear').addEventListener('click', function () { input.value = ''; refresh(false); input.focus(); });
  $('fileInput').addEventListener('change', function (event) {
    var file = event.target.files[0];
    if (!file) return;
    file.text().then(function (text) {
      input.value = text; refresh(true); toast('Opened ' + file.name);
    });
    event.target.value = '';
  });

  document.querySelectorAll('.tabs [data-tab]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.tabs [data-tab]').forEach(function (t) {
        t.classList.toggle('active', t === tab);
      });
      document.querySelectorAll('.tab-page').forEach(function (page) {
        page.classList.toggle('active', page.id === 'tab-' + tab.dataset.tab);
      });
    });
  });

  $('btnExpandAll').addEventListener('click', function () { setAllCollapsed(false); });
  $('btnCollapseAll').addEventListener('click', function () { setAllCollapsed(true); });

  $('queryForm').addEventListener('submit', function (e) { e.preventDefault(); runQuery(true); });
  document.querySelectorAll('[data-query]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      $('queryInput').value = chip.dataset.query; runQuery(true);
    });
  });
  $('btnCopyQuery').addEventListener('click', function () {
    copyText($('queryOutput').textContent, 'Query results');
  });

  $('searchForm').addEventListener('submit', function (e) { e.preventDefault(); runSearch(); });
  $('searchInput').addEventListener('input', runSearch);

  $('btnDiff').addEventListener('click', runDiff);
  $('btnDiffSample').addEventListener('click', function () {
    if (!requireValid('make a changed copy')) return;
    var copy = JSON.parse(L.minifyJson(current));
    if (L.isPlainObject(copy)) {
      copy._reviewedAt = new Date().toISOString();
      var firstKey = Object.keys(copy).find(function (k) { return typeof copy[k] === 'string'; });
      if (firstKey) copy[firstKey] = copy[firstKey] + ' (updated)';
    } else if (Array.isArray(copy) && copy.length) {
      copy.push(copy[0]);
    }
    $('diffInput').value = L.formatJson(copy);
    runDiff();
  });

  $('tsForm').addEventListener('submit', function (e) { e.preventDefault(); renderTypeScript(); });
  $('tsRootName').addEventListener('input', renderTypeScript);
  $('btnCopyTs').addEventListener('click', function () {
    copyText($('tsOutput').textContent, 'TypeScript');
  });
  $('btnDownloadTs').addEventListener('click', function () {
    if (!requireValid('download TypeScript')) return;
    download('api-types.ts', $('tsOutput').textContent, 'text/typescript');
  });

  $('snippetForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!requireValid('save a snippet')) return;
    var name = $('snippetName').value.trim() ||
      'Snippet ' + new Date().toLocaleTimeString();
    var snippets = loadStore(SNIPPET_KEY);
    snippets.unshift({ name: name, content: L.formatJson(current), savedAt: Date.now() });
    saveStore(SNIPPET_KEY, snippets);
    $('snippetName').value = '';
    renderSnippets();
    toast('Saved snippet “' + name + '”');
  });
  $('btnExportSnippets').addEventListener('click', function () {
    download('api-workbench-snippets.json',
      JSON.stringify({ app: 'api-workbench-devtools', snippets: loadStore(SNIPPET_KEY) }, null, 2) + '\n');
  });
  $('importSnippets').addEventListener('change', function (event) {
    var file = event.target.files[0];
    if (!file) return;
    file.text().then(function (text) {
      var parsed = L.parseJson(text);
      if (!parsed.ok) { toast('Import failed: not valid JSON'); return; }
      var incoming = Array.isArray(parsed.value) ? parsed.value
        : Array.isArray(parsed.value.snippets) ? parsed.value.snippets : null;
      if (!incoming) { toast('Import failed: no snippets array found'); return; }
      var clean = incoming.filter(function (s) {
        return s && typeof s.name === 'string' && typeof s.content === 'string' &&
          L.parseJson(s.content).ok;
      }).map(function (s) {
        return { name: s.name, content: s.content, savedAt: s.savedAt || Date.now() };
      });
      saveStore(SNIPPET_KEY, clean.concat(loadStore(SNIPPET_KEY)));
      renderSnippets();
      toast('Imported ' + clean.length + ' snippet(s)');
    });
    event.target.value = '';
  });

  /* ---------- start ---------- */
  input.value = L.formatJson(SAMPLES.users);
  refresh(false);
  renderSnippets();
})();
