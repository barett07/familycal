const escapeHtml = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
const safeUrl = u => /^https?:\/\//i.test(u) ? u : '#';

// ── State ──────────────────────────────────────────────────────────────────
const S = {
  events:    [],
  wishlist:  [],
  places:    [],
  tab:       'calendar',   // 'calendar' | 'wishlist' | 'foodmap'
  view:      'list',       // 'list' | 'grid'
  gridYear:  new Date().getFullYear(),
  gridMonth: new Date().getMonth(),
  selectedDay: null,
  foodFilter: { status: 'all', category: null },  // status: 'all' | 'todo' | 'eaten'
};

// ── Boot ───────────────────────────────────────────────────────────────────
history.scrollRestoration = 'manual';

document.addEventListener('DOMContentLoaded', () => {
  if (Auth.get()) {
    showApp();
  } else {
    showAuth();
  }

  document.querySelectorAll('.type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.type-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  document.getElementById('upcoming-toggle').addEventListener('click', () => {
    document.getElementById('upcoming-banner').classList.toggle('expanded');
  });

  // 自動讓 #content 的 padding-top 跟著 #sticky-top 高度變化
  new ResizeObserver(() => {
    const h = document.getElementById('sticky-top').offsetHeight + 'px';
    document.documentElement.style.setProperty('--sticky-h', h);
  }).observe(document.getElementById('sticky-top'));

  // 日期/時間輸入框加 × 清除按鈕
  document.querySelectorAll('input[type="date"], input[type="time"]').forEach(input => {
    const wrap = document.createElement('div');
    wrap.className = 'input-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'input-clear';
    btn.innerHTML = '&times;';
    btn.onclick = () => { input.value = ''; };
    wrap.appendChild(btn);
  });

  // 排入行事曆 modal 的 type picker
  document.querySelectorAll('#sched-type-picker .type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#sched-type-picker .type-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // 美食地圖:篩選 chips
  document.getElementById('cat-chips').innerHTML = CATS.map(c =>
    `<button class="chip" data-cat="${c}">${CAT_CONFIG[c]} ${c}</button>`).join('');
  document.querySelectorAll('#status-chips .chip').forEach(btn => {
    btn.addEventListener('click', () => {
      S.foodFilter.status = btn.dataset.status;
      renderFoodmap();
    });
  });
  document.querySelectorAll('#cat-chips .chip').forEach(btn => {
    btn.addEventListener('click', () => {
      S.foodFilter.category = S.foodFilter.category === btn.dataset.cat ? null : btn.dataset.cat;
      renderFoodmap();
    });
  });

  // 美食地圖:店家 modal 的分類 picker(可複選,建立在全域 .type-btn 綁定之後,不會被重複綁定)
  document.getElementById('place-cat-picker').innerHTML = CATS.map(c =>
    `<button type="button" class="type-btn cat-btn" data-cat="${c}">${CAT_CONFIG[c]} ${c}</button>`).join('');
  document.querySelectorAll('.cat-btn').forEach(btn => {
    btn.addEventListener('click', () => btn.classList.toggle('active'));
  });

  // 美食地圖:星星 picker
  document.querySelectorAll('#star-picker button').forEach(btn => {
    btn.addEventListener('click', () => setStars(+btn.dataset.star));
  });

  // 美食地圖:人均價位 picker(選填,點已選的取消)——評分 modal 與店家 modal 各一組
  const priceBtnsHTML = (cls) => Object.entries(PRICE_LEVELS).map(([lv, c]) =>
    `<button type="button" class="type-btn ${cls}" data-level="${lv}">${c.sym} ${c.label}</button>`).join('');
  document.getElementById('price-picker').innerHTML = priceBtnsHTML('price-btn');
  document.querySelectorAll('.price-btn').forEach(btn => {
    btn.addEventListener('click', () => setPrice(+btn.dataset.level === ratePrice ? 0 : +btn.dataset.level));
  });
  document.getElementById('place-price-picker').innerHTML = priceBtnsHTML('pprice-btn');
  document.querySelectorAll('.pprice-btn').forEach(btn => {
    btn.addEventListener('click', () => setPlacePrice(+btn.dataset.level === placePrice ? 0 : +btn.dataset.level));
  });
});

// ── Auth Screen ────────────────────────────────────────────────────────────
function showAuth() {
  document.getElementById('startup').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('app').classList.add('hidden');
  const input = document.getElementById('passcode-input');
  input.value = '';
  input.focus();
}

function showApp() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  scrollRoot().scrollTo(0, 0);
  scheduleDuoLayout();
  loadData();
}

document.getElementById('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('passcode-input');
  const errorEl = document.getElementById('auth-error');
  const btn = document.getElementById('auth-submit');
  const passcode = input.value.trim();
  if (!passcode) return;

  btn.disabled = true;
  errorEl.textContent = '';
  errorEl.className = 'auth-hint';
  btn.textContent = '驗證中…';

  try {
    const role = await Auth.verify(passcode);
    if (role) {
      Auth.set(role, passcode);
      showApp();
    } else {
      errorEl.textContent = '驗證碼錯誤，請再試一次';
      errorEl.className = 'auth-error-msg';
      input.value = '';
      input.focus();
    }
  } catch {
    errorEl.textContent = '連線失敗，請稍後再試';
    errorEl.className = 'auth-error-msg';
  } finally {
    btn.disabled = false;
    btn.textContent = '進入';
  }
});

// ── Data ───────────────────────────────────────────────────────────────────
async function loadData() {
  const startup = document.getElementById('startup');
  const message = document.getElementById('startup-message');
  const retry = document.getElementById('startup-retry');
  startup.classList.remove('hidden');
  retry.classList.add('hidden');
  message.textContent = '載入行事曆中…';
  const app = document.getElementById('app');
  app.inert = true;
  let timeout;
  try {
    const [events, wishlist, places] = await Promise.race([
      Promise.all([Api.getEvents(), Api.getWishlist(), Api.getPlaces()]),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('載入逾時')), 20000);
      }),
    ]);
    S.events   = events;
    S.wishlist = wishlist;
    S.places   = places;
    render();
    // 等頂欄高度和近期行程的捲動位置確定後才顯示清單。
    requestAnimationFrame(() => requestAnimationFrame(() => {
      app.inert = false;
      startup.classList.add('hidden');
    }));
  } catch (err) {
    console.error('Load error:', err);
    message.textContent = '無法載入行事曆，請檢查網路後重試。';
    retry.classList.remove('hidden');
  } finally {
    clearTimeout(timeout);
  }
}

// ── Render ─────────────────────────────────────────────────────────────────
function render() {
  renderUpcoming();
  renderFAB();
  document.getElementById('calendar-tab').classList.toggle('hidden', S.tab !== 'calendar');
  document.getElementById('wishlist-tab').classList.toggle('hidden', S.tab !== 'wishlist');
  document.getElementById('foodmap-tab').classList.toggle('hidden', S.tab !== 'foodmap');
  document.getElementById('foodmap-map').classList.toggle('hidden', S.tab !== 'foodmap');
  if (S.tab === 'calendar') {
    if (S.view === 'list') renderListView(); else renderGridView();
  } else if (S.tab === 'wishlist') {
    renderWishlist();
  } else {
    renderFoodmap();
  }
}

