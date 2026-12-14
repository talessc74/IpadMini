#!/usr/bin/env node
/*
 * Painel da casa para iPad antigo.
 *
 * Serve a pasta public/ e expõe uma API mínima (/api/state e /api/set) que
 * repassa para a API REST do homebridge-config-ui-x. O usuário e a senha do
 * Homebridge ficam só neste servidor; o iPad nunca vê o token.
 *
 * Sem dependências: só módulos do Node.
 */
'use strict';

var http = require('http');
var https = require('https');
var fs = require('fs');
var path = require('path');
var url = require('url');

var CONFIG_PATH = process.env.CASA_CONFIG || path.join(__dirname, 'config.json');
var PUBLIC_DIR = path.join(__dirname, 'public');

function loadConfig() {
  var cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (e) {
    console.error('Não consegui ler ' + CONFIG_PATH + ': ' + e.message);
    console.error('Copie config.example.json para config.json e ajuste.');
    process.exit(1);
  }
  cfg.listenHost = cfg.listenHost || '0.0.0.0';
  cfg.listenPort = cfg.listenPort || 8090;
  cfg.homebridgeUrl = (cfg.homebridgeUrl || 'http://127.0.0.1:8581').replace(/\/+$/, '');
  cfg.hide = cfg.hide || [];
  cfg.rename = cfg.rename || {};
  cfg.cacheMs = typeof cfg.cacheMs === 'number' ? cfg.cacheMs : 1500;
  cfg.rooms = cfg.rooms || {};               // { "nome no painel": "Cômodo" }
  cfg.limits = cfg.limits || {};             // { "nome do sensor": { "min": 18, "max": 28 } }
  cfg.allOffExclude = cfg.allOffExclude || []; // nomes/ids que "Desligar tudo" não toca
  cfg.news = cfg.news || { feeds: [] };      // sem "news" no config: faixa de notícias desligada
  cfg.news.feeds = cfg.news.feeds || [];
  cfg.news.refreshMinutes = cfg.news.refreshMinutes || 20;
  cfg.news.maxItems = cfg.news.maxItems || 30;
  cfg.news.maxAgeHours = cfg.news.maxAgeHours || 24;
  cfg.news.blockWords = cfg.news.blockWords || [];
  cfg.jokes = cfg.jokes || { enabled: false }; // charadas/piadas infantis na faixa do rodapé
  cfg.jokes.every = cfg.jokes.every || 3;      // uma piada a cada N manchetes
  cfg.jokes.file = cfg.jokes.file || path.join(__dirname, 'data', 'piadas.json');
  cfg.music = cfg.music || {};                 // atalhos de playlist do app Música
  cfg.music.playlists = cfg.music.playlists || [];
  cfg.music.convertLinks = cfg.music.convertLinks !== false;
  cfg.music.showOpenApp = cfg.music.showOpenApp !== false && cfg.music.playlists.length > 0;
  cfg.allowedNetworks = cfg.allowedNetworks || [
    '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10'
  ];
  return cfg;
}

var cfg = loadConfig();

/* ---------- controle de acesso por rede ---------- */

