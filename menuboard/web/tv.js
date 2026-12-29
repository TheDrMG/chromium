/* The TV display. Plain ES5: old TV browsers run this.
   With ?preview it draws whatever the editor sends instead of loading the menu. */
(function () {
  'use strict';

  var preview = location.search.indexOf('preview') >= 0;
  var MIN_SCALE = 0.72; // Smaller than this is hard to read across a room, so use more pages.

  var stage = byId('stage'), boardsEl = byId('boards'), footer = byId('footer'), setup = byId('setup');
  var menu = null, rev = 0, pages = [], index = 0, timer = null, shownKey = '';
  var W = 0, H = 0, unit = 16;
  var only = null, asOf = null; // Preview: one board, or a chosen day.
  var setupByHand = false, setupTimer = null, claimed = true, dismissed = false;

  function byId(id) { return document.getElementById(id); }

  function el(cls, text, parent) {
    var e = document.createElement('div');
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  function imageUrl(name) { return name ? 'url("/images/' + encodeURIComponent(name) + '")' : ''; }

  function request(path, done) {
    var x = new XMLHttpRequest();
    x.open('GET', path);
    x.timeout = 10000;
    x.onload = function () {
      var data = null;
      if (x.status === 200) { try { data = JSON.parse(x.responseText); } catch (e) { /* try again later */ } }
      done(data);
    };
    x.onerror = x.ontimeout = function () { done(null); };
    x.send();
  }

  /* ---- Look ---- */

  function applyLook() {
    var look = menu.look, turned = +look.rotate === 90 || +look.rotate === 270;
    W = turned ? window.innerHeight : window.innerWidth;
    H = turned ? window.innerWidth : window.innerHeight;
    unit = Math.min(W / 80, H / 45);
    if (H > W) unit = Math.min(W / 45, H / 80);
    stage.className = H > W ? 'portrait' : '';
    stage.style.width = W + 'px';
    stage.style.height = H + 'px';
    stage.style.marginLeft = -W / 2 + 'px';
    stage.style.marginTop = -H / 2 + 'px';
    stage.style.transform = 'rotate(' + (+look.rotate || 0) + 'deg)';
    stage.style.fontSize = unit + 'px';
    stage.style.color = look.text;
    stage.style.backgroundColor = look.bg;
    stage.style.fontFamily = font(look.bodyFont);
    byId('bgimage').style.backgroundImage = imageUrl(look.bgImage);
    var dim = byId('bgdim').style;
    dim.backgroundColor = look.bg;
    dim.opacity = look.bgImage ? look.bgDim / 100 : 0;

    var m = margin();
    footer.style.left = footer.style.right = m + 'px';
    footer.style.bottom = m * 0.7 + 'px';
    byId('footname').textContent = menu.name;
    byId('foottext').textContent = menu.footer;
    byId('foottext').style.color = look.accent;
    tick();
  }

  function font(key) { return (MB.FONTS[key] || MB.FONTS.lato).css; }

  function margin() { return Math.min(W, H) * (1 + +menu.look.margin) / 100; }

  function tick() {
    if (!menu) return;
    var d = new Date(), h = d.getHours(), m = d.getMinutes();
    byId('clock').textContent = menu.clock
      ? (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' AM' : ' PM') : '';
  }

  /* ---- Building pages ---- */

  function newPage(board, cls) {
    var p = el('page ' + (cls || ''), '', boardsEl), m = margin();
    p.style.padding = m + 'px ' + m + 'px ' + (m * 0.7 + (hasFooter() ? unit * 2.6 : 0)) + 'px';
    if (board.title || board.subtitle || menu.logo) {
      var head = el('head', '', p);
      if (menu.logo) {
        var img = document.createElement('img');
        img.className = 'logo';
        img.src = '/images/' + encodeURIComponent(menu.logo);
        head.appendChild(img);
      }
      var t = el('', '', head);
      if (board.title) {
        var title = el('title', board.title, t);
        title.style.fontFamily = font(menu.look.headFont);
        title.style.color = menu.look.accent;
      }
      if (board.subtitle) el('subtitle', board.subtitle, t);
    }
    return p;
  }

  function hasFooter() { return !!(menu.name || menu.footer || menu.clock); }

  function priceOrSold(item, parent) {
    if (item.status === 'out') return el('sold', 'SOLD OUT', parent);
    if (!item.price) return null;
    var p = el('price', item.price, parent);
    p.style.color = menu.look.accent;
    return p;
  }

  function photo(item, cls, parent) {
    if (!item.image) return;
    el(cls, '', parent).style.backgroundImage = imageUrl(item.image);
  }

  function itemClass(item, cls) { return cls + (item.status === 'out' ? ' out' : ''); }

  function shrink(node, grow, fits) {
    var size = menu.look.textSize / 100;
    // Start large so short boards fill the screen, then shrink until everything fits.
    for (var s = size * grow; s > MIN_SCALE * Math.min(size, 1); s -= 0.04) {
      node.style.fontSize = s + 'em';
      if (fits()) return true;
    }
    node.style.fontSize = MIN_SCALE * Math.min(size, 1) + 'em';
    return fits();
  }

  function listPage(board, items) {
    var p = newPage(board), body = el('body', '', p), fit = el('fit', '', body), list = el('list', '', fit);
    var cols = +board.columns || (W > H && items.length > 6 ? 2 : 1);
    list.style.columnCount = cols;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.heading) {
        var s = el('section', it.name, list);
        s.style.fontFamily = font(menu.look.headFont);
        s.style.color = menu.look.accent;
        continue;
      }
      var row = el(itemClass(it, 'row'), '', list);
      photo(it, 'thumb', row);
      var words = el('words', '', row), line = el('line', '', words);
      el('name', it.name, line);
      if (it.price || it.status === 'out') el('dots', '', line);
      priceOrSold(it, line);
      if (it.desc) el('desc', it.desc, words);
    }
    var ok = shrink(fit, 1.7, function () {
      return fit.offsetHeight <= body.clientHeight + 1 && list.scrollWidth <= list.clientWidth + 1;
    });
    return { node: p, ok: ok };
  }

  function listPages(board, items) {
    // Take as many items as stay readable, then continue on another page.
    var start = 0;
    while (start < items.length) {
      var n = items.length - start, r = listPage(board, items.slice(start, start + n));
      while (!r.ok && n > 1) {
        boardsEl.removeChild(r.node);
        n--;
        while (n > 1 && items[start + n - 1].heading) n--; // Keep a heading with its items.
        r = listPage(board, items.slice(start, start + n));
      }
      pages.push(r.node);
      start += n;
    }
  }

  function cardPages(board, items) {
    items = items.filter(function (it) { return !it.heading; });
    var perPage = W > H ? 8 : 6;
    var count = Math.ceil(items.length / perPage), start = 0;
    for (var c = 0; c < count; c++) {
      var n = Math.ceil((items.length - start) / (count - c));
      cardPage(board, items.slice(start, start + n));
      start += n;
    }
  }

  function cardPage(board, items) {
    var p = newPage(board), body = el('body', '', p), cards = el('cards', '', body), n = items.length;
    var perRow = +board.columns || (W > H ? (n <= 3 ? n : Math.ceil(n / 2)) : (n <= 2 ? 1 : 2));
    var all = [], row;
    for (var i = 0; i < n; i++) {
      if (i % perRow === 0) row = el('cardrow', '', cards);
      var it = items[i], card = el(itemClass(it, 'card' + (it.image ? '' : ' plain')), '', row);
      card.style.width = 100 / perRow + '%';
      photo(it, 'photo', card);
      var line = el('line', '', card);
      el('name', it.name, line);
      priceOrSold(it, line);
      if (it.desc) el('desc', it.desc, card);
      all.push(card);
    }
    shrink(cards, 1.35, function () {
      return all.every(function (c) { return c.scrollHeight <= c.clientHeight + 1 && c.scrollWidth <= c.clientWidth + 1; });
    });
    pages.push(p);
  }

  function spotPage(board, it) {
    var p = newPage(board), body = el('body', '', p);
    var spot = el(itemClass(it, 'spot' + (it.image ? '' : ' nophoto')), '', body);
    photo(it, 'photo', spot);
    var text = el('text', '', spot);
    el('name', it.name, text).style.fontFamily = font(menu.look.headFont);
    if (it.desc) el('desc', it.desc, text);
    priceOrSold(it, text);
    // Centred text overflows both ways, so measure the parts rather than the box.
    shrink(text, 1.2, function () {
      var h = 0, ok = text.scrollWidth <= text.clientWidth + 1;
      for (var i = 0; i < text.children.length; i++) {
        var c = text.children[i];
        h += c.offsetHeight * (c.className === 'desc' ? 1.35 : 1.02);
        if (c.scrollWidth > c.clientWidth + 1) ok = false;
      }
      return ok && h <= text.clientHeight;
    });
    pages.push(p);
  }

  function messagePage(board) {
    var p = newPage(board, 'message'), head = p.firstChild;
    if (head) {
      shrink(head, 1, function () {
        return p.scrollHeight <= p.clientHeight + 1 && head.scrollWidth <= head.clientWidth + 1;
      });
    }
    pages.push(p);
  }

  function buildBoard(board) {
    var items = board.items.filter(function (it) { return it.status !== 'hidden' && (it.name || it.image); });
    if (board.layout === 'poster') {
      var p = el('page poster', '', boardsEl);
      p.style.backgroundImage = imageUrl(board.image);
      p.style.backgroundColor = menu.look.bg;
      p.setAttribute('data-poster', '1');
      pages.push(p);
    } else if (!items.length) {
      messagePage(board);
    } else if (board.layout === 'cards') {
      cardPages(board, items);
    } else if (board.layout === 'spotlight') {
      items.forEach(function (it) { if (!it.heading) spotPage(board, it); });
    } else {
      listPages(board, items);
    }
  }

  function currentBoards() {
    if (only) return menu.boards.filter(function (b) { return b.id === only; });
    return menu.boards.filter(function (b) {
      if (!MB.hasContent(b)) return false;
      return asOf ? b.on && MB.runsOnDay(b, asOf) : MB.isActive(b, new Date(), menu.dayStart);
    });
  }

  function build(keepIndex) {
    applyLook();
    boardsEl.className = 'building'; // No fade while redrawing.
    boardsEl.innerHTML = '';
    pages = [];
    var boards = currentBoards();
    shownKey = boards.map(function (b) { return b.id; }).join();
    boards.forEach(buildBoard);
    if (!pages.length) messagePage({ title: menu.name || 'Welcome', subtitle: '' });
    show(keepIndex ? Math.min(index, pages.length - 1) : 0);
    void boardsEl.offsetHeight;
    boardsEl.className = '';
  }

  function show(i) {
    index = (i + pages.length) % pages.length;
    for (var j = 0; j < pages.length; j++) pages[j].className = pages[j].className.replace(' show', '') + (j === index ? ' show' : '');
    footer.style.visibility = pages[index].getAttribute('data-poster') ? 'hidden' : '';
    clearTimeout(timer);
    if (pages.length > 1) timer = setTimeout(function () { show(index + 1); }, Math.max(3, +menu.seconds || 12) * 1000);
  }

  function step(n) { if (pages.length) show(index + n); }

  /* ---- Loading ---- */

  function whenFontsReady(then) {
    // Text measured before fonts arrive gets the wrong size.
    if (!document.fonts || !document.fonts.load) return then();
    var called = false, once = function () { if (!called) { called = true; then(); } };
    Promise.all([menu.look.headFont, menu.look.bodyFont].reduce(function (all, f) {
      return all.concat(document.fonts.load('400 20px ' + font(f)), document.fonts.load('700 20px ' + font(f)));
    }, [])).then(once, once);
    setTimeout(once, 3000);
  }

  function poll() {
    request('/api/state?rev=' + rev, function (data) {
      if (data && data.menu) {
        var first = !menu;
        rev = data.rev;
        menu = MB.normalize(data.menu);
        whenFontsReady(function () { build(!first); });
      } else if (menu && currentBoards().map(function (b) { return b.id; }).join() !== shownKey) {
        build(false); // A board's scheduled time started or ended.
      }
      setTimeout(poll, 3000);
    });
  }

  /* ---- Setup screen: how to connect a phone ---- */

  function checkSetup() {
    request('/api/info', function (info) {
      if (info) {
        claimed = info.claimed;
        drawSetup(info);
        setup.className = setupByHand || (!claimed && !dismissed && info.pin) ? 'show' : '';
      }
      setTimeout(checkSetup, !claimed || setupByHand ? 3000 : 60000);
    });
  }

  function drawSetup(info) {
    setup.innerHTML = '';
    setup.style.fontSize = Math.min(window.innerWidth / 80, window.innerHeight / 45) + 'px';
    // A TV that opened this page by address already knows a good one.
    var url = info.urls[0] || (/^(127\.|localhost)/.test(location.hostname) ? '' : location.origin);
    if (url) {
      var qr = qrcode(0, 'M');
      qr.addData(url + '/edit');
      qr.make();
      el('qr', '', setup).innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    }
    var box = el('info', '', setup);
    line(box, 'h1', url ? 'Edit this screen from your phone' : 'Connect this TV to Wi-Fi');
    if (!url) return line(box, 'p', 'Your phone and this TV need to be on the same Wi-Fi network.');
    line(box, 'p', 'Join the same Wi-Fi as this TV, then scan the code or open:');
    line(line(box, 'p', ''), 'b', url.replace('http://', '') + '/edit');
    if (info.pin) {
      var p = line(box, 'p', 'PIN: ');
      line(p, 'b', info.pin);
    }
    line(box, 'p', info.pin ? 'Press OK on the remote to show or hide this screen.'
      : 'The PIN is on the main TV: press OK on its remote.').className = 'hint';
  }

  function line(parent, tag, text) {
    var e = document.createElement(tag);
    e.textContent = text;
    parent.appendChild(e);
    return e;
  }

  function toggleSetup() {
    var showing = setup.className === 'show';
    setupByHand = !showing;
    dismissed = showing;
    setup.className = showing ? '' : 'show';
    clearTimeout(setupTimer);
    if (setupByHand) {
      request('/api/info', function (info) { if (info) drawSetup(info); });
      setupTimer = setTimeout(function () { setupByHand = false; setup.className = ''; }, 60000);
    }
  }

  /* ---- Start ---- */

  window.addEventListener('resize', function () { if (menu) build(true); });
  setInterval(tick, 5000);

  if (preview) {
    window.addEventListener('message', function (e) {
      if (e.origin !== location.origin || !e.data) return;
      if (e.data.step) return step(e.data.step);
      var same = only === e.data.only;
      menu = MB.normalize(e.data.menu);
      only = e.data.only || null;
      asOf = e.data.day ? new Date(e.data.day) : null;
      whenFontsReady(function () { build(same); });
    });
    window.parent.postMessage('preview-ready', location.origin);
  } else {
    document.addEventListener('keydown', function (e) {
      if (e.keyCode === 13 || e.keyCode === 23) toggleSetup();
      else if (e.keyCode === 37) step(-1);
      else if (e.keyCode === 39) step(1);
    });
    document.addEventListener('click', toggleSetup);
    poll();
    checkSetup();
  }
})();
