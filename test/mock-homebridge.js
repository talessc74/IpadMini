/*
 * Imita a API do homebridge-config-ui-x (login + /api/accessories) para testar
 * o painel sem o Homebridge de verdade. Uso: node test/mock-homebridge.js [porta]
 */
'use strict';
var http = require('http');
var PORT = parseInt(process.argv[2] || '18581', 10);
var TOKEN = 'token-de-teste';

function ch(type, value, canWrite, extra) {
  var c = { type: type, value: value, canRead: true, canWrite: !!canWrite };
  for (var k in extra || {}) c[k] = extra[k];
  return c;
}
function svc(id, type, name, chars) {
  return { uniqueId: id, type: type, serviceName: name, humanType: type,
    accessoryInformation: { Name: name, Manufacturer: 'Teste' }, serviceCharacteristics: chars };
}

var services = [
  svc('a1', 'Lightbulb', 'Luz da Sala', [ch('On', true, true), ch('Brightness', 70, true)]),
  svc('a2', 'Lightbulb', 'Luz do Quarto', [ch('On', false, true)]),
  svc('a3', 'Outlet', 'Tomada Cafeteira', [ch('On', false, true), ch('OutletInUse', false)]),
  svc('a4', 'Switch', 'Ventilador Escritório', [ch('On', 1, true)]),
  svc('a5', 'Fanv2', 'Purificador Mi', [ch('Active', 0, true)]),
  svc('s1', 'ContactSensor', 'Porta da Frente', [ch('ContactSensorState', 1), ch('StatusLowBattery', 1)]),
  svc('s2', 'ContactSensor', 'Porta da Cozinha', [ch('ContactSensorState', 0)]),
  svc('s3', 'TemperatureSensor', 'Temperatura Sala', [ch('CurrentTemperature', 23.46)]),
  svc('s4', 'HumiditySensor', 'Umidade Sala', [ch('CurrentRelativeHumidity', 61.2)]),
  svc('x1', 'AccessoryInformation', 'Info', [ch('Name', 'x')])
];

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

http.createServer(function (req, res) {
  var body = '';
  req.on('data', function (c) { body += c; });
  req.on('end', function () {
    if (req.method === 'POST' && req.url === '/api/auth/login') {
      var b = JSON.parse(body || '{}');
      if (b.username === 'admin' && b.password === 'senha') return send(res, 201, { access_token: TOKEN, expires_in: 28800 });
      return send(res, 403, { message: 'Username or password is incorrect.' });
    }
    if (req.method === 'GET' && req.url === '/feed.xml') {
      var d = new Date().toUTCString();
      res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8' });
      return res.end('<?xml version="1.0" encoding="UTF-8"?><rss><channel><title>Teste</title>' +
        '<item><title><![CDATA[Frente fria chega no fim de semana e temperatura cai até 8 °C]]></title><pubDate>' + d + '</pubDate></item>' +
        '<item><title>Museu abre exposição gratuita de dinossauros &amp; fósseis para crianças</title><pubDate>' + d + '</pubDate></item>' +
        '<item><title>Polícia investiga assassinato no centro</title><pubDate>' + d + '</pubDate></item>' +
        '<item><title>Notícia velha demais</title><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate></item>' +
        '</channel></rss>');
    }
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return send(res, 401, { message: 'Unauthorized' });
    if (req.method === 'GET' && req.url === '/api/accessories') return send(res, 200, services);
    var m = /^\/api\/accessories\/([^/]+)$/.exec(req.url);
    if (req.method === 'PUT' && m) {
      var p = JSON.parse(body || '{}');
      for (var i = 0; i < services.length; i++) {
        if (services[i].uniqueId !== decodeURIComponent(m[1])) continue;
        var cs = services[i].serviceCharacteristics;
        for (var j = 0; j < cs.length; j++) {
          if (cs[j].type === p.characteristicType && cs[j].canWrite) {
            cs[j].value = p.value;
            return send(res, 200, services[i]);
          }
        }
        return send(res, 400, { message: 'characteristic not found' });
      }
      return send(res, 404, { message: 'not found' });
    }
    send(res, 404, { message: 'not found' });
  });
}).listen(PORT, '127.0.0.1', function () { console.log('mock em ' + PORT); });