function renderUpcoming() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const in3 = new Date(today); in3.setDate(in3.getDate() + 3);

  const upcoming = S.events.filter(e => {
    const d = new Date(e.start_date + 'T00:00:00');
    return !e.completed && d >= today && d <= in3;
  });

  const banner = document.getElementById('upcoming-banner');
  // 美食地圖分頁不顯示(地圖已佔掉 sticky-top 大半空間)
  if (upcoming.length === 0 || S.tab === 'foodmap') { banner.classList.add('hidden'); return; }

  const wasHidden = banner.classList.contains('hidden');
  banner.classList.remove('hidden');
  if (wasHidden) banner.classList.add('expanded'); // 第一次出現時預設展開
  document.getElementById('upcoming-count').textContent = upcoming.length;
  document.getElementById('upcoming-list').innerHTML = upcoming.map(e => {
    const cfg = TYPE_CONFIG[e.type] || TYPE_CONFIG['雜務'];
    const d   = new Date(e.start_date + 'T00:00:00');
    const diff = Math.round((d - today) / 86400000);
    const label = diff === 0 ? '今天' : diff === 1 ? '明天' : `${diff} 天後`;
    return `<div class="upcoming-item">
      <span class="upcoming-day-label">${label}</span>
      <span class="upcoming-item-title" style="color:${cfg.color}">${escapeHtml(e.title)}</span>
    </div>`;
  }).join('');
}

function renderFAB() {
  const isEditor = Auth.isEditor();
  const viewerOnWishlist = !isEditor && Auth.get()?.role === 'viewer' && S.tab === 'wishlist';
  document.getElementById('fab').classList.toggle('hidden', !isEditor && !viewerOnWishlist);
}

// ── List View ──────────────────────────────────────────────────────────────
function renderListView() {
  const container = document.getElementById('events-list');
  if (S.events.length === 0) {
    container.innerHTML = '<div class="empty-state">還沒有任何事件<br>點右下角 <strong>+</strong> 新增</div>';
    return;
  }

  const groups = {};
  S.events.forEach(e => {
    const d   = new Date(e.start_date + 'T00:00:00');
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    (groups[key] = groups[key] || []).push(e);
  });

  const isEditor = Auth.isEditor();
  let html = '';
  Object.keys(groups).sort().forEach(key => {
    const [y, m] = key.split('-');
    html += `<div class="month-header" id="month-${key}">${y} 年 ${parseInt(m)} 月</div>`;
    groups[key].forEach(e => { html += eventItemHTML(e, isEditor); });
  });

  container.innerHTML = html;
  attachEventListeners(container);

  // 自動捲動到最近期的事件（end_date 或 start_date >= 今天）
  const t = new Date();
  const todayStr = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const nextEvent = S.events.find(e => (e.end_date || e.start_date) >= todayStr);
  let target = nextEvent ? container.querySelector(`.event-item[data-id="${nextEvent.id}"]`) : null;
  if (!target) {
    const todayKey = todayStr.slice(0, 7);
    target = document.getElementById(`month-${todayKey}`);
  }
  if (target) {
    requestAnimationFrame(() => scrollToRow(target, 'instant'));
  }
}

// ── Grid View ──────────────────────────────────────────────────────────────
function renderGridView() {
  const { gridYear: y, gridMonth: m } = S;
  document.getElementById('calendar-month-label').textContent = `${y} 年 ${m + 1} 月`;

  const eventMap = {};
  S.events.forEach(e => {
    const start = new Date(e.start_date + 'T00:00:00');
    const end   = e.end_date ? new Date(e.end_date + 'T00:00:00') : start;
    const cur   = new Date(start);
    while (cur <= end) {
      if (cur.getFullYear() === y && cur.getMonth() === m) {
        const d = cur.getDate();
        (eventMap[d] = eventMap[d] || []).push(e);
      }
      cur.setDate(cur.getDate() + 1);
    }
  });

  const today      = new Date();
  const isThisMonth = today.getFullYear() === y && today.getMonth() === m;
  const todayDate   = today.getDate();
  const firstDay    = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  let cells = '<div class="cal-empty"></div>'.repeat(firstDay);
  for (let d = 1; d <= daysInMonth; d++) {
    const evs  = eventMap[d] || [];
    const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const isToday   = isThisMonth && d === todayDate;
    const isSelected = S.selectedDay === dateStr;
    const dots = evs.slice(0, 3).map(e => {
      const c = (TYPE_CONFIG[e.type] || TYPE_CONFIG['雜務']).color;
      return `<span class="cal-dot" style="background:${c}"></span>`;
    }).join('');
    cells += `<div class="cal-cell${isToday ? ' today' : ''}${isSelected ? ' selected' : ''}"
      data-date="${dateStr}" onclick="selectDay('${dateStr}')">
      <span class="cal-num">${d}</span>
      <div class="cal-dots">${dots}</div>
    </div>`;
  }
  document.getElementById('calendar-grid').innerHTML = cells;

  const dayPanel = document.getElementById('day-events');
  if (S.selectedDay) {
    renderDayEvents(S.selectedDay, dayPanel);
  } else {
    dayPanel.innerHTML = '';
  }
}

function selectDay(dateStr) {
  S.selectedDay = S.selectedDay === dateStr ? null : dateStr;
  renderGridView();
}

function renderDayEvents(dateStr, container) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const evs = S.events.filter(e => {
    const s = new Date(e.start_date + 'T00:00:00');
    const en = e.end_date ? new Date(e.end_date + 'T00:00:00') : s;
    return target >= s && target <= en;
  });

  const isEditor = Auth.isEditor();
  if (evs.length === 0) {
    container.innerHTML = `<p class="day-empty">${m} 月 ${d} 日 沒有事件</p>`;
    return;
  }
  container.innerHTML = `<p class="day-header">${m} 月 ${d} 日</p>` +
    evs.map(e => eventItemHTML(e, isEditor)).join('');
  attachEventListeners(container);
}

// ── Wishlist View ──────────────────────────────────────────────────────────
function renderWishlist() {
  const container = document.getElementById('wishlist-list');
  if (S.wishlist.length === 0) {
    container.innerHTML = '<div class="empty-state">還沒有想去的地方<br>點右下角 <strong>+</strong> 新增</div>';
    return;
  }

  const active = S.wishlist.filter(w => !w.completed);
  const done   = S.wishlist.filter(w => w.completed);
  const isEditor = Auth.isEditor();

  let html = active.map(w => wishItemHTML(w, isEditor)).join('');
  if (done.length > 0) {
    html += '<div class="month-header">已去過</div>';
    html += done.map(w => wishItemHTML(w, isEditor)).join('');
  }
  container.innerHTML = html;

  container.querySelectorAll('.wish-item').forEach(el => {
    el.querySelector('.event-checkbox')?.addEventListener('click', () => {
      if (isEditor) toggleWishComplete(el.dataset.id, el.dataset.completed === 'true');
    });
    el.querySelector('.event-menu')?.addEventListener('click', ev => {
      ev.stopPropagation();
      showWishMenu(el.dataset.id);
    });
  });
}

// ── HTML Builders ──────────────────────────────────────────────────────────
function eventItemHTML(e, isEditor) {
  const cfg = TYPE_CONFIG[e.type] || TYPE_CONFIG['雜務'];
  const WD  = ['日', '一', '二', '三', '四', '五', '六'];
  const s   = new Date(e.start_date + 'T00:00:00');
  let dateStr = `${s.getMonth() + 1}/${String(s.getDate()).padStart(2, '0')} (${WD[s.getDay()]})`;
  if (e.end_date && e.end_date !== e.start_date) {
    const en = new Date(e.end_date + 'T00:00:00');
    dateStr += `–${en.getMonth() + 1}/${String(en.getDate()).padStart(2, '0')} (${WD[en.getDay()]})`;
  }
  if (e.event_time) {
    dateStr += ` ${e.event_time.slice(0, 5)}`;
    if (e.event_time_end) dateStr += `–${e.event_time_end.slice(0, 5)}`;
  }

  return `<div class="event-item${e.completed ? ' completed' : ''}" data-id="${e.id}" data-completed="${e.completed}">
    <div class="event-checkbox${e.completed ? ' checked' : ''}" style="--tc:${cfg.color}">
      ${e.completed ? '<svg viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}
    </div>
    <div class="event-body">
      <div class="event-row1">
        <span class="event-date">${dateStr}</span>
        <span class="event-title">${escapeHtml(e.title)}</span>
      </div>
      <div class="event-row2">
        <span class="event-badge" style="color:${cfg.color};background:${cfg.bg}">${escapeHtml(e.type)}</span>
        ${e.notes ? `<span class="event-notes">${escapeHtml(e.notes)}</span>` : ''}
      </div>
    </div>
    ${isEditor ? `<button class="event-menu" aria-label="選項">•••</button>` : ''}
  </div>`;
}