function ipToInt(ip) {
  var p = ip.split('.');
  if (p.length !== 4) return null;
  var n = 0;
  for (var i = 0; i < 4; i++) {
    var v = parseInt(p[i], 10);
    if (isNaN(v) || v < 0 || v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function ipAllowed(ip) {
  if (!ip) return false;
  if (ip === '::1') ip = '127.0.0.1';
  if (ip.indexOf('::ffff:') === 0) ip = ip.substr(7);
  var n = ipToInt(ip);
  if (n === null) return false; // IPv6 externo: recusa
  for (var i = 0; i < cfg.allowedNetworks.length; i++) {
    var parts = cfg.allowedNetworks[i].split('/');
    var base = ipToInt(parts[0]);
    var bits = parts.length > 1 ? parseInt(parts[1], 10) : 32;
    if (base === null) continue;
    var size = Math.pow(2, 32 - bits);
    if (Math.floor(n / size) === Math.floor(base / size)) return true;
  }
  return false;
}

/* ---------- cliente da API do homebridge-config-ui-x ---------- */

var token = null;

function hbRequest(method, pathname, body, useToken, cb) {
  var target = url.parse(cfg.homebridgeUrl + pathname);
  var lib = target.protocol === 'https:' ? https : http;
  var data = body ? JSON.stringify(body) : null;
  var headers = { 'Accept': 'application/json' };
  if (data) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(data);
  }
  if (useToken && token) headers['Authorization'] = 'Bearer ' + token;
  var req = lib.request({
    method: method,
    hostname: target.hostname,
    port: target.port,
    path: target.path,
    headers: headers,
    rejectUnauthorized: cfg.homebridgeRejectUnauthorized !== false,
    timeout: 15000
  }, function (res) {
    var chunks = [];
    res.on('data', function (c) { chunks.push(c); });
    res.on('end', function () {
      var text = Buffer.concat(chunks).toString('utf8');
      var json = null;
      try { json = text ? JSON.parse(text) : null; } catch (e) { /* não é JSON */ }
      cb(null, res.statusCode, json, text);
    });
  });
  req.on('timeout', function () { req.destroy(new Error('timeout falando com o Homebridge')); });
  req.on('error', function (err) { cb(err); });
  if (data) req.write(data);
  req.end();
}

function login(cb) {
  var done = function (err, status, json, text) {
    if (err) return cb(err);
    if (status >= 200 && status < 300 && json && json.access_token) {
      token = json.access_token;
      return cb(null);
    }
    cb(new Error('login no Homebridge falhou (HTTP ' + status + '): ' + (text || '').slice(0, 200)));
  };
  if (cfg.noAuth) {
    hbRequest('POST', '/api/auth/noauth', {}, false, done);
  } else {
    var body = { username: cfg.username, password: cfg.password };
    if (cfg.otp) body.otp = cfg.otp;
    hbRequest('POST', '/api/auth/login', body, false, done);
  }
}

// Faz a chamada autenticada; se o token venceu (401), faz login e tenta de novo uma vez.
function hbAuthed(method, pathname, body, cb) {
  var attempt = function (retry) {
    if (!token) {
      return login(function (err) {
        if (err) return cb(err);
        attempt(false);
      });
    }
    hbRequest(method, pathname, body, true, function (err, status, json, text) {
      if (err) return cb(err);
      if (status === 401 && retry) {
        token = null;
        return attempt(false);
      }
      cb(null, status, json, text);
    });
  };
  attempt(true);
}

/* ---------- tradução dos serviços HAP para algo simples ---------- */

// Tipos de serviço que viram botão (liga/desliga).
var TOGGLE_KINDS = {
  Lightbulb: 'luz',
  Switch: 'interruptor',
  Outlet: 'tomada',
  Fan: 'ventilador',
  Fanv2: 'ventilador',
  AirPurifier: 'purificador',
  Television: 'tv'
};

// Sensores mostrados só para leitura.
var SENSOR_KINDS = {
  ContactSensor: 'porta',
  MotionSensor: 'movimento',
  OccupancySensor: 'presença',
  LeakSensor: 'vazamento',
  TemperatureSensor: 'temperatura',
  HumiditySensor: 'umidade',
  LightSensor: 'luminosidade',
  SmokeSensor: 'fumaça'
};

function findChar(svc, type) {
  var list = svc.serviceCharacteristics || [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].type === type) return list[i];
  }
  return null;
}

function isHidden(svc, name) {
  for (var i = 0; i < cfg.hide.length; i++) {
    if (cfg.hide[i] === svc.uniqueId || cfg.hide[i] === name) return true;
  }
  return false;
}

function displayName(svc) {
  var info = svc.accessoryInformation || {};
  var n = svc.serviceName || info.Name || svc.humanType || svc.type;
  if (cfg.rename[svc.uniqueId]) return cfg.rename[svc.uniqueId];
  if (cfg.rename[n]) return cfg.rename[n];
  return n;
}

