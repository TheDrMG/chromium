/* Shared by the TV display and the editor. Plain ES5: old TV browsers run this. */
var MB = (function () {
  'use strict';

  var FONTS = {
    oswald: { label: 'Oswald (bold and tall)', css: '"Oswald", sans-serif' },
    bebas: { label: 'Bebas Neue (all capitals)', css: '"Bebas Neue", sans-serif' },
    playfair: { label: 'Playfair (elegant)', css: '"Playfair Display", serif' },
    marker: { label: 'Permanent Marker (chalk)', css: '"Permanent Marker", cursive' },
    pacifico: { label: 'Pacifico (script)', css: '"Pacifico", cursive' },
    lato: { label: 'Lato (clean)', css: '"Lato", sans-serif' }
  };

  var THEMES = {
    chalk: { label: 'Chalkboard', bg: '#20302b', text: '#f4f1e6', accent: '#ffd166', headFont: 'marker', bodyFont: 'oswald' },
    steak: { label: 'Steakhouse', bg: '#1c1210', text: '#f3e6d3', accent: '#d9a05b', headFont: 'playfair', bodyFont: 'lato' },
    sports: { label: 'Sports bar', bg: '#0b1b33', text: '#ffffff', accent: '#ff8a1f', headFont: 'bebas', bodyFont: 'oswald' },
    cafe: { label: 'Bright cafe', bg: '#fbfaf5', text: '#2b2a28', accent: '#b3401f', headFont: 'playfair', bodyFont: 'lato' },
    cantina: { label: 'Cantina', bg: '#0c4a4e', text: '#fff7e8', accent: '#ffb545', headFont: 'pacifico', bodyFont: 'lato' },
    neon: { label: 'Late night', bg: '#120a1f', text: '#f5ecff', accent: '#ff5fa8', headFont: 'bebas', bodyFont: 'lato' }
  };

  var DEFAULTS = {
    name: '', logo: '', footer: '',
    look: {
      bg: '#20302b', text: '#f4f1e6', accent: '#ffd166', headFont: 'marker', bodyFont: 'oswald',
      bgImage: '', bgDim: 60, textSize: 100, margin: 4, rotate: 0
    },
    seconds: 12, clock: true, dayStart: '04:00', boards: []
  };

  function fill(target, defaults) {
    for (var k in defaults) {
      if (target[k] === undefined || target[k] === null) {
        target[k] = JSON.parse(JSON.stringify(defaults[k]));
      } else if (typeof defaults[k] === 'object' && !(defaults[k] instanceof Array)) {
        fill(target[k], defaults[k]);
      }
    }
    return target;
  }

  /* Fills in anything missing so menus saved by older versions keep working. */
  function normalize(menu) {
    fill(menu, DEFAULTS);
    for (var i = 0; i < menu.boards.length; i++) {
      var b = fill(menu.boards[i], {
        id: 'b' + i, on: true, title: '', subtitle: '', layout: 'list', columns: 0, image: '', items: [],
        when: { type: 'always', days: [], from: '', to: '', start: '', end: '' }
      });
      for (var j = 0; j < b.items.length; j++) {
        fill(b.items[j], { heading: false, name: '', desc: '', price: '', image: '', status: 'on' });
      }
    }
    return menu;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  function minutes(hhmm) {
    var m = /^(\d\d):(\d\d)$/.exec(hhmm || '');
    return m ? m[1] * 60 + +m[2] : null;
  }

  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12); }

  /* The day the business is still working: 1 AM Saturday belongs to Friday. */
  function businessDay(now, dayStart) {
    var before = now.getHours() * 60 + now.getMinutes() < (minutes(dayStart) || 0);
    return addDays(now, before ? -1 : 0);
  }

  function runsOnDay(board, day) {
    var w = board.when;
    if (w.type === 'days') return w.days.indexOf(day.getDay()) >= 0;
    if (w.type === 'dates') {
      var k = dateKey(day);
      return (!w.from || k >= w.from) && (!w.to || k <= w.to);
    }
    return true;
  }

  function isActive(board, now, dayStart) {
    if (!board.on) return false;
    var day = businessDay(now, dayStart);
    var s = minutes(board.when.start), e = minutes(board.when.end);
    if (s === null && e === null) return runsOnDay(board, day);
    var open = minutes(dayStart) || 0;
    // Count every time from the start of the business day so late hours sort after noon.
    var t = (now.getHours() * 60 + now.getMinutes() - open + 1440) % 1440;
    s = s === null ? 0 : (s - open + 1440) % 1440;
    e = e === null ? 1440 : (e - open + 1440) % 1440 || 1440;
    if (s < e) return t >= s && t < e && runsOnDay(board, day);
    // Runs past the start of the next business day.
    return (t >= s && runsOnDay(board, day)) || (t < e && runsOnDay(board, addDays(day, -1)));
  }

  function hasContent(board) {
    if (board.layout === 'poster') return !!board.image;
    if (!board.items.length) return !!(board.title || board.subtitle);
    for (var i = 0; i < board.items.length; i++) {
      if (!board.items[i].heading && board.items[i].status !== 'hidden') return true;
    }
    return false;
  }

  return {
    FONTS: FONTS, THEMES: THEMES, normalize: normalize, dateKey: dateKey, addDays: addDays,
    businessDay: businessDay, runsOnDay: runsOnDay, isActive: isActive, hasContent: hasContent
  };
})();
if (typeof module !== 'undefined') module.exports = MB;