function wishItemHTML(w, isEditor) {
  return `<div class="event-item wish-item${w.completed ? ' completed' : ''}" data-id="${w.id}" data-completed="${w.completed}">
    <div class="event-checkbox${w.completed ? ' checked' : ''}" style="--tc:#FF9F0A">
      ${w.completed ? '<svg viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}
    </div>
    <div class="event-body">
      <div class="event-row1">
        <span class="event-title">${escapeHtml(w.name)}</span>
      </div>
      <div class="event-row2">
        ${w.url ? `<a class="wish-link" href="${safeUrl(w.url)}" target="_blank" rel="noopener noreferrer">🔗 查看連結</a>` : ''}
        ${w.notes ? `<span class="event-notes">${escapeHtml(w.notes)}</span>` : ''}
        ${w.scheduled_event_id ? `<span class="wish-scheduled-badge">已排入行事曆</span>` : ''}
      </div>
    </div>
    ${isEditor ? `<button class="event-menu" aria-label="選項">•••</button>` : ''}
  </div>`;
}

function attachEventListeners(container) {
  const isEditor = Auth.isEditor();
  container.querySelectorAll('.event-item').forEach(el => {
    el.querySelector('.event-checkbox')?.addEventListener('click', () => {
      if (isEditor) toggleComplete(el.dataset.id, el.dataset.completed === 'true');
    });
    el.querySelector('.event-menu')?.addEventListener('click', ev => {
      ev.stopPropagation();
      showEventMenu(el.dataset.id);
    });
  });
}

// ── Toggle Complete ────────────────────────────────────────────────────────
function toggleComplete(id, was) {
  const ev = S.events.find(e => e.id === id);
  if (!ev) return;
  ev.completed = !was;           // 樂觀更新：先改畫面
  render();
  Api.write('fc_events', 'update', { completed: !was }, id)
    .catch(() => { ev.completed = was; render(); showToast('操作失敗', true); });
}

function toggleWishComplete(id, was) {
  const w = S.wishlist.find(w => w.id === id);
  if (!w) return;
  w.completed = !was;
  render();
  Api.write('fc_wishlist', 'update', { completed: !was }, id)
    .catch(() => { w.completed = was; render(); showToast('操作失敗', true); });
}

// ── Menus ──────────────────────────────────────────────────────────────────
function showEventMenu(id) {
  const ev = S.events.find(e => e.id === id);
  if (!ev) return;
  showActionSheet([
    { label: ev.completed ? '取消完成' : '標記完成', fn: () => toggleComplete(id, ev.completed) },
    { label: '編輯',          fn: () => openEditEvent(ev)        },
    { label: '移至想去清單',  fn: () => moveEventToWishlist(ev)  },
    { label: '刪除',          fn: () => deleteEvent(id), danger: true },
  ]);
}

async function moveEventToWishlist(ev) {
  if (!confirm(`將「${ev.title}」移至想去清單？`)) return;
  // 兩次寫入分開處理:建立想去項目失敗就整個中止;項目建好之後才失敗的話,
  // 項目是真的存在了,不能回報「失敗」誤導使用者去重做一次。
  let r;
  try {
    r = await Api.write('fc_wishlist', 'insert', {
      name: ev.title,
      notes: ev.notes || null,
    });
  } catch (err) {
    showToast('移至想去清單失敗：' + err.message, true);
    return;
  }
  S.wishlist.unshift(r.data);

  // 刪除原事件;這步失敗不影響已建立的想去項目
  let evDeleted = true;
  try {
    await Api.write('fc_events', 'delete', null, ev.id);
    S.events = S.events.filter(e => e.id !== ev.id);
  } catch (err) {
    evDeleted = false;
    console.error('moveEventToWishlist: 刪除原事件失敗', err.message);
  }

  render();
  showToast(
    evDeleted ? '已移至想去清單 ✓'
              : '已加入想去清單,但原事件沒刪除成功,請手動刪除',
    !evDeleted
  );
}

function showWishMenu(id) {
  const w = S.wishlist.find(w => w.id === id);
  if (!w) return;
  showActionSheet([
    { label: w.completed ? '取消完成' : '標記完成', fn: () => toggleWishComplete(id, w.completed) },
    { label: '排入行事曆', fn: () => openScheduleModal(w) },
    { label: '編輯',       fn: () => openEditWish(w)      },
    { label: '刪除',       fn: () => deleteWish(id), danger: true },
  ]);
}

