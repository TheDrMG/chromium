/* The phone and computer editor. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const LAYOUTS = {
    list: 'Menu list', cards: 'Photo cards', spotlight: 'One at a time', poster: 'Full-screen picture'
  };
  const PIN_KEY = 'menuboard-pin';

  let pin = '', rev = 0, menu = null, saved = '';
  let tab = 'menu', openId = null, busy = false;
  let day = null; // The day being looked at, at noon.

  try { pin = localStorage.getItem(PIN_KEY) || ''; } catch (e) { /* private browsing */ }

  /* ---- Small helpers ---- */

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style') Object.assign(e.style, v);
      else if (k in e && k !== 'list') e[k] = v;
      else e.setAttribute(k, v);
    }
    e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
    return e;
  }

  let toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 5000);
  }

  async function api(method, path, body) {
    let r;
    try {
      r = await fetch(path, { method, body, headers: { 'X-Pin': pin } });
    } catch (e) {
      throw Object.assign(new Error('Can\'t reach the TV. Check that it is on and your phone is on the same Wi-Fi.'), { code: 0 });
    }
    if (!r.ok) throw Object.assign(new Error(await r.text()), { code: r.status });
    return r.json();
  }

  function fail(e) {
    if (e.code === 401) showLogin('The PIN has changed. Enter the new one.');
    else toast(e.message);
  }

  const newId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const copy = x => JSON.parse(JSON.stringify(x));
  const dayFrom = key => new Date(key + 'T12:00:00');
  const shortDate = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const today = () => MB.businessDay(new Date(), menu.dayStart);
  const imageCss = name => name ? `url("/images/${name}")` : '';

  /* ---- Changes, preview and saving ---- */

  const isDirty = () => menu && JSON.stringify(menu) !== saved;

  let previewTimer;
  function changed() {
    $('savebar').hidden = !isDirty();
    clearTimeout(previewTimer);
    previewTimer = setTimeout(sendPreview, 250);
  }

  function sendPreview() {
    if (!menu) return;
    $('preview').contentWindow.postMessage({ menu: copy(menu), only: openId, day: day.getTime() }, location.origin);
    $('previewlabel').textContent = openId ? 'Preview of this board'
      : 'Preview for ' + (MB.dateKey(day) === MB.dateKey(today()) ? 'today' : DAYS[day.getDay()] + ', ' + shortDate(day));
  }

  /* Changes the menu and redraws the form. Typing uses changed() alone, to keep the cursor. */
  function update(fn) { fn(); render(); changed(); }

  async function publish() {
    if (busy) return;
    busy = true;
    $('publish').disabled = true;
    const text = JSON.stringify(menu);
    try {
      rev = (await api('PUT', '/api/state?rev=' + rev, text)).rev;
      saved = text;
      toast('The TV is updated.');
    } catch (e) {
      if (e.code === 409) {
        if (confirm('Someone changed the menu on another device.\n\nOK: keep your version and replace theirs.\nCancel: load theirs and lose your changes.')) {
          try {
            rev = (await api('GET', '/api/state')).rev;
            busy = false;
            return await publish();
          } catch (e2) { fail(e2); }
        } else {
          await load().catch(fail);
        }
      } else fail(e);
    } finally {
      busy = false;
      $('publish').disabled = false;
      changed();
    }
  }

  async function load() {
    const data = await api('GET', '/api/state');
    rev = data.rev;
    menu = MB.normalize(data.menu);
    saved = JSON.stringify(menu);
    day = day || today();
    if (!menu.boards.some(b => b.id === openId)) openId = null;
    render();
    changed();
  }

  /* ---- Pictures ---- */

  async function shrinkPicture(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
      c.height = Math.max(1, Math.round((img.naturalHeight || 800) * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      // Logos are often PNGs with a clear background, which JPEG would fill in.
      const type = /png|svg|webp|gif/.test(file.type) ? 'image/png' : 'image/jpeg';
      return await new Promise(done => c.toBlob(done, type, 0.85));
    } catch (e) {
      throw new Error('That picture could not be opened. Try a JPG or PNG.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function pictureField(label, obj, key, logo) {
    const input = h('input', { type: 'file', accept: 'image/*', onchange: async () => {
      if (!input.files[0]) return;
      toast('Adding picture...');
      try {
        const res = await api('POST', '/api/images', await shrinkPicture(input.files[0]));
        update(() => { obj[key] = res.image; });
        toast('Picture added.');
      } catch (e) { fail(e); }
    } });
    return h('div', { className: 'row' },
      obj[key] && h('div', { className: 'pic' + (logo ? ' logo' : ''), style: { backgroundImage: imageCss(obj[key]) } }),
      h('label', { className: 'filebtn' }, (obj[key] ? 'Change ' : 'Add ') + label, input),
      obj[key] && h('button', { type: 'button', className: 'danger', onclick: () => update(() => { obj[key] = ''; }) }, 'Remove ' + label));
  }

  /* ---- Form fields ---- */

  let fieldId = 0;
  function field(label, control, help) {
    control.id = control.id || 'f' + (++fieldId);
    return h('div', { className: 'field' }, h('label', { htmlFor: control.id }, label), control,
      help && h('span', { className: 'help' }, help));
  }

  function text(label, obj, key, placeholder, help) {
    return field(label, h('input', { value: obj[key], placeholder: placeholder || '',
      oninput: e => { obj[key] = e.target.value; changed(); } }), help);
  }

  function choice(label, obj, key, options, help) {
    return field(label, h('select', { onchange: e => update(() => {
      obj[key] = typeof obj[key] === 'number' ? +e.target.value : e.target.value;
    }) }, Object.entries(options).map(([v, t]) =>
      h('option', { value: v, selected: String(obj[key]) === v }, t))), help);
  }

  function slider(label, obj, key, min, max, step, unit) {
    const out = h('span', {}, obj[key] + unit);
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label, oninput: e => {
      obj[key] = +e.target.value;
      out.textContent = obj[key] + unit;
      changed();
    } });
    input.value = obj[key];
    return h('div', { className: 'field' }, h('span', { className: 'label' }, label + ': ', out), input);
  }

  function check(label, value, set) {
    return h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: value, onchange: e => update(() => set(e.target.checked)) }), label);
  }

  function dateOrTime(type, label, obj, key) {
    return field(label, h('input', { type, value: obj[key], onchange: e => update(() => { obj[key] = e.target.value; }) }));
  }

  function moveButtons(list, i) {
    const swap = (a, b) => update(() => { [list[a], list[b]] = [list[b], list[a]]; });
    return h('div', { className: 'move' },
      h('button', { type: 'button', 'aria-label': 'Move up', disabled: i === 0, onclick: () => swap(i, i - 1) }, '\u2191'),
      h('button', { type: 'button', 'aria-label': 'Move down', disabled: i === list.length - 1, onclick: () => swap(i, i + 1) }, '\u2193'));
  }

  /* ---- Menu tab ---- */

  function clock(t) {
    const [hh, mm] = t.split(':').map(Number);
    return (hh % 12 || 12) + (mm ? ':' + String(mm).padStart(2, '0') : '') + (hh < 12 ? ' AM' : ' PM');
  }

  function whenText(w) {
    let s = 'Every day';
    if (w.type === 'days') s = w.days.length ? [...w.days].sort().map(d => DAYS[d]).join(', ') : 'No days chosen';
    if (w.type === 'dates') {
      if (w.from && w.from === w.to) s = shortDate(dayFrom(w.from)) + ' only';
      else s = (w.from ? 'From ' + shortDate(dayFrom(w.from)) : '') + (w.to ? (w.from ? ' to ' : 'Until ') + shortDate(dayFrom(w.to)) : '') || 'Every day';
    }
    if (w.start || w.end) s += ', ' + (w.start ? clock(w.start) : 'open') + ' to ' + (w.end ? clock(w.end) : 'close');
    return s;
  }

  function addBoard(props) {
    const b = MB.normalize({ boards: [Object.assign({ id: newId() }, props)] }).boards[0];
    menu.boards.push(b);
    openId = b.id;
    window.scrollTo(0, 0);
  }

  const blankItem = heading => ({ heading, name: '', desc: '', price: '', image: '', status: 'on' });

  function menuTab() {
    const key = MB.dateKey(day), base = today(), week = [];
    for (let i = 0; i < 7; i++) week.push(MB.addDays(base, i));
    const pick = d => { day = d; render(); sendPreview(); };
    const dayName = key === MB.dateKey(base) ? 'today' : DAYS[day.getDay()] + ', ' + shortDate(day);
    const running = menu.boards.filter(b => MB.runsOnDay(b, day)), rest = menu.boards.filter(b => !MB.runsOnDay(b, day));

    const row = b => {
      const i = menu.boards.indexOf(b);
      return h('div', { className: 'board' + (b.on ? '' : ' off') },
        h('input', { type: 'checkbox', checked: b.on, 'aria-label': 'Show ' + (b.title || 'untitled board') + ' on the TV', onchange: e => update(() => { b.on = e.target.checked; }) }),
        h('button', { type: 'button', className: 'open', onclick: () => { openId = b.id; render(); sendPreview(); window.scrollTo(0, 0); } },
          b.title || 'Untitled', h('span', {}, whenText(b.when) + (b.on ? '' : ' (turned off)'))),
        moveButtons(menu.boards, i));
    };

    return [
      h('div', { className: 'panel' },
        h('div', { className: 'days' }, week.map((d, i) => h('button', {
          type: 'button', 'aria-pressed': String(MB.dateKey(d) === key), onclick: () => pick(d)
        }, h('span', {}, i ? DAYS[d.getDay()] : 'Today'), h('span', {}, String(d.getDate()))))),
        field('Or pick another date', h('input', { type: 'date', value: key, onchange: e => { if (e.target.value) pick(dayFrom(e.target.value)); } }))),
      h('h2', {}, 'On the TV ' + dayName),
      running.length ? running.map(row) : h('p', { className: 'help' }, 'Nothing is set for this day. The TV will show your restaurant name.'),
      h('div', { className: 'row' },
        h('button', { type: 'button', className: 'primary', onclick: () => update(() => addBoard({
          title: 'Daily Special', items: [blankItem(false)], when: { type: 'dates', from: key, to: key }
        })) }, 'Add a special for ' + dayName),
        h('button', { type: 'button', onclick: () => update(() => addBoard({ items: [blankItem(false)] })) }, 'Add a regular board')),
      rest.length > 0 && h('h2', {}, 'Other days'),
      rest.map(row)
    ];
  }

  function boardEditor(b) {
    const w = b.when;
    const back = () => { openId = null; render(); sendPreview(); window.scrollTo(0, 0); };
    return [
      h('div', { className: 'row' }, h('button', { type: 'button', onclick: back }, 'Back to all boards')),
      h('div', { className: 'panel' },
        text('Title', b, 'title', 'Daily Special'),
        text('Line under the title', b, 'subtitle', 'Optional'),
        h('div', { className: 'pair' },
          choice('Layout', b, 'layout', LAYOUTS),
          (b.layout === 'list' || b.layout === 'cards') && choice('Columns', b, 'columns', { 0: 'Automatic', 1: '1', 2: '2', 3: '3' }))),
      h('div', { className: 'panel' },
        h('h2', {}, 'When to show it'),
        h('div', { className: 'row' }, Object.entries({ always: 'Every day', days: 'Days of the week', dates: 'Dates' }).map(([v, t]) =>
          h('button', { type: 'button', 'aria-pressed': String(w.type === v), onclick: () => update(() => {
            w.type = v;
            if (v === 'dates' && !w.from && !w.to) w.from = w.to = MB.dateKey(day);
          }) }, t))),
        w.type === 'days' && h('div', { className: 'days' }, DAYS.map((d, i) => h('button', {
          type: 'button', 'aria-pressed': String(w.days.includes(i)),
          onclick: () => update(() => { w.days = w.days.includes(i) ? w.days.filter(x => x !== i) : [...w.days, i]; })
        }, d))),
        w.type === 'dates' && h('div', { className: 'pair' }, dateOrTime('date', 'First day', w, 'from'), dateOrTime('date', 'Last day', w, 'to')),
        w.type === 'dates' && w.from && w.to && w.from > w.to && h('p', { className: 'warn' }, 'The last day is before the first day, so this will not show.'),
        h('div', { className: 'pair' }, dateOrTime('time', 'Start time (optional)', w, 'start'), dateOrTime('time', 'End time (optional)', w, 'end'))),
      b.layout === 'poster'
        ? h('div', { className: 'panel' }, h('h2', {}, 'Picture'), pictureField('picture', b, 'image'),
          h('p', { className: 'help' }, 'Fills the whole screen. Good for a flyer or a menu you already designed.'))
        : itemsEditor(b),
      h('div', { className: 'row' },
        h('button', { type: 'button', onclick: () => update(() => {
          const c = Object.assign(copy(b), { id: newId(), title: b.title + ' (copy)' });
          menu.boards.splice(menu.boards.indexOf(b) + 1, 0, c);
          openId = c.id;
          window.scrollTo(0, 0);
        }) }, 'Duplicate board'),
        h('button', { type: 'button', className: 'danger', onclick: () => {
          if (confirm('Delete "' + (b.title || 'Untitled') + '"?')) update(() => { menu.boards = menu.boards.filter(x => x !== b); openId = null; });
        } }, 'Delete board'))
    ];
  }

  function itemsEditor(b) {
    const add = heading => {
      update(() => b.items.push(blankItem(heading)));
      const all = document.querySelectorAll('.item');
      all[all.length - 1].querySelector('input').focus();
    };
    return h('div', { className: 'panel' },
      h('h2', {}, 'Items'),
      !b.items.length && h('p', { className: 'help' }, 'With no items, the TV shows the title as a large announcement.'),
      b.items.map((it, i) => {
        const foot = h('div', { className: 'row' }, moveButtons(b.items, i),
          h('button', { type: 'button', className: 'danger', onclick: () => {
            if (!it.name || confirm('Delete "' + it.name + '"?')) update(() => b.items.splice(i, 1));
          } }, 'Delete'));
        if (it.heading) return h('div', { className: 'item' }, text('Heading', it, 'name', 'Appetizers'), foot);
        const status = choice('Availability', it, 'status', { on: 'Available', out: 'Sold out', hidden: 'Hidden' });
        return h('div', { className: 'item' },
          h('div', { className: 'top' }, text('Item', it, 'name', 'Fish tacos'), text('Price', it, 'price', '$12')),
          text('Description', it, 'desc', 'Optional'),
          status, pictureField('picture', it, 'image'), foot);
      }),
      h('div', { className: 'row' },
        h('button', { type: 'button', onclick: () => add(false) }, 'Add item'),
        b.layout === 'list' && h('button', { type: 'button', onclick: () => add(true) }, 'Add heading')));
  }

  /* ---- Look tab ---- */

  function contrast(a, b) {
    const lum = hex => [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16) / 255)
      .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  }

  function lookTab() {
    const L = menu.look;
    const fonts = Object.fromEntries(Object.entries(MB.FONTS).map(([k, f]) => [k, f.label]));
    const color = (label, key) => field(label, h('input', { type: 'color', value: L[key],
      oninput: e => { L[key] = e.target.value; changed(); }, onchange: render }));
    return [
      h('div', { className: 'panel' },
        h('h2', {}, 'Style'),
        h('div', { className: 'themes' }, Object.values(MB.THEMES).map(t => h('button', {
          type: 'button', style: { background: t.bg, color: t.accent },
          onclick: () => update(() => { for (const k of ['bg', 'text', 'accent', 'headFont', 'bodyFont']) L[k] = t[k]; })
        }, t.label))),
        h('p', { className: 'help' }, 'Start with a style, then change anything below.')),
      h('div', { className: 'panel' },
        h('h2', {}, 'Colors and fonts'),
        h('div', { className: 'row' }, color('Background', 'bg'), color('Text', 'text'), color('Titles and prices', 'accent')),
        (contrast(L.bg, L.text) < 4 || contrast(L.bg, L.accent) < 3) &&
          h('p', { className: 'warn' }, 'These colors are close together and may be hard to read across the room.'),
        choice('Title font', L, 'headFont', fonts),
        choice('Text font', L, 'bodyFont', fonts),
        slider('Text size', L, 'textSize', 70, 140, 5, '%'),
        h('p', { className: 'help' }, 'Text gets smaller by itself when a board is full.')),
      h('div', { className: 'panel' },
        h('h2', {}, 'Pictures'),
        h('span', { className: 'label' }, 'Logo'), pictureField('logo', menu, 'logo', true),
        h('span', { className: 'label' }, 'Background'), pictureField('background', L, 'bgImage'),
        L.bgImage && slider('Cover the background picture with color', L, 'bgDim', 0, 95, 5, '%')),
      h('div', { className: 'panel' },
        h('h2', {}, 'Fit to your TV'),
        slider('Space around the edges', L, 'margin', 0, 10, 1, ''),
        choice('Screen direction', L, 'rotate', { 0: 'Normal', 90: 'Turned right (tall)', 180: 'Upside down', 270: 'Turned left (tall)' }))
    ];
  }

  /* ---- Settings tab ---- */

  function settingsTab() {
    const newPin = h('input', { inputMode: 'numeric', maxLength: 12, autocomplete: 'off' });
    return [
      h('div', { className: 'panel' },
        h('h2', {}, 'Your restaurant'),
        text('Name', menu, 'name', 'Shown at the bottom of the screen'),
        text('Message along the bottom', menu, 'footer', 'Optional')),
      h('div', { className: 'panel' },
        h('h2', {}, 'Screen'),
        slider('Seconds on each board', menu, 'seconds', 5, 60, 1, ''),
        check('Show the time', menu.clock, v => { menu.clock = v; }),
        dateOrTime('time', 'A new day starts at', menu, 'dayStart'),
        h('p', { className: 'help' }, 'Set this after closing time, so Friday\'s specials stay up until you close on Saturday morning.')),
      h('div', { className: 'panel' },
        h('h2', {}, 'Change the PIN'),
        field('New PIN, 4 to 12 digits', newPin),
        h('div', { className: 'row' }, h('button', { type: 'button', onclick: async () => {
          try {
            await api('PUT', '/api/pin', newPin.value.trim());
            rememberPin(newPin.value.trim());
            newPin.value = '';
            toast('PIN changed.');
          } catch (e) { fail(e); }
        } }, 'Change PIN'))),
      h('div', { className: 'panel' },
        h('h2', {}, 'Backup'),
        h('p', { className: 'help' }, 'Save a copy of your menu and pictures to this device. Use it to move to a new TV.'),
        h('div', { className: 'row' },
          h('button', { type: 'button', onclick: () => backup().catch(fail) }, 'Save a backup'),
          h('label', { className: 'filebtn' }, 'Load a backup', h('input', { type: 'file', accept: '.json,application/json',
            onchange: e => restore(e.target.files[0]).catch(fail) }))))
    ];
  }

  function eachPicture(m, fn) {
    fn(m, 'logo');
    fn(m.look, 'bgImage');
    m.boards.forEach(b => { fn(b, 'image'); b.items.forEach(it => fn(it, 'image')); });
  }

  async function backup() {
    toast('Making the backup...');
    const pictures = {}, names = new Set();
    eachPicture(menu, (o, k) => { if (o[k]) names.add(o[k]); });
    for (const n of names) {
      const r = await fetch('/images/' + n);
      if (!r.ok) continue;
      const blob = await r.blob();
      pictures[n] = await new Promise((done, bad) => {
        const f = new FileReader();
        f.onload = () => done(f.result);
        f.onerror = () => bad(new Error('A picture could not be read.'));
        f.readAsDataURL(blob);
      });
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify({ menuboard: 1, menu, pictures })], { type: 'application/json' }));
    const a = h('a', { href: url, download: 'menu-backup-' + MB.dateKey(new Date()) + '.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('Backup saved to your downloads.');
  }

  async function restore(file) {
    if (!file) return;
    let data, next;
    try {
      data = JSON.parse(await file.text());
      if (data.menuboard !== 1) throw 0;
      next = MB.normalize(data.menu);
    } catch (e) { throw new Error('That file is not a menu backup.'); }
    toast('Loading the backup...');
    const names = {};
    for (const [old, url] of Object.entries(data.pictures || {})) {
      if (!String(url).startsWith('data:image/')) continue;
      const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
      names[old] = (await api('POST', '/api/images', bytes)).image;
    }
    eachPicture(next, (o, k) => { o[k] = names[o[k]] || ''; });
    update(() => { menu = next; openId = null; });
    toast('Backup loaded. Check it, then press Update the TV.');
  }

  /* ---- Page ---- */

  function render() {
    $('tabs').replaceChildren(...Object.entries({ menu: 'Menu', look: 'Look', settings: 'Settings' }).map(([k, t]) =>
      h('button', { type: 'button', 'aria-current': String(tab === k), onclick: () => {
        tab = k;
        openId = null;
        render();
        sendPreview();
        window.scrollTo(0, 0);
      } }, t)));
    const open = menu.boards.find(b => b.id === openId);
    const parts = tab === 'look' ? lookTab() : tab === 'settings' ? settingsTab() : open ? boardEditor(open) : menuTab();
    $('main').replaceChildren(...parts.flat().filter(Boolean));
  }

  function rememberPin(value) {
    pin = value;
    try { localStorage.setItem(PIN_KEY, value); } catch (e) { /* private browsing */ }
  }

  function showLogin(message) {
    $('app').hidden = true;
    $('login').hidden = false;
    $('loginerror').textContent = message || '';
    $('pin').focus();
  }

  async function enter() {
    await api('POST', '/api/login');
    // After a PIN change mid-edit, keep the unsaved work.
    if (!isDirty()) await load();
    $('login').hidden = true;
    $('app').hidden = false;
    sizePreview();
  }

  function sizePreview() { $('preview').style.transform = 'scale(' + $('screen').clientWidth / 1280 + ')'; }

  $('login').addEventListener('submit', async e => {
    e.preventDefault();
    rememberPin($('pin').value.trim());
    try { await enter(); } catch (err) { showLogin(err.message); }
  });
  $('publish').addEventListener('click', publish);
  $('discard').addEventListener('click', () => {
    if (confirm('Undo everything since the last update?')) load().catch(fail);
  });
  $('prev').addEventListener('click', () => $('preview').contentWindow.postMessage({ step: -1 }, location.origin));
  $('next').addEventListener('click', () => $('preview').contentWindow.postMessage({ step: 1 }, location.origin));
  window.addEventListener('resize', sizePreview);
  window.addEventListener('message', e => {
    if (e.origin === location.origin && e.data === 'preview-ready') sendPreview();
  });
  window.addEventListener('beforeunload', e => { if (isDirty()) e.preventDefault(); });
  // Coming back later: pick up changes made on another phone.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && menu && !isDirty() && !$('app').hidden) load().catch(() => {});
  });

  $('preview').src = '/tv?preview';
  if (pin) enter().catch(e => showLogin(e.code === 401 ? '' : e.message));
  else showLogin();
})();
