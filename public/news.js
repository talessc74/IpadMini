/*
 * Faixa de notícias no rodapé. ES5 puro (Safari do iOS 9).
 * Uma manchete por vez, troca com esmaecimento: nada rolando, para não competir
 * com os alertas da casa e não pesar no iPad mini.
 * Só aparece se o servidor tiver feeds configurados ("news" no config.json).
 */
(function () {
  'use strict';

  var SHOW_MS = 12000;            // tempo de cada manchete
  var FADE_MS = 600;              // igual à transição do CSS
  var RELOAD_MS = 10 * 60 * 1000; // busca a lista de novo no servidor

  var bar = document.getElementById('news');
  if (!bar) return;
  var textEl = bar.getElementsByTagName('span')[1];
  var srcEl = bar.getElementsByTagName('span')[0];
  var list = [];
  var pos = 0;
  var timer = null;

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function show(i) {
    var it = list[i];
    bar.className = 'fading';
    setTimeout(function () {
      srcEl.innerHTML = escapeHtml(it.source);
      textEl.innerHTML = escapeHtml(it.title);
      bar.className = '';
    }, FADE_MS);
  }

  function next() {
    if (!list.length) return;
    pos = (pos + 1) % list.length;
    show(pos);
  }

  function start() {
    if (timer) clearInterval(timer);
    timer = null;
    if (!list.length) {
      bar.style.display = 'none';
      document.body.className = document.body.className.replace(/\s*has-news/g, '');
      return;
    }
    bar.style.display = 'block';
    if (!/has-news/.test(document.body.className)) document.body.className += ' has-news';
    pos = 0;
    show(0);
    if (list.length > 1) timer = setInterval(next, SHOW_MS);
  }

  function load() {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/news?_=' + new Date().getTime(), true);
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status !== 200) return; // mantém o que já está na tela
      var data;
      try { data = JSON.parse(xhr.responseText); } catch (e) { return; }
      var fresh = (data && data.items) || [];
      // Só reinicia a rotação se a lista mudou.
      if (fresh.length !== list.length || (fresh[0] && list[0] && fresh[0].title !== list[0].title) || !list.length) {
        list = fresh;
        start();
      }
    };
    xhr.send();
  }

  load();
  setInterval(load, RELOAD_MS);
})();