function showActionSheet(items) {
  const el = document.createElement('div');
  el.className = 'action-sheet-wrap';
  el.innerHTML = `
    <div class="as-overlay"></div>
    <div class="as-sheet">
      ${items.map((it, i) => `<button class="as-btn${it.danger ? ' danger' : ''}" data-i="${i}">${it.label}</button>`).join('')}
      <button class="as-btn as-cancel">取消</button>
    </div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('open'));

  const close = () => {
    el.classList.remove('open');
    setTimeout(() => el.remove(), 280);
  };
  el.querySelector('.as-overlay').onclick = close;
  el.querySelector('.as-cancel').onclick  = close;
  el.querySelectorAll('[data-i]').forEach(btn => {
    btn.onclick = () => { close(); items[+btn.dataset.i].fn(); };
  });
}

// ── Delete ─────────────────────────────────────────────────────────────────
function deleteEvent(id) {
  if (!confirm('確定要刪除這個事件？')) return;
  const backup = [...S.events];
  S.events = S.events.filter(e => e.id !== id);
  render();
  Api.write('fc_events', 'delete', null, id)
    .catch(() => { S.events = backup; render(); showToast('刪除失敗', true); });
}

function deleteWish(id) {
  if (!confirm('確定要刪除這個地點？')) return;
  const backup = [...S.wishlist];
  S.wishlist = S.wishlist.filter(w => w.id !== id);
  render();
  Api.write('fc_wishlist', 'delete', null, id)
    .catch(() => { S.wishlist = backup; render(); showToast('刪除失敗', true); });
}

// ── Modals ─────────────────────────────────────────────────────────────────
// 每次開啟都取消上次尚未完成的聚焦或關閉動作。
const modalRuns = new WeakMap();
function openModal(id, focusId) {
  const m = document.getElementById(id);
  const sheet = m.querySelector('.modal-sheet');
  modalRuns.get(m)?.abort();
  const run = new AbortController();
  modalRuns.set(m, run);
  const cancel = () => run.abort();
  m.addEventListener('pointerdown', cancel, {signal: run.signal});
  m.addEventListener('focusin', cancel, {signal: run.signal});
  m.classList.remove('hidden');
  sheet.scrollTop = 0;
  m.classList.add('open');
  if (!focusId) return;
  const transitions = sheet.getAnimations().filter(a => a.transitionProperty === 'transform');
  Promise.allSettled(transitions.map(a => a.finished)).then(() => {
    requestAnimationFrame(() => {
      if (run.signal.aborted || !m.classList.contains('open')) return;
      document.getElementById(focusId).focus({preventScroll:true});
    });
  });
}

function closeModal(id) {
  const m = document.getElementById(id);
  modalRuns.get(m)?.abort();
  if (m.contains(document.activeElement)) document.activeElement.blur();
  m.classList.remove('open');
  const run = new AbortController();
  modalRuns.set(m, run);
  setTimeout(() => {
    if (!run.signal.aborted) m.classList.add('hidden');
  }, 300);
}

// ── Modal 把手拖曳關閉(彈簧物理 damping 0.8 / response 0.3,Apple design)──
(() => {
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('.modal-handle').forEach(handle => {
    const sheet = handle.closest('.modal-sheet');
    const modal = handle.closest('.modal');
    if (!sheet || !modal) return;
    let drag = false, y = 0, py0 = 0, lastY = 0, lastT = 0, vel = 0, raf = null;
    const apply  = () => { sheet.style.transform = `translateY(${y}px)`; };
    const rubber = (over, dim, c = 0.55) => (over * dim * c) / (dim + c * Math.abs(over));
    function spring(target, v0, done) {
      cancelAnimationFrame(raf);
      const zeta = 0.8, omega = 2 * Math.PI / 0.3;
      let x = y, v = v0 || 0, last = performance.now();
      function step(now) {
        const dt = Math.min(0.032, (now - last) / 1000); last = now;
        const a = -omega * omega * (x - target) - 2 * zeta * omega * v;
        v += a * dt; x += v * dt;
        y = x; apply();
        if (Math.abs(x - target) < 0.3 && Math.abs(v) < 0.3) { y = target; apply(); done && done(); return; }
        raf = requestAnimationFrame(step);
      }
      raf = requestAnimationFrame(step);
    }
    handle.addEventListener('pointerdown', e => {
      if (REDUCE) return;
      drag = true; cancelAnimationFrame(raf);
      sheet.style.transition = 'none';   // 拖曳期間停用 CSS transition,1:1 追蹤
      y = 0; py0 = e.clientY; lastY = e.clientY; lastT = performance.now(); vel = 0;
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', e => {
      if (!drag) return;
      const now = performance.now(), dt = now - lastT;
      if (dt > 0) { vel = (e.clientY - lastY) / dt * 1000; lastY = e.clientY; lastT = now; }
      let ny = e.clientY - py0;
      if (ny < 0) ny = rubber(ny, sheet.offsetHeight);  // 往上超過頂端 → 橡皮筋阻力
      y = ny; apply();
    });
    const end = () => {
      if (!drag) return; drag = false;
      const h = sheet.offsetHeight + 40;
      const rate = 0.99;
      const projected = y + (vel / 1000) * rate / (1 - rate) * 16;  // 動量投射
      if (projected > h * 0.35) {
        modal.classList.remove('open');
        if (modal.contains(document.activeElement)) document.activeElement.blur();
        spring(h, vel / 60, () => {
          modal.classList.add('hidden');
          sheet.style.transform = ''; sheet.style.transition = '';
        });
      } else {
        spring(0, vel / 60, () => { sheet.style.transform = ''; sheet.style.transition = ''; });
      }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
})();

// Event Modal
function openAddEvent(prefilledDate = null) {
  document.getElementById('event-modal-title').textContent = '新增事件';
  document.getElementById('event-id').value        = '';
  document.getElementById('event-title').value     = '';
  document.getElementById('event-start').value     = prefilledDate || todayStr();
  document.getElementById('event-end').value       = '';
  document.getElementById('event-time').value      = '';
  document.getElementById('event-time-end').value  = '';
  document.getElementById('event-notes').value     = '';
  document.querySelectorAll('.type-btn').forEach(b => b.classList.remove('active'));
  document.querySelector('.type-btn[data-type="家庭出遊"]').classList.add('active');
  openModal('event-modal', 'event-title');
}

function openEditEvent(ev) {
  document.getElementById('event-modal-title').textContent = '編輯事件';
  document.getElementById('event-id').value         = ev.id;
  document.getElementById('event-title').value      = ev.title;
  document.getElementById('event-start').value      = ev.start_date;
  document.getElementById('event-end').value        = ev.end_date   || '';
  document.getElementById('event-time').value       = ev.event_time     ? ev.event_time.slice(0, 5)     : '';
  document.getElementById('event-time-end').value   = ev.event_time_end ? ev.event_time_end.slice(0, 5) : '';
  document.getElementById('event-notes').value      = ev.notes      || '';
  document.querySelectorAll('.type-btn').forEach(b => b.classList.toggle('active', b.dataset.type === ev.type));
  openModal('event-modal');
}

async function saveEvent() {
  const id      = document.getElementById('event-id').value;
  const title   = document.getElementById('event-title').value.trim();
  const start   = document.getElementById('event-start').value;
  const end     = document.getElementById('event-end').value;
  const time    = document.getElementById('event-time').value;
  const timeEnd = document.getElementById('event-time-end').value;
  const notes   = document.getElementById('event-notes').value.trim();
  const typeBtn = document.querySelector('.type-btn.active');

  if (!title)   { showToast('請輸入標題', true); return; }
  if (!start)   { showToast('請選擇開始日期', true); return; }
  if (!typeBtn) { showToast('請選擇類型', true); return; }

  const data = {
    title,
    type: typeBtn.dataset.type,
    start_date:     start,
    end_date:       end     || null,
    event_time:     time    || null,
    event_time_end: timeEnd || null,
    notes:          notes   || null,
  };

  if (id) {
    const i = S.events.findIndex(e => e.id === id);
    const backup = i >= 0 ? { ...S.events[i] } : null;
    if (i >= 0) S.events[i] = { ...S.events[i], ...data };
    S.events.sort((a, b) => a.start_date.localeCompare(b.start_date));
    closeModal('event-modal');
    render();
    Api.write('fc_events', 'update', data, id)
      .then(r => {
        const j = S.events.findIndex(e => e.id === id);
        if (j >= 0) { S.events[j] = r.data; render(); }
      })
      .catch(() => {
        const j = S.events.findIndex(e => e.id === id);
        if (j >= 0 && backup) { S.events[j] = backup; S.events.sort((a, b) => a.start_date.localeCompare(b.start_date)); }
        render(); showToast('儲存失敗', true);
      });
  } else {
    // 新增：先用暫時 ID 插入，收到回應後換成真實 ID
    const tempId = `_tmp_${Date.now()}`;
    const tempEvent = { id: tempId, ...data, completed: false, created_at: new Date().toISOString() };
    S.events.push(tempEvent);
    S.events.sort((a, b) => a.start_date.localeCompare(b.start_date));
    closeModal('event-modal');
    render();
    Api.write('fc_events', 'insert', data)
      .then(r => {
        const idx = S.events.findIndex(e => e.id === tempId);
        if (idx >= 0) S.events[idx] = r.data;
        render();
      })
      .catch(() => {
        S.events = S.events.filter(e => e.id !== tempId);
        render(); showToast('儲存失敗', true);
      });
  }
}

// Wish Modal
function openAddWish() {
  document.getElementById('wish-modal-title').textContent = '新增想去地點';
  document.getElementById('wish-id').value    = '';
  document.getElementById('wish-name').value  = '';
  document.getElementById('wish-url').value   = '';
  document.getElementById('wish-notes').value = '';
  openModal('wish-modal', 'wish-name');
}

function openEditWish(w) {
  document.getElementById('wish-modal-title').textContent = '編輯地點';
  document.getElementById('wish-id').value    = w.id;
  document.getElementById('wish-name').value  = w.name;
  document.getElementById('wish-url').value   = w.url   || '';
  document.getElementById('wish-notes').value = w.notes || '';
  openModal('wish-modal');
}

async function saveWish() {
  const id    = document.getElementById('wish-id').value;
  const name  = document.getElementById('wish-name').value.trim();
  const url   = document.getElementById('wish-url').value.trim();
  const notes = document.getElementById('wish-notes').value.trim();

  if (!name) { showToast('請輸入地點名稱', true); return; }

  const data = { name, url: url || null, notes: notes || null };

  if (id) {
    const i = S.wishlist.findIndex(w => w.id === id);
    const backup = i >= 0 ? { ...S.wishlist[i] } : null;
    if (i >= 0) S.wishlist[i] = { ...S.wishlist[i], ...data };
    closeModal('wish-modal');
    render();
    Api.write('fc_wishlist', 'update', data, id)
      .then(r => { if (i >= 0) S.wishlist[i] = { ...S.wishlist[i], ...r.data }; })
      .catch(() => {
        if (i >= 0 && backup) S.wishlist[i] = backup;
        render(); showToast('儲存失敗', true);
      });
  } else {
    const tempId = `_tmp_${Date.now()}`;
    S.wishlist.unshift({ id: tempId, ...data, completed: false, created_at: new Date().toISOString() });
    closeModal('wish-modal');
    render();
    Api.write('fc_wishlist', 'insert', data)
      .then(r => {
        const idx = S.wishlist.findIndex(w => w.id === tempId);
        if (idx >= 0) S.wishlist[idx] = r.data;
        render();
      })
      .catch(() => {
        S.wishlist = S.wishlist.filter(w => w.id !== tempId);
        render(); showToast('儲存失敗', true);
      });
  }
}

// Schedule Modal
function openScheduleModal(w) {
  document.getElementById('sched-wish-id').value        = w.id;
  document.getElementById('sched-wish-name').textContent = `「${w.name}」`;
  document.getElementById('sched-date').value           = '';
  document.getElementById('sched-end-date').value       = '';
  document.getElementById('sched-time').value           = '';
  document.getElementById('sched-time-end').value       = '';
  document.getElementById('sched-notes').value          = w.notes || '';
  // 預設類型：家庭出遊
  document.querySelectorAll('#sched-type-picker .type-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.type === '家庭出遊');
  });
  openModal('schedule-modal');
}

async function scheduleWish() {
  const wishId   = document.getElementById('sched-wish-id').value;
  const date     = document.getElementById('sched-date').value;
  const endDate  = document.getElementById('sched-end-date').value;
  const time     = document.getElementById('sched-time').value;
  const timeEnd  = document.getElementById('sched-time-end').value;
  const notes    = document.getElementById('sched-notes').value.trim();
  const typeBtn  = document.querySelector('#sched-type-picker .type-btn.active');

  if (!date) { showToast('請選擇日期', true); return; }

  const w = S.wishlist.find(w => w.id === wishId);
  if (!w) return;

  // 兩次寫入分開處理:建立事件失敗就整個中止;事件建好之後才失敗的話,
  // 事件是真的存在了,不能回報「失敗」誤導使用者去重做一次。
  const evData = {
    title: w.name,
    type: typeBtn?.dataset.type || '家庭出遊',
    start_date:     date,
    end_date:       endDate  || null,
    event_time:     time     || null,
    event_time_end: timeEnd  || null,
    notes:          notes    || null,
  };

  let evRes;
  try {
    evRes = await Api.write('fc_events', 'insert', evData);
  } catch (err) {
    showToast('排入行事曆失敗：' + err.message, true);
    return;
  }
  S.events.push(evRes.data);
  S.events.sort((a, b) => a.start_date.localeCompare(b.start_date));

  // 排入後從想去清單移除;這步失敗不影響已建立的事件
  let wishRemoved = true;
  try {
    await Api.write('fc_wishlist', 'delete', null, wishId);
    S.wishlist = S.wishlist.filter(w => w.id !== wishId);
  } catch (err) {
    wishRemoved = false;
    console.error('scheduleWish: 移除想去清單失敗', err.message);
  }

  closeModal('schedule-modal');
  // 切回行事曆清單視圖
  S.tab  = 'calendar';
  S.view = 'list';
  document.querySelectorAll('.tab').forEach(el => el.classList.toggle('active', el.dataset.tab === 'calendar'));
  document.getElementById('btn-list').classList.add('active');
  document.getElementById('btn-grid').classList.remove('active');
  document.getElementById('list-view').classList.remove('hidden');
  document.getElementById('grid-view').classList.add('hidden');
  document.getElementById('view-toggle-bar').classList.remove('hidden');
  render();
  showToast(
    wishRemoved ? '已排入行事曆並從清單移除 ✓'
                : '已排入行事曆,但想去清單沒移除成功,請手動刪除',
    !wishRemoved
  );
}

// ── Foodmap ────────────────────────────────────────────────────────────────
let foodMap = null;
let foodMarkers = {};
let foodMapFitted = false;
let placeDraft = { lat: null, lng: null, address: null };  // place-modal 的解析結果暫存
let rateStars = 0;
let ratePrice = 0;     // 評分 modal 的人均價位 1–5,0 = 未選
let placePrice = 0;    // 店家 modal 的人均價位(新增時的預估)
let pinPickId = null;  // 「在地圖上點選位置」模式中的店家 id

function ensureFoodMap() {
  if (foodMap) return;
  foodMap = L.map('foodmap-map');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(foodMap);
  foodMap.setView([23.97, 120.98], 7);  // 預設:台灣全島
  foodMap.on('click', e => {
    if (!pinPickId) return;
    setPlacePosition(pinPickId, e.latlng.lat, e.latlng.lng);
    pinPickId = null;
  });

  // 定位到我的位置按鈕(掛在縮放鈕下方)
  const locateCtrl = L.control({ position: 'topleft' });
  locateCtrl.onAdd = () => {
    const btn = L.DomUtil.create('button', 'locate-btn');
    btn.type = 'button';
    btn.innerHTML = '📍';
    btn.title = '定位到我的位置';
    L.DomEvent.disableClickPropagation(btn);
    btn.onclick = locateMe;
    return btn;
  };
  locateCtrl.addTo(foodMap);
}

let myLocMarker = null;

function locateMe() {
  if (!navigator.geolocation) { showToast('此裝置不支援定位', true); return; }
  showToast('定位中…');
  navigator.geolocation.getCurrentPosition(
    pos => {
      const { latitude: lat, longitude: lng } = pos.coords;
      if (myLocMarker) myLocMarker.remove();
      myLocMarker = L.circleMarker([lat, lng], {
        radius: 8, color: '#fff', weight: 2.5, fillColor: '#0a84ff', fillOpacity: 1,
      }).addTo(foodMap).bindPopup('我在這裡');
      foodMap.flyTo([lat, lng], Math.max(foodMap.getZoom(), 15), { duration: 0.8 });
    },
    () => showToast('無法取得位置,請確認已允許定位權限', true),
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function placeIcon(p) {
  return L.divIcon({
    className: 'place-pin-wrap',
    html: `<div class="place-pin${p.eaten ? ' pin-eaten' : ''}">${CAT_CONFIG[(p.categories || [])[0]] || '🍽️'}</div>`,
    iconSize: [34, 43],
    iconAnchor: [17, 43],
    popupAnchor: [0, -46],
  });
}

function filteredPlaces() {
  return S.places.filter(p => {
    if (S.foodFilter.status === 'todo'  &&  p.eaten) return false;
    if (S.foodFilter.status === 'eaten' && !p.eaten) return false;
    if (S.foodFilter.category && !(p.categories || []).includes(S.foodFilter.category)) return false;
    return true;
  });
}

function starsHTML(rating) {
  return `<span class="place-stars">${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}</span>`;
}

function renderFoodmap() {
  ensureFoodMap();
  // 容器剛從 hidden 變可見,Leaflet 需要重新量尺寸
  requestAnimationFrame(() => foodMap.invalidateSize());

  document.querySelectorAll('#status-chips .chip').forEach(b =>
    b.classList.toggle('active', b.dataset.status === S.foodFilter.status));
  document.querySelectorAll('#cat-chips .chip').forEach(b =>
    b.classList.toggle('active', b.dataset.cat === S.foodFilter.category));

  const list = filteredPlaces();
  const isEditor = Auth.isEditor();

  Object.values(foodMarkers).forEach(m => m.remove());
  foodMarkers = {};
  const located = list.filter(p => p.lat != null && p.lng != null);
  located.forEach(p => {
    const m = L.marker([p.lat, p.lng], { icon: placeIcon(p) }).addTo(foodMap);
    m.bindPopup(placePopupHTML(p));
    m.on('click', () => highlightPlaceCard(p.id));
    foodMarkers[p.id] = m;
  });

  if (!foodMapFitted && located.length > 0) {
    foodMap.fitBounds(located.map(p => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 15 });
    foodMapFitted = true;
  }

  const container = document.getElementById('places-list');
  if (S.places.length === 0) {
    container.innerHTML = '<div class="empty-state">還沒有想吃的店家<br>點右下角 <strong>+</strong> 貼上 Google Maps 連結新增</div>';
    return;
  }
  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state">沒有符合篩選的店家</div>';
    return;
  }
  container.innerHTML = list.map(p => placeItemHTML(p, isEditor)).join('');
  container.querySelectorAll('.place-item').forEach(el => {
    el.addEventListener('click', () => focusPlace(el.dataset.id));
    el.querySelector('.place-nav')?.addEventListener('click', ev => ev.stopPropagation());
    el.querySelector('.event-menu')?.addEventListener('click', ev => {
      ev.stopPropagation();
      showPlaceMenu(el.dataset.id);
    });
  });
}

function placeItemHTML(p, isEditor) {
  const cats = p.categories || [];
  const emoji = CAT_CONFIG[cats[0]] || '🍽️';
  return `<div class="event-item place-item" data-id="${p.id}">
    <div class="place-cat-emoji">${emoji}</div>
    <div class="event-body">
      <div class="event-row1">
        <span class="event-title">${escapeHtml(p.name)}</span>
        ${p.eaten && p.rating ? starsHTML(p.rating) : ''}
      </div>
      ${p.address ? `<div class="place-address">📍 ${escapeHtml(p.address)}</div>` : ''}
      <div class="event-row2">
        <span class="${p.eaten ? 'place-badge-eaten' : 'place-badge-todo'}">${p.eaten ? '已吃' : '待吃'}</span>
        ${cats.length > 1 ? `<span class="place-cats">${cats.map(c => CAT_CONFIG[c] || '').join('')}</span>` : ''}
        ${PRICE_LEVELS[p.price_level] ? `<span class="place-price">${PRICE_LEVELS[p.price_level].sym} ${PRICE_LEVELS[p.price_level].label}</span>` : ''}
        ${p.gmaps_url ? `<a class="wish-link place-nav" href="${safeUrl(p.gmaps_url)}" target="_blank" rel="noopener noreferrer">🧭 導航</a>` : ''}
        ${p.lat == null ? '<span class="place-nopin">未定位</span>' : ''}
      </div>
      ${p.eaten && p.review ? `<div class="event-notes">「${escapeHtml(p.review)}」</div>` : ''}
      ${p.notes ? `<div class="event-notes">${escapeHtml(p.notes)}</div>` : ''}
    </div>
    ${isEditor ? `<button class="event-menu" aria-label="選項">•••</button>` : ''}
  </div>`;
}

function placePopupHTML(p) {
  const stars = p.eaten && p.rating ? '<br>' + starsHTML(p.rating) : '';
  const nav = p.gmaps_url
    ? `<br><a href="${safeUrl(p.gmaps_url)}" target="_blank" rel="noopener noreferrer">🧭 導航</a>` : '';
  return `<div class="place-popup"><b>${escapeHtml(p.name)}</b>${stars}${nav}</div>`;
}

// 點清單卡片 → 地圖飛過去開氣泡
function focusPlace(id) {
  const p = S.places.find(x => x.id === id);
  if (!p) return;
  const m = foodMarkers[id];
  if (!m) {
    if (p.lat == null) showToast('這家店還沒有定位', true);
    return;
  }
  scrollRoot().scrollTo({ top: 0, behavior: 'smooth' });
  foodMap.flyTo([p.lat, p.lng], Math.max(foodMap.getZoom(), 16), { duration: 0.6 });
  m.openPopup();
}

// 點地圖 pin → 清單捲到該店並亮一下
function highlightPlaceCard(id) {
  const el = document.querySelector(`.place-item[data-id="${id}"]`);
  if (!el) return;
  scrollToRow(el, 'smooth');
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1200);
}

function showPlaceMenu(id) {
  const p = S.places.find(x => x.id === id);
  if (!p) return;
  const items = [];
  if (p.eaten) {
    items.push({ label: '改評分/心得', fn: () => openRateModal(p) });
    items.push({ label: '改回待吃',    fn: () => revertPlaceTodo(id) });
  } else {
    items.push({ label: '標記已吃＆評分', fn: () => openRateModal(p) });
  }
  items.push({ label: p.lat == null ? '在地圖上點選位置' : '重新定位（點地圖）', fn: () => startPinPick(id) });
  items.push({ label: '編輯', fn: () => openEditPlace(p) });
  items.push({ label: '刪除', fn: () => deletePlace(id), danger: true });
  showActionSheet(items);
}

function startPinPick(id) {
  pinPickId = id;
  scrollRoot().scrollTo({ top: 0, behavior: 'smooth' });
  showToast('請在地圖上點一下店家位置');
}

function setPlacePosition(id, lat, lng) {
  const p = S.places.find(x => x.id === id);
  if (!p) return;
  const backup = { lat: p.lat, lng: p.lng };
  p.lat = lat;
  p.lng = lng;
  renderFoodmap();
  Api.write('fc_places', 'update', { lat, lng }, id)
    .then(() => showToast('位置已更新 ✓'))
    .catch(() => {
      p.lat = backup.lat; p.lng = backup.lng;
      renderFoodmap(); showToast('更新失敗', true);
    });
}

// Place Modal
function openAddPlace() {
  document.getElementById('place-modal-title').textContent = '新增店家';
  document.getElementById('place-id').value    = '';
  document.getElementById('place-url').value   = '';
  document.getElementById('place-name').value  = '';
  document.getElementById('place-notes').value = '';
  document.getElementById('place-resolve-hint').textContent = '在 Google Maps 按「分享」複製連結,貼上後按「解析」';
  placeDraft = { lat: null, lng: null, address: null };
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
  setPlacePrice(0);
  openModal('place-modal');
}

function openEditPlace(p) {
  document.getElementById('place-modal-title').textContent = '編輯店家';
  document.getElementById('place-id').value    = p.id;
  document.getElementById('place-url').value   = p.gmaps_url || '';
  document.getElementById('place-name').value  = p.name;
  document.getElementById('place-notes').value = p.notes || '';
  document.getElementById('place-resolve-hint').textContent = p.address ? `📍 ${p.address}` : '';
  placeDraft = { lat: p.lat, lng: p.lng, address: p.address };
  document.querySelectorAll('.cat-btn').forEach(b => b.classList.toggle('active', (p.categories || []).includes(b.dataset.cat)));
  setPlacePrice(p.price_level || 0);
  openModal('place-modal');
}

async function resolvePlaceUrl() {
  const url  = document.getElementById('place-url').value.trim();
  const hint = document.getElementById('place-resolve-hint');
  const btn  = document.getElementById('place-resolve-btn');
  if (!url) { showToast('請先貼上 Google Maps 連結', true); return; }

  btn.disabled = true;
  btn.textContent = '解析中';
  hint.textContent = '解析中…';
  try {
    const r = await Api.resolvePlace(url);
    if (r.name) document.getElementById('place-name').value = r.name;
    placeDraft = { lat: r.lat, lng: r.lng, address: r.address };
    if (r.lat != null) {
      hint.textContent = `📍 ${r.address || `已定位（${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}）`}`;
    } else if (r.name) {
      hint.textContent = '⚠️ 抓不到座標,儲存後可用選單「在地圖上點選位置」補定位';
    } else {
      hint.textContent = '⚠️ 解析不到資料,請手動輸入店名';
    }
  } catch (err) {
    hint.textContent = `⚠️ ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = '解析';
  }
}