function simplify(services) {
  var out = [];
  for (var i = 0; i < services.length; i++) {
    var svc = services[i];
    var name = displayName(svc);
    if (isHidden(svc, name)) continue;
    var item = null;

    if (TOGGLE_KINDS[svc.type]) {
      var onChar = findChar(svc, 'On');
      var ctl = 'On';
      if (!onChar || !onChar.canWrite) {
        onChar = findChar(svc, 'Active');
        ctl = 'Active';
      }
      if (!onChar || !onChar.canWrite) continue;
      item = {
        id: svc.uniqueId,
        name: name,
        kind: TOGGLE_KINDS[svc.type],
        type: svc.type,
        control: ctl,
        on: !!onChar.value && onChar.value !== 0
      };
      var bri = findChar(svc, 'Brightness');
      if (bri && typeof bri.value === 'number') item.brightness = bri.value;
      var inUse = findChar(svc, 'OutletInUse');
      if (inUse) item.inUse = !!inUse.value;
    } else if (SENSOR_KINDS[svc.type]) {
      item = { id: svc.uniqueId, name: name, kind: SENSOR_KINDS[svc.type], type: svc.type };
      var c;
      if ((c = findChar(svc, 'ContactSensorState'))) {
        // 0 = contato detectado (fechada), 1 = sem contato (aberta)
        item.open = c.value === 1;
        item.text = item.open ? 'Aberta' : 'Fechada';
        item.alert = item.open;
      } else if ((c = findChar(svc, 'MotionDetected'))) {
        item.alert = !!c.value;
        item.text = c.value ? 'Movimento' : 'Parado';
      } else if ((c = findChar(svc, 'OccupancyDetected'))) {
        item.alert = c.value === 1;
        item.text = c.value === 1 ? 'Ocupado' : 'Vazio';
      } else if ((c = findChar(svc, 'LeakDetected'))) {
        item.alert = c.value === 1;
        item.text = c.value === 1 ? 'VAZAMENTO' : 'Seco';
      } else if ((c = findChar(svc, 'SmokeDetected'))) {
        item.alert = c.value === 1;
        item.text = c.value === 1 ? 'FUMAÇA' : 'Normal';
      } else if ((c = findChar(svc, 'CurrentTemperature'))) {
        item.value = c.value;
        item.text = (Math.round(c.value * 10) / 10).toString().replace('.', ',') + ' °C';
      } else if ((c = findChar(svc, 'CurrentRelativeHumidity'))) {
        item.value = c.value;
        item.text = Math.round(c.value) + ' %';
      } else if ((c = findChar(svc, 'CurrentAmbientLightLevel'))) {
        item.text = Math.round(c.value) + ' lux';
      } else {
        continue;
      }
      var lowBat = findChar(svc, 'StatusLowBattery');
      if (lowBat && lowBat.value === 1) item.lowBattery = true;
    }

    if (item) {
      if (item.control && excludedFromAllOff(item)) item.keepOn = true;
      var room = cfg.rooms[item.name] || cfg.rooms[item.id];
      if (room) item.room = room;
      var lim = cfg.limits[item.name] || cfg.limits[item.id];
      if (lim && typeof item.value === 'number') {
        if (typeof lim.max === 'number' && item.value > lim.max) { item.alert = true; item.limitText = 'acima de ' + lim.max; }
        if (typeof lim.min === 'number' && item.value < lim.min) { item.alert = true; item.limitText = 'abaixo de ' + lim.min; }
      }
      out.push(item);
    }
  }
  out.sort(function (a, b) {
    var ga = a.control ? 0 : 1, gb = b.control ? 0 : 1;
    if (ga !== gb) return ga - gb;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
  return out;
}

/* ---------- cache do estado ---------- */

var cache = { at: 0, items: null, raw: null };
var pending = [];

function getState(force, cb) {
  if (!force && cache.items && Date.now() - cache.at < cfg.cacheMs) {
    return cb(null, cache.items);
  }
  pending.push(cb);
  if (pending.length > 1) return; // já tem uma busca em andamento
  hbAuthed('GET', '/api/accessories', null, function (err, status, json, text) {
    var waiting = pending;
    pending = [];
    var e = err;
    if (!e && status !== 200) {
      e = new Error('Homebridge respondeu HTTP ' + status + ' em /api/accessories: ' + (text || '').slice(0, 200));
    }
    if (!e && !Array.isArray(json)) e = new Error('resposta inesperada de /api/accessories');
    if (e) {
      for (var i = 0; i < waiting.length; i++) waiting[i](e);
      return;
    }
    cache = { at: Date.now(), items: simplify(json), raw: json };
    for (var j = 0; j < waiting.length; j++) waiting[j](null, cache.items);
  });
}

function findItem(id) {
  if (!cache.items) return null;
  for (var i = 0; i < cache.items.length; i++) {
    if (cache.items[i].id === id) return cache.items[i];
  }
  return null;
}

/* ---------- servidor HTTP ---------- */

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

function sendJson(res, status, obj) {
  var body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function serveStatic(req, res, pathname) {
  if (pathname.charAt(pathname.length - 1) === '/') pathname += 'index.html';
  var file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(pathname)));
  if (file.indexOf(PUBLIC_DIR + path.sep) !== 0) {
    res.writeHead(403); return res.end();
  }
  fs.readFile(file, function (err, data) {
    if (err) { res.writeHead(404); return res.end('não encontrado'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}

function readBody(req, cb) {
  var chunks = [], size = 0;
  req.on('data', function (c) {
    size += c.length;
    if (size > 10000) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', function () {
    try { cb(null, JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
    catch (e) { cb(e); }
  });
}

function handleSet(req, res) {
  readBody(req, function (err, body) {
    if (err || !body || typeof body.id !== 'string') {
      return sendJson(res, 400, { error: 'pedido inválido' });
    }
    var go = function () {
      var item = findItem(body.id);
      if (!item || !item.control) {
        return sendJson(res, 404, { error: 'acessório não encontrado ou não controlável' });
      }
      var value;
      if (body.brightness !== undefined && item.brightness !== undefined) {
        var b = Math.max(0, Math.min(100, Math.round(Number(body.brightness))));
        if (isNaN(b)) return sendJson(res, 400, { error: 'brilho inválido' });
        return putChar(res, item, 'Brightness', b);
      }
      value = !!body.on;
      if (item.control === 'Active') value = value ? 1 : 0;
      putChar(res, item, item.control, value);
    };
    if (findItem(body.id)) go();
    else getState(true, function (e) {
      if (e) return sendJson(res, 502, { error: e.message });
      go();
    });
  });
}

function putChar(res, item, characteristicType, value) {
  hbAuthed('PUT', '/api/accessories/' + encodeURIComponent(item.id),
    { characteristicType: characteristicType, value: value },
    function (err, status, json, text) {
      if (err) return sendJson(res, 502, { error: err.message });
      if (status < 200 || status >= 300) {
        return sendJson(res, 502, { error: 'Homebridge respondeu HTTP ' + status + ': ' + (text || '').slice(0, 200) });
      }
      cache.at = 0; // força nova leitura na próxima consulta
      getState(true, function (e, items) {
        if (e) return sendJson(res, 200, { ok: true });
        sendJson(res, 200, { ok: true, item: findItem(item.id), items: items });
      });
    });
}

function excludedFromAllOff(item) {
  for (var i = 0; i < cfg.allOffExclude.length; i++) {
    if (cfg.allOffExclude[i] === item.id || cfg.allOffExclude[i] === item.name) return true;
  }
  return false;
}

// Desliga, um por vez, tudo que estiver ligado (menos o que estiver em allOffExclude).
function handleAllOff(req, res) {
  getState(true, function (err, items) {
    if (err) return sendJson(res, 502, { error: err.message });
    var todo = [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].control && items[i].on && !excludedFromAllOff(items[i])) todo.push(items[i]);
    }
    var failed = [];
    var next = function (k) {
      if (k >= todo.length) {
        cache.at = 0;
        return getState(true, function (e, fresh) {
          sendJson(res, failed.length ? 502 : 200, {
            ok: !failed.length, turnedOff: todo.length - failed.length, failed: failed,
            error: failed.length ? 'não desligou: ' + failed.join(', ') : undefined,
            items: e ? undefined : fresh
          });
        });
      }
      var it = todo[k];
      hbAuthed('PUT', '/api/accessories/' + encodeURIComponent(it.id),
        { characteristicType: it.control, value: it.control === 'Active' ? 0 : false },
        function (e2, status) {
          if (e2 || status < 200 || status >= 300) failed.push(it.name);
          next(k + 1);
        });
    };
    next(0);
  });
}

var server = http.createServer(function (req, res) {
  var ip = req.socket.remoteAddress;
  if (!ipAllowed(ip)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Acesso negado para ' + ip);
  }
  var pathname = url.parse(req.url).pathname;

  if (pathname === '/api/state' && req.method === 'GET') {
    return getState(false, function (err, items) {
      if (err) return sendJson(res, 502, { error: err.message });
      sendJson(res, 200, { items: items, time: Date.now() });
    });
  }
  if (pathname === '/api/music' && req.method === 'GET') {
    return sendJson(res, 200, musicShortcuts());
  }
  if (pathname === '/api/news' && req.method === 'GET') {
    return sendJson(res, 200, { items: ticker.items, updated: ticker.updated });
  }
  if (pathname === '/api/all-off' && req.method === 'POST') {
    return handleAllOff(req, res);
  }
  if (pathname === '/api/set' && req.method === 'POST') {
    return handleSet(req, res);
  }
  if (pathname === '/api/debug' && req.method === 'GET' && cfg.debug) {
    return getState(true, function (err) {
      if (err) return sendJson(res, 502, { error: err.message });
      sendJson(res, 200, cache.raw);
    });
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
  res.writeHead(405); res.end();
});

/* ---------- atalhos de playlist (app Música) ---------- */

// Links de compartilhamento novos (music.apple.com, de 2019) não existem no iOS 9.
// Converte para o formato antigo, que o iOS 9 abre no app Música:
//   https://music.apple.com/br/playlist/nome/pl.u-abc  ->
//   https://itunes.apple.com/br/playlist/nome/idpl.u-abc?app=music
function legacyMusicLink(u) {
  var m = /^https?:\/\/(?:embed\.)?music\.apple\.com\/([a-z]{2})\/playlist\/(?:([^\/?#]+)\/)?(pl\.[^\/?#]+)/i.exec(u);
  if (!m) return u;
  return 'https://itunes.apple.com/' + m[1] + '/playlist/' + (m[2] ? m[2] + '/' : '') + 'id' + m[3] + '?app=music';
}

function musicShortcuts() {
  var out = [];
  for (var i = 0; i < cfg.music.playlists.length; i++) {
    var p = cfg.music.playlists[i];
    if (!p || !p.name || !p.url) continue;
    // "openUrl" no config, se existir, é usado do jeito que está (para testar outros formatos).
    out.push({ name: p.name, url: p.openUrl || (cfg.music.convertLinks ? legacyMusicLink(p.url) : p.url) });
  }
  return { playlists: out, openApp: cfg.music.showOpenApp ? 'music://' : null };
}

/* ---------- notícias (RSS/Atom lidos pelo servidor) ---------- */

var news = { items: [], updated: 0 };
var ticker = { items: [], updated: 0 }; // notícias + piadas, na ordem em que a página mostra

function loadJokes() {
  if (!cfg.jokes.enabled) return [];
  try {
    var list = JSON.parse(fs.readFileSync(cfg.jokes.file, 'utf8'));
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].q && list[i].a) out.push({ title: list[i].q, answer: list[i].a, source: 'Charada' });
    }
    return out;
  } catch (e) {
    console.error('Piadas: não consegui ler ' + cfg.jokes.file + ': ' + e.message);
    return [];
  }
}

function shuffle(a) {
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

// Intercala uma piada a cada N manchetes. Sem notícias, só piadas. O arquivo é relido
// a cada montagem, então dá para editar data/piadas.json sem reiniciar o serviço.
function buildTicker() {
  var jokes = shuffle(loadJokes());
  var out = [], k = 0;
  if (!news.items.length) {
    out = jokes;
  } else {
    for (var i = 0; i < news.items.length; i++) {
      out.push(news.items[i]);
      if ((i + 1) % cfg.jokes.every === 0 && jokes.length) out.push(jokes[k++ % jokes.length]);
    }
  }
  ticker = { items: out, updated: Date.now() };
}

function fetchUrl(u, redirectsLeft, cb) {
  var target = url.parse(u);
  var lib = target.protocol === 'https:' ? https : http;
  var req = lib.get({
    hostname: target.hostname, port: target.port, path: target.path,
    headers: { 'User-Agent': 'casa-painel/1.0 (leitor RSS)', 'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
    timeout: 15000
  }, function (res) {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
      res.resume();
      return fetchUrl(url.resolve(u, res.headers.location), redirectsLeft - 1, cb);
    }
    if (res.statusCode !== 200) { res.resume(); return cb(new Error('HTTP ' + res.statusCode)); }
    var chunks = [], size = 0;
    res.on('data', function (c) {
      size += c.length;
      if (size > 3 * 1024 * 1024) { req.destroy(new Error('feed grande demais')); return; }
      chunks.push(c);
    });
    res.on('end', function () { cb(null, Buffer.concat(chunks).toString('utf8')); });
  });
  req.on('timeout', function () { req.destroy(new Error('timeout')); });
  req.on('error', function (e) { cb(e); });
}

function decodeEntities(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, function (m, h) { return String.fromCodePoint(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (m, d) { return String.fromCodePoint(parseInt(d, 10)); })
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
}

function tagText(block, names) {
  for (var i = 0; i < names.length; i++) {
    var m = new RegExp('<' + names[i] + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + names[i] + '>', 'i').exec(block);
    if (m) return decodeEntities(m[1]);
  }
  return '';
}

function parseFeed(xml, source) {
  var out = [];
  var re = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, m;
  while ((m = re.exec(xml))) {
    var title = tagText(m[2], ['title']);
    if (!title) continue;
    var date = Date.parse(tagText(m[2], ['pubDate', 'published', 'updated', 'dc:date']));
    out.push({ title: title, source: source, time: isNaN(date) ? 0 : date });
  }
  return out;
}

function blocked(title) {
  var t = title.toLowerCase();
  for (var i = 0; i < cfg.news.blockWords.length; i++) {
    if (t.indexOf(String(cfg.news.blockWords[i]).toLowerCase()) !== -1) return true;
  }
  return false;
}

function refreshNews() {
  var feeds = cfg.news.feeds;
  if (!feeds.length) return;
  var all = [], left = feeds.length;
  feeds.forEach(function (f) {
    fetchUrl(f.url, 3, function (err, xml) {
      if (err) console.error('Notícias: falha em ' + f.name + ': ' + err.message);
      else all = all.concat(parseFeed(xml, f.name));
      if (--left > 0) return;
      var minTime = Date.now() - cfg.news.maxAgeHours * 3600 * 1000;
      var seen = {}, list = [];
      all.sort(function (a, b) { return b.time - a.time; });
      for (var i = 0; i < all.length && list.length < cfg.news.maxItems; i++) {
        var it = all[i], key = it.title.toLowerCase();
        if (seen[key] || blocked(it.title) || (it.time && it.time < minTime)) continue;
        seen[key] = true;
        list.push({ title: it.title, source: it.source });
      }
      // Se todas as fontes falharem, mantém as manchetes anteriores.
      if (list.length) news = { items: list, updated: Date.now() };
      buildTicker();
    });
  });
}

buildTicker();
refreshNews();
setInterval(function () {
  if (cfg.news.feeds.length) refreshNews();
  else buildTicker(); // só piadas: embaralha de novo de tempos em tempos
}, cfg.news.refreshMinutes * 60 * 1000);

server.listen(cfg.listenPort, cfg.listenHost, function () {
  console.log('Painel da casa em http://' + cfg.listenHost + ':' + cfg.listenPort +
    ' -> Homebridge ' + cfg.homebridgeUrl);
});
