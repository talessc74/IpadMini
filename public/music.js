/*
 * Atalhos de playlist: cada botão abre o app Música direto na playlist.
 * ES5 puro (Safari do iOS 9). A página não consegue controlar o app Música;
 * o toque só abre a playlist, e o play é dado lá.
 * Só aparece se houver playlists em "music" no config.json.
 */
(function () {
  'use strict';

  var box = document.getElementById('music');
  if (!box) return;

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function tile(name, href, hint, icon) {
    return '<a class="tile music" href="' + escapeHtml(href) + '"><div class="card">' +
      '<div class="icon">' + icon + '</div>' +
      '<div class="name">' + escapeHtml(name) + '</div>' +
      '<div class="state">' + hint + '</div></div></a>';
  }

  function render(data) {
    var list = (data && data.playlists) || [];
    if (!list.length && !(data && data.openApp)) { box.innerHTML = ''; return; }
    var html = '<h2>Música</h2><div class="grid">';
    for (var i = 0; i < list.length; i++) {
      html += tile(list[i].name, list[i].url, 'Abrir no Música', '🎵');
    }
    if (data.openApp) html += tile('App Música', data.openApp, 'Outras playlists', '🎶');
    html += '</div>';
    box.innerHTML = html;
  }

  // Sem isto o Safari do iOS não aplica :active (feedback do toque).
  document.addEventListener('touchstart', function () {}, false);

  var xhr = new XMLHttpRequest();
  xhr.open('GET', '/api/music?_=' + new Date().getTime(), true);
  xhr.onreadystatechange = function () {
    if (xhr.readyState !== 4 || xhr.status !== 200) return;
    try { render(JSON.parse(xhr.responseText)); } catch (e) { /* ignora */ }
  };
  xhr.send();
})();