async function savePlace() {
  const id    = document.getElementById('place-id').value;
  const name  = document.getElementById('place-name').value.trim();
  const url   = document.getElementById('place-url').value.trim();
  const notes = document.getElementById('place-notes').value.trim();
  const cats = [...document.querySelectorAll('.cat-btn.active')].map(b => b.dataset.cat);

  if (!name)        { showToast('請輸入店名', true); return; }
  if (!cats.length) { showToast('請至少選一個分類', true); return; }

  const data = {
    name,
    categories: cats,
    gmaps_url: url || null,
    address:   placeDraft.address,
    lat:       placeDraft.lat,
    lng:       placeDraft.lng,
    notes:     notes || null,
    price_level: placePrice || null,
  };

  if (id) {
    const i = S.places.findIndex(p => p.id === id);
    const backup = i >= 0 ? { ...S.places[i] } : null;
    if (i >= 0) S.places[i] = { ...S.places[i], ...data };
    closeModal('place-modal');
    render();
    Api.write('fc_places', 'update', data, id)
      .then(r => { if (i >= 0) { S.places[i] = r.data; render(); } })
      .catch(() => {
        if (i >= 0 && backup) S.places[i] = backup;
        render(); showToast('儲存失敗', true);
      });
  } else {
    const tempId = `_tmp_${Date.now()}`;
    S.places.unshift({ id: tempId, ...data, eaten: false, rating: null, review: null, created_at: new Date().toISOString() });
    closeModal('place-modal');
    render();
    if (data.lat != null && foodMap) foodMap.flyTo([data.lat, data.lng], 15, { duration: 0.6 });
    Api.write('fc_places', 'insert', data)
      .then(r => {
        const idx = S.places.findIndex(p => p.id === tempId);
        if (idx >= 0) S.places[idx] = r.data;
        render();
      })
      .catch(() => {
        S.places = S.places.filter(p => p.id !== tempId);
        render(); showToast('儲存失敗', true);
      });
  }
}

