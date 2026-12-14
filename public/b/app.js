/*
 * Painel da casa - versão B. ES5 puro para Safari do iOS 9.
 * Sem fetch, sem arrow functions, sem let/const, sem Promise, sem módulos.
 *
 * Diferenças para a versão A:
 *  - a barra de resumo é o cabeçalho; o horário só aparece quando os dados envelhecem;
 *  - botão "Desligar tudo" com confirmação por segundo toque;
 *  - controles agrupados por cômodo (campo "rooms" no config.json);
 *  - sensores sem alerta viram uma lista compacta no rodapé;
 *  - ícones menores.
 */
(function () {
  'use strict';

  var POLL_MS = 4000;
  var STALE_MS = 15000;
  var CONFIRM_MS = 4000;

  var items = [];
  var busy = {};
  var pollTimer = null;
  var lastOk = 0;
  var allOffBusy = false;
  var confirmTimer = null;

  var ICONS = {
    'luz': '💡', 'tomada': '🔌', 'interruptor': '🔘',
    'ventilador': '🌀', 'purificador': '💨', 'tv': '📺',
    'porta': '🚪', 'movimento': '🏃', 'presença': '👤',
    'vazamento': '💧', 'temperatura': '🌡', 'umidade': '💧',
    'luminosidade': '☀', 'fumaça': '🔥'
  };

  function $(id) { return document.getElementById(id); }
  function hasClass(el, c) { return (' ' + el.className + ' ').indexOf(' ' + c + ' ') > -1; }
  function addClass(el, c) { if (!hasClass(el, c)) el.className = (el.className + ' ' + c).replace(/^\s+/, ''); }
  function removeClass(el, c) {
    el.className = (' ' + el.className + ' ').replace(' ' + c + ' ', ' ').replace(/^\s+|\s+$/g, '');
  }
  function setClass(el, c, on) { if (on) addClass(el, c); else removeClass(el, c); }
  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function now() { return new Date().getTime(); }

  function request(method, path, body, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, path + (method === 'GET' ? '?_=' + now() : ''), true);
    xhr.timeout = 30000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      var data = null;
      try { data = JSON.parse(xhr.responseText); } catch (e) { data = null; }
      if (xhr.status >= 200 && xhr.status < 300) cb(null, data);
      else cb(new Error((data && data.error) || (xhr.status ? 'Erro HTTP ' + xhr.status : 'Sem conexão com o servidor')), data);
    };
    if (body) {
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.send(JSON.stringify(body));
    } else {
      xhr.send();
    }
  }

  function showError(msg) {
    var el = $('error');
    if (msg) { el.innerHTML = escapeHtml(msg); removeClass(el, 'hidden'); }
    else { addClass(el, 'hidden'); el.innerHTML = ''; }
  }

  /* ---------- classificação ---------- */

  function isAttention(it) { return !it.control && (it.alert || it.lowBattery); }

  function countOn() {
    var n = 0;
    for (var i = 0; i < items.length; i++) if (items[i].control && items[i].on) n++;
    return n;
  }

  // Quantos "Desligar tudo" vai desligar (o config.json pode proteger alguns itens).
  function countOffable() {
    var n = 0;
    for (var i = 0; i < items.length; i++) if (items[i].control && items[i].on && !items[i].keepOn) n++;
    return n;
  }

  function stateText(it) {
    if (it.control) {
      var t = it.on ? 'Ligado' : 'Desligado';
      if (it.on && typeof it.brightness === 'number' && it.brightness < 100) t += ' · ' + it.brightness + '%';
      return t;
    }
    var s = it.text || '';
    if (it.limitText) s += ' (' + it.limitText + ')';
    return s;
  }

  /* ---------- desenho ---------- */

  function tileClass(it) {
    var c = 'tile ' + (it.control ? 'button' : 'sensor');
    if (it.control && it.on) c += ' on';
    if (!it.control && it.alert) c += ' alert';
    else if (!it.control && it.lowBattery) c += ' battery';
    if (busy[it.id]) c += ' busy';
    return c;
  }

  function tileInner(it) {
    var html = '<div class="card">';
    if (it.lowBattery) html += '<span class="badge">bateria</span>';
    else if (it.room) html += '<span class="room">' + escapeHtml(it.room) + '</span>';
    html += '<div class="icon">' + (ICONS[it.kind] || '●') + '</div>' +
      '<div class="name">' + escapeHtml(it.name) + '</div>' +
      '<div class="state">' + escapeHtml(stateText(it)) + '</div></div>';
    return html;
  }

  function tile(it) {
    return '<div class="' + tileClass(it) + '" data-id="' + escapeHtml(it.id) + '">' + tileInner(it) + '</div>';
  }

  function renderSummary() {
    var bar = $('bar'), el = $('summary');
    if (!lastOk) return;
    var alerts = [], battery = [], doors = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.type === 'ContactSensor') doors++;
      if (!it.control && it.alert) alerts.push(it.name + ' ' + String(it.text || '').toLowerCase() + (it.limitText ? ' (' + it.limitText + ')' : ''));
      if (it.lowBattery) battery.push(it.name);
    }
    var on = countOn();
    var parts = [];
    if (alerts.length > 2) parts.push('<b>' + alerts.length + ' alertas</b>');
    else if (alerts.length) parts.push('<b>' + escapeHtml(alerts.join(', ')) + '</b>');
    else parts.push(doors ? 'Portas fechadas' : 'Sem alertas');
    parts.push(on === 0 ? 'nada ligado' : (on === 1 ? '1 ligado' : on + ' ligados'));
    if (battery.length) parts.push('bateria fraca: ' + escapeHtml(battery.join(', ')));
    var text = parts.join(' · ');
    el.innerHTML = text.charAt(0).toUpperCase() + text.substr(1);
    bar.className = alerts.length ? 'warn' : (battery.length ? 'notice' : '');
    if (!hasClass($('alloff'), 'confirm')) setClass($('alloff'), 'hidden', countOffable() === 0);
  }

  function renderStale() {
    var el = $('stale');
    if (!lastOk) return;
    var age = now() - lastOk;
    if (age < STALE_MS) { addClass(el, 'hidden'); return; }
    var s = Math.round(age / 1000);
    el.innerHTML = 'Sem atualização há ' + (s < 120 ? s + ' s' : Math.round(s / 60) + ' min') +
      ' — o estado mostrado pode estar errado';
    removeClass(el, 'hidden');
  }

  function render() {
    var att = [], rooms = {}, roomOrder = [], readings = [];
    var i, it;
    for (i = 0; i < items.length; i++) {
      it = items[i];
      if (it.control) {
        var r = it.room || '';
        if (!rooms.hasOwnProperty(r)) { rooms[r] = []; roomOrder.push(r); }
        rooms[r].push(it);
      } else if (isAttention(it)) {
        att.push(it);
      } else {
        readings.push(it);
      }
    }

    var html = '';
    if (att.length) {
      html = '<h2>Atenção</h2><div class="grid">';
      for (i = 0; i < att.length; i++) html += tile(att[i]);
      html += '</div>';
    }
    $('alerts').innerHTML = html;

    // Uma grade só, ordenada por cômodo (sem cômodo por último). O cômodo aparece
    // pequeno no cartão: títulos de seção com 1–2 itens cada empurravam a casa para fora da tela.
    roomOrder.sort(function (a, b) {
      if (a === '') return 1;
      if (b === '') return -1;
      return a.localeCompare(b, 'pt-BR');
    });
    html = att.length ? '<h2>Controles</h2>' : '';
    html += '<div class="grid">';
    for (i = 0; i < roomOrder.length; i++) {
      // Ordem fixa dentro do cômodo: o botão não muda de lugar ao ser tocado.
      for (var j = 0; j < rooms[roomOrder[i]].length; j++) html += tile(rooms[roomOrder[i]][j]);
    }
    html += '</div>';
    if (!items.length) html = '<div style="font-size:17px;padding:10px;color:#888">Nenhum acessório encontrado.</div>';
    $('groups').innerHTML = html;

    html = '';
    for (i = 0; i < readings.length; i++) {
      it = readings[i];
      html += '<span class="r">' + escapeHtml(it.name) + ': <b>' + escapeHtml(stateText(it)) + '</b></span>';
    }
    $('readings').innerHTML = html;

    renderSummary();
    renderStale();
  }

  function findItem(id) {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }

  function anyBusy() {
    if (allOffBusy) return true;
    for (var k in busy) if (busy.hasOwnProperty(k) && busy[k]) return true;
    return false;
  }

  function accept(data) {
    if (data && data.items) {
      items = data.items;
      lastOk = now();
    }
  }

  /* ---------- atualização ---------- */

  function refresh() {
    request('GET', '/api/state', null, function (err, data) {
      if (err) {
        showError('Não consegui ler o estado da casa: ' + err.message);
        renderStale();
      } else if (!anyBusy()) {
        accept(data);
        showError(null);
        render();
      }
      schedule();
    });
  }

  function schedule() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(refresh, POLL_MS);
  }

  /* ---------- comandos ---------- */

  function toggle(id, el) {
    var it = findItem(id);
    if (!it || !it.control || busy[id] || allOffBusy) return;
    var wanted = !it.on;
    busy[id] = true;
    it.on = wanted;
    el.className = tileClass(it);
    el.innerHTML = tileInner(it);
    request('POST', '/api/set', { id: id, on: wanted }, function (err, data) {
      busy[id] = false;
      if (err) {
        it.on = !wanted;
        showError('Falha ao comandar "' + it.name + '": ' + err.message);
        render();
        return;
      }
      showError(null);
      accept(data);
      render();
    });
  }

  function resetAllOff() {
    var b = $('alloff');
    if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
    removeClass(b, 'confirm');
    b.innerHTML = 'Desligar tudo';
    setClass(b, 'hidden', countOffable() === 0);
  }

  function allOffTap() {
    var b = $('alloff');
    if (allOffBusy) return;
    if (!hasClass(b, 'confirm')) {
      // Primeiro toque: pede confirmação. Some sozinho depois de alguns segundos.
      addClass(b, 'confirm');
      var n = countOffable();
      b.innerHTML = 'Toque de novo: desligar ' + (n === 1 ? '1 item' : n + ' itens');
      confirmTimer = setTimeout(resetAllOff, CONFIRM_MS);
      return;
    }
    if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
    allOffBusy = true;
    b.innerHTML = 'Desligando…';
    request('POST', '/api/all-off', {}, function (err, data) {
      allOffBusy = false;
      accept(data);
      if (err) showError('Desligar tudo: ' + err.message);
      else showError(null);
      resetAllOff();
      render();
    });
  }

  /* ---------- eventos ---------- */

  function tileFromEvent(e) {
    var el = e.target;
    while (el && el !== document.body) {
      if (el.getAttribute && el.getAttribute('data-id') && hasClass(el, 'button')) return el;
      el = el.parentNode;
    }
    return null;
  }

  var groups = $('groups');
  groups.addEventListener('touchstart', function (e) {
    var t = tileFromEvent(e);
    if (t) addClass(t, 'pressed');
  }, false);
  function clearPressed() {
    var list = groups.getElementsByTagName('div');
    for (var i = 0; i < list.length; i++) if (hasClass(list[i], 'pressed')) removeClass(list[i], 'pressed');
  }
  groups.addEventListener('touchend', clearPressed, false);
  groups.addEventListener('touchcancel', clearPressed, false);
  groups.addEventListener('click', function (e) {
    var t = tileFromEvent(e);
    if (t) toggle(t.getAttribute('data-id'), t);
  }, false);

  $('alloff').addEventListener('click', function (e) { e.preventDefault(); allOffTap(); }, false);

  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); }, false);
  window.addEventListener('pageshow', function () { refresh(); }, false);
  setInterval(renderStale, 5000);

  refresh();
})();
