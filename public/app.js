/*
 * Painel da casa - ES5 puro para Safari do iOS 9.
 * Sem fetch, sem arrow functions, sem let/const, sem Promise, sem módulos.
 */
(function () {
  'use strict';

  var POLL_MS = 4000;
  var items = [];
  var busy = {};        // id -> true enquanto um comando está em andamento
  var pollTimer = null;
  var lastOk = 0;

  var ICONS = {
    'luz': '💡',          // lâmpada
    'tomada': '🔌',       // plugue
    'interruptor': '🔘',  // botão
    'ventilador': '🌀',
    'purificador': '💨',
    'tv': '📺',
    'porta': '🚪',
    'movimento': '🏃',
    'presença': '👤',
    'vazamento': '💧',
    'temperatura': '🌡',
    'umidade': '💧',
    'luminosidade': '☀',
    'fumaça': '🔥'
  };

  function $(id) { return document.getElementById(id); }

  function hasClass(el, c) { return (' ' + el.className + ' ').indexOf(' ' + c + ' ') > -1; }
  function addClass(el, c) { if (!hasClass(el, c)) el.className = (el.className + ' ' + c).replace(/^\s+/, ''); }
  function removeClass(el, c) {
    el.className = (' ' + el.className + ' ').replace(' ' + c + ' ', ' ').replace(/^\s+|\s+$/g, '');
  }
  function setClass(el, c, on) { if (on) addClass(el, c); else removeClass(el, c); }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function request(method, path, body, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, path + (method === 'GET' ? (path.indexOf('?') > -1 ? '&' : '?') + '_=' + new Date().getTime() : ''), true);
    xhr.timeout = 20000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      var data = null;
      try { data = JSON.parse(xhr.responseText); } catch (e) { data = null; }
      if (xhr.status >= 200 && xhr.status < 300) cb(null, data);
      else cb(new Error((data && data.error) || (xhr.status ? 'Erro HTTP ' + xhr.status : 'Sem conexão com o servidor')));
    };
    xhr.ontimeout = function () { /* onreadystatechange trata com status 0 */ };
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

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function setStatus() {
    var el = $('status');
    if (!lastOk) { el.innerHTML = 'Carregando…'; return; }
    var d = new Date(lastOk);
    el.innerHTML = 'Atualizado às ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function stateText(item) {
    if (item.control) {
      var t = item.on ? 'Ligado' : 'Desligado';
      if (item.on && typeof item.brightness === 'number' && item.brightness < 100) t += ' · ' + item.brightness + '%';
      return t;
    }
    return item.text || '';
  }

  function tileHtml(item) {
    var icon = ICONS[item.kind] || '●';
    var html = '<div class="card">';
    if (item.lowBattery) html += '<span class="badge">bateria</span>';
    html += '<div class="icon">' + icon + '</div>' +
      '<div class="name">' + escapeHtml(item.name) + '</div>' +
      '<div class="state">' + escapeHtml(stateText(item)) + '</div>' +
      '</div>';
    return html;
  }

  function tileClass(item) {
    var c = 'tile ' + (item.control ? 'button' : 'sensor');
    if (item.control && item.on) c += ' on';
    if (!item.control && item.alert) c += ' alert';
    if (busy[item.id]) c += ' busy';
    return c;
  }

  function needsAttention(item) {
    return !item.control && (item.alert || item.lowBattery);
  }

  // Resposta em uma linha para "preciso mudar alguma coisa na casa agora?"
  function renderSummary() {
    var el = $('summary');
    if (!lastOk) { el.innerHTML = ''; el.className = ''; return; }
    var alerts = [], battery = [], onCount = 0, doors = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.control && it.on) onCount++;
      if (it.type === 'ContactSensor') doors++;
      if (!it.control && it.alert) alerts.push(it.name + ' ' + String(it.text || '').toLowerCase());
      if (it.lowBattery) battery.push(it.name);
    }
    var parts = [];
    if (alerts.length > 2) parts.push('<b>' + alerts.length + ' alertas</b>');
    else if (alerts.length) parts.push('<b>' + escapeHtml(alerts.join(', ')) + '</b>');
    else parts.push(doors ? 'Portas fechadas' : 'Sem alertas');
    parts.push(onCount === 0 ? 'nada ligado' : (onCount === 1 ? '1 ligado' : onCount + ' ligados'));
    if (battery.length) parts.push('bateria fraca: ' + escapeHtml(battery.join(', ')));
    var text = parts.join(' · ');
    el.innerHTML = text.charAt(0).toUpperCase() + text.substr(1);
    el.className = alerts.length ? 'warn' : (battery.length ? 'notice' : 'ok');
  }

  function render() {
    var ah = [], ch = [], sh = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var html = '<div class="' + tileClass(it) + '" data-id="' + escapeHtml(it.id) + '">' + tileHtml(it) + '</div>';
      if (it.control) ch.push(html);
      else if (needsAttention(it)) ah.push(html);
      else sh.push(html);
    }
    $('alerts').innerHTML = ah.join('');
    $('controls').innerHTML = ch.join('');
    $('sensors').innerHTML = sh.join('');
    setClass($('alerts-title'), 'hidden', ah.length === 0);
    setClass($('controls-title'), 'hidden', ah.length === 0 || ch.length === 0);
    setClass($('sensors-title'), 'hidden', sh.length === 0);
    if (!items.length && lastOk) {
      $('controls').innerHTML = '<div style="font-size:17px;padding:10px;color:#888">Nenhum acessório encontrado.</div>';
    }
    renderSummary();
  }

  function findItem(id) {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }

  function anyBusy() {
    for (var k in busy) if (busy.hasOwnProperty(k) && busy[k]) return true;
    return false;
  }

  function refresh() {
    request('GET', 'api/state', null, function (err, data) {
      if (err) {
        showError('Não consegui ler o estado da casa: ' + err.message);
      } else if (!anyBusy()) {
        // Não redesenha no meio de um comando, para o botão não "piscar".
        items = data.items || [];
        lastOk = new Date().getTime();
        showError(null);
        render();
      }
      setStatus();
      schedule();
    });
  }

  function schedule() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(refresh, POLL_MS);
  }

  function toggle(id, tileEl) {
    var item = findItem(id);
    if (!item || !item.control || busy[id]) return;
    var wanted = !item.on;
    busy[id] = true;
    // Mostra o novo estado na hora (otimista); corrige se der erro.
    item.on = wanted;
    tileEl.className = tileClass(item);
    tileEl.innerHTML = tileHtml(item);

    request('POST', 'api/set', { id: id, on: wanted }, function (err, data) {
      busy[id] = false;
      if (err) {
        item.on = !wanted;
        showError('Falha ao comandar "' + item.name + '": ' + err.message);
        render();
        var el = findTileEl(id);
        if (el) {
          addClass(el, 'failed');
          setTimeout(function () { removeClass(el, 'failed'); }, 1200);
        }
        return;
      }
      showError(null);
      if (data && data.items) {
        items = data.items;
        lastOk = new Date().getTime();
        setStatus();
      }
      render();
    });
  }

  function findTileEl(id) {
    var list = $('controls').childNodes;
    for (var i = 0; i < list.length; i++) {
      if (list[i].getAttribute && list[i].getAttribute('data-id') === id) return list[i];
    }
    return null;
  }

  function tileFromEvent(e) {
    var el = e.target;
    while (el && el !== document.body) {
      if (el.getAttribute && el.getAttribute('data-id') && hasClass(el, 'button')) return el;
      el = el.parentNode;
    }
    return null;
  }

  // Toque: feedback visual imediato no touchstart, ação no click.
  var controlsEl = $('controls');
  controlsEl.addEventListener('touchstart', function (e) {
    var t = tileFromEvent(e);
    if (t) addClass(t, 'pressed');
  }, false);
  function clearPressed() {
    var list = controlsEl.childNodes;
    for (var i = 0; i < list.length; i++) if (list[i].className) removeClass(list[i], 'pressed');
  }
  controlsEl.addEventListener('touchend', clearPressed, false);
  controlsEl.addEventListener('touchcancel', clearPressed, false);
  controlsEl.addEventListener('click', function (e) {
    var t = tileFromEvent(e);
    if (t) toggle(t.getAttribute('data-id'), t);
  }, false);

  $('reload').addEventListener('click', function (e) {
    e.preventDefault();
    $('status').innerHTML = 'Atualizando…';
    refresh();
  }, false);

  // Quando o iPad volta do bloqueio, atualiza na hora.
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refresh();
  }, false);
  window.addEventListener('pageshow', function () { refresh(); }, false);

  refresh();
})();