// Rate Modal(標記已吃 + 評分)
function openRateModal(p) {
  document.getElementById('rate-place-id').value = p.id;
  document.getElementById('rate-place-name').textContent = `「${p.name}」`;
  document.getElementById('rate-review').value = p.review || '';
  setStars(p.rating || 0);
  setPrice(p.price_level || 0);
  openModal('rate-modal');
}

function setStars(n) {
  rateStars = n;
  document.querySelectorAll('#star-picker button').forEach(b =>
    b.classList.toggle('lit', +b.dataset.star <= n));
}

function setPrice(n) {
  ratePrice = n;
  document.querySelectorAll('.price-btn').forEach(b =>
    b.classList.toggle('active', +b.dataset.level === n));
}

function setPlacePrice(n) {
  placePrice = n;
  document.querySelectorAll('.pprice-btn').forEach(b =>
    b.classList.toggle('active', +b.dataset.level === n));
}

function saveRating() {
  const id     = document.getElementById('rate-place-id').value;
  const review = document.getElementById('rate-review').value.trim();
  if (!rateStars) { showToast('請點星星評分', true); return; }

  const p = S.places.find(x => x.id === id);
  if (!p) return;
  const backup = { eaten: p.eaten, rating: p.rating, review: p.review, price_level: p.price_level };
  p.eaten  = true;
  p.rating = rateStars;
  p.review = review || null;
  p.price_level = ratePrice || null;
  closeModal('rate-modal');
  render();
  Api.write('fc_places', 'update', { eaten: true, rating: rateStars, review: review || null, price_level: ratePrice || null }, id)
    .then(() => showToast('已標記吃過 ✓'))
    .catch(() => { Object.assign(p, backup); render(); showToast('儲存失敗', true); });
}

function revertPlaceTodo(id) {
  const p = S.places.find(x => x.id === id);
  if (!p) return;
  p.eaten = false;  // 保留 rating/review,之後再標已吃可沿用
  render();
  Api.write('fc_places', 'update', { eaten: false }, id)
    .catch(() => { p.eaten = true; render(); showToast('操作失敗', true); });
}

function deletePlace(id) {
  if (!confirm('確定要刪除這家店？')) return;
  const backup = [...S.places];
  S.places = S.places.filter(p => p.id !== id);
  render();
  Api.write('fc_places', 'delete', null, id)
    .catch(() => { S.places = backup; render(); showToast('刪除失敗', true); });
}

// ── FAB / Tab Switching ────────────────────────────────────────────────────
function openAddModal() {
  if (S.tab === 'wishlist') openAddWish();
  else if (S.tab === 'foodmap') openAddPlace();
  else openAddEvent(S.view === 'grid' && S.selectedDay ? S.selectedDay : null);
}

// ── Tab Bar 透鏡與轉場(Apple design)────────────────────────────────────
const TAB_ORDER = ['calendar', 'wishlist', 'foodmap'];
function moveTabLens() {
  const lens = document.getElementById('tab-lens');
  const act = document.querySelector('.tab.active');
  if (!lens || !act || !act.offsetWidth) return;
  lens.style.width = act.offsetWidth + 'px';
  const vertical = document.documentElement.classList.contains('duo-rail');
  lens.style.height = vertical ? act.offsetHeight + 'px' : '';
  const y = vertical ? act.offsetTop - lens.offsetTop : 0;
  lens.style.transform = `translate(${act.offsetLeft}px, ${y}px)`;
}
function slideIn(el, dir) {
  if (!el) return;
  el.classList.remove('slide-l', 'slide-r');
  void el.offsetWidth;
  el.classList.add(dir > 0 ? 'slide-l' : 'slide-r');
  el.addEventListener('animationend', () => el.classList.remove('slide-l', 'slide-r'), { once: true });
}
// 以目前寬度辨別方向。iOS 旋轉後可用高度會扣掉狀態列，screen 也可能延遲更新。
function scrollToRow(row, behavior) {
  const root = scrollRoot();
  if (root === window) return row.scrollIntoView({block: 'start', behavior});
  if (!row.isConnected || !row.offsetHeight) return;
  root.scrollBy({top: row.getBoundingClientRect().top - root.getBoundingClientRect().top, behavior});
}

function scrollRoot() {
  return document.documentElement.classList.contains('app-scroll')
    ? document.getElementById('content') : window;
}

// 換螢幕後文字可能重新折行，以可見的第一筆資料校正捲動位置。
const duoContent = document.getElementById('content');
let duoAnchor = null;
function rememberDuoRow() {
  duoAnchor = null;
  if (scrollRoot() !== duoContent || !duoContent.scrollTop) return;
  const box = duoContent.getBoundingClientRect();
  const row = document.elementFromPoint(box.left + box.width / 2, box.top + 1)
    ?.closest('.event-item, .month-header, .place-item');
  if (row && duoContent.contains(row)) {
    duoAnchor = {row, offset: row.getBoundingClientRect().top - box.top};
  }
}
duoContent.addEventListener('scroll', rememberDuoRow, {passive:true});
// 只校正外層視窗，保留清單、彈窗與鍵盤自己的捲動位置。
function syncDuoViewport(internal) {
  const app = document.getElementById('app');
  if (!internal) {
    app.style.removeProperty('--duo-height');
    app.style.removeProperty('--duo-top');
    return;
  }
  const viewport = window.visualViewport;
  if (app.classList.contains('hidden') || document.hidden ||
      document.activeElement?.matches('input, textarea, select, [contenteditable]') ||
      (viewport && Math.abs(viewport.scale - 1) > 0.01)) return;

  if (window.scrollY) window.scrollTo(0, 0);
  if (document.body.scrollTop) document.body.scrollTop = 0;
  if (app.scrollTop) app.scrollTop = 0;
  // 旋轉期間可能仍讀到前一個方向的尺寸。
  if (viewport && Math.abs(viewport.width - innerWidth) > 2) return;
  const height = viewport?.height || innerHeight;
  const top = Math.max(0, viewport?.offsetTop || 0);
  if (height <= 0 || top + height > innerHeight + 2) return;
  app.style.setProperty('--duo-height', height + 'px');
  app.style.setProperty('--duo-top', top + 'px');
}

function updateDuoRail(){
  const standalone=navigator.standalone===true || matchMedia('(display-mode: standalone)').matches;
  const matchesPanel=(width,height)=>{
    const near=(a,b)=>Math.abs(a-b)<=2;
    const fullScreen=(near(screen.width,width)&&near(screen.height,height)) ||
                     (near(screen.width,height)&&near(screen.height,width));
    return near(innerWidth,width) && (fullScreen || (innerHeight>=height-110 && innerHeight<=height+2));
  };
  const enabled=standalone && navigator.maxTouchPoints>0;
  const outerWide=enabled && matchesPanel(678,466);
  // 內螢幕直向沿用底部導覽列，分割視窗也不強制改成側欄。
  const rail=outerWide || (enabled && (matchesPanel(466,678) ||
    matchesPanel(951,669) || matchesPanel(890,626)));
  const classes=document.documentElement.classList;
  // 一般 iPhone 主畫面版也只捲動內容，避免長清單讓彈窗游標偏移。
  // 側欄仍由 Duo 螢幕尺寸獨立決定，Safari 分頁維持整頁捲動。
  const phoneApp = enabled && /\biPhone\b/i.test(navigator.userAgent);
  const duoPanel = rail || (enabled && (matchesPanel(669,951) || matchesPanel(626,890)));
  const internal = phoneApp || duoPanel;
  const oldRoot=scrollRoot();
  const oldY=oldRoot===window ? window.scrollY : duoContent.scrollTop;
  const anchor=duoAnchor;
  classes.toggle('app-scroll',internal);
  classes.toggle('duo-rail',rail);
  classes.toggle('duo-outer-wide',outerWide);
  // 一般 iPhone 不套用摺疊螢幕的可視高度及位移。
  classes.toggle('phone-standalone', phoneApp && !duoPanel);
  syncDuoViewport(duoPanel);
  const root=scrollRoot();
  if (root!==oldRoot) root.scrollTo(0,oldY);
  if (internal && anchor?.row.isConnected && anchor.row.offsetHeight) {
    const delta=anchor.row.getBoundingClientRect().top - duoContent.getBoundingClientRect().top - anchor.offset;
    if (Math.abs(delta)>1) duoContent.scrollTop+=delta;
  }
  rememberDuoRow();
  moveTabLens();
  if (foodMap && S.tab === 'foodmap') foodMap.invalidateSize({pan:false});
}
let duoFrame,duoTimer,duoSettled;
function scheduleDuoLayout(){
  cancelAnimationFrame(duoFrame);
  duoFrame=requestAnimationFrame(updateDuoRail);
  clearTimeout(duoTimer);
  clearTimeout(duoSettled);
  duoTimer=setTimeout(updateDuoRail,350);
  duoSettled=setTimeout(updateDuoRail,900);
}
for(const event of ['resize','orientationchange','pageshow'])
  window.addEventListener(event,scheduleDuoLayout);
window.visualViewport?.addEventListener('resize',scheduleDuoLayout);
function checkDuoOffset() {
  if (scrollRoot() === duoContent) scheduleDuoLayout();
}
window.visualViewport?.addEventListener('scroll',checkDuoOffset);
window.addEventListener('scroll',checkDuoOffset,{passive:true});
document.addEventListener('focusout',checkDuoOffset);
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)scheduleDuoLayout();
});
scheduleDuoLayout();

function switchTab(tab) {
  const dir = TAB_ORDER.indexOf(tab) - TAB_ORDER.indexOf(S.tab);
  S.tab = tab;
  pinPickId = null;  // 離開分頁就取消「點地圖定位」模式
  document.querySelectorAll('.tab').forEach(el => el.classList.toggle('active', el.dataset.tab === tab));
  document.getElementById('view-toggle-bar').classList.toggle('hidden', tab !== 'calendar');
  scrollRoot().scrollTo(0, 0);
  render();
  requestAnimationFrame(moveTabLens);
  if (dir !== 0) slideIn(document.getElementById(tab + '-tab'), dir);
}

function switchView(view) {
  S.view = view;
  scrollRoot().scrollTo(0, 0);
  if (view === 'grid') {
    const today = new Date();
    S.gridYear  = today.getFullYear();
    S.gridMonth = today.getMonth();
    S.selectedDay = todayStr();
  } else {
    S.selectedDay = null;
  }
  document.getElementById('btn-list').classList.toggle('active', view === 'list');
  document.getElementById('btn-grid').classList.toggle('active', view === 'grid');
  document.getElementById('list-view').classList.toggle('hidden', view !== 'list');
  document.getElementById('grid-view').classList.toggle('hidden', view !== 'grid');
  render();
}

function prevMonth() {
  if (--S.gridMonth < 0) { S.gridMonth = 11; S.gridYear--; }
  S.selectedDay = null;
  renderGridView();
  slideIn(document.getElementById('calendar-grid'), -1);
}

function nextMonth() {
  if (++S.gridMonth > 11) { S.gridMonth = 0; S.gridYear++; }
  S.selectedDay = null;
  renderGridView();
  slideIn(document.getElementById('calendar-grid'), 1);
}

// ── 月曆(格狀檢視)左右滑動切月 ───────────────────────────────────────────
(() => {
  const el = document.getElementById('grid-view');
  if (!el) return;
  let sx = 0, sy = 0, t0 = 0, tracking = false;
  el.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; t0 = Date.now(); tracking = true;
  }, { passive: true });
  el.addEventListener('touchend', e => {
    if (!tracking) return; tracking = false;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - t0 < 600)
      dx < 0 ? nextMonth() : prevMonth();
  }, { passive: true });
})();

function logout() {
  if (!confirm('確定要登出嗎？下次需要重新輸入驗證碼。')) return;
  Auth.clear();
  showAuth();
}

// ── Helpers ────────────────────────────────────────────────────────────────
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function showToast(msg, isError = false) {
  const t = document.createElement('div');
  t.className = `toast${isError ? ' toast-error' : ''}`;
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2500);
}
