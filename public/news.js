/*
 * Faixa do rodapé: notícias e charadas. ES5 puro (Safari do iOS 9).
 * Uma coisa por vez, troca com esmaecimento: nada rolando, para não competir
 * com os alertas da casa e não pesar no iPad mini.
 * Charadas: primeiro a pergunta, a resposta aparece alguns segundos depois.
 * Só aparece se o servidor tiver notícias ou piadas configuradas.
 */
(function () {
  'use strict';

  var NEWS_MS = 12000;            // tempo de cada manchete
  var QUESTION_MS = 7000;         // tempo para pensar na charada
  var ANSWER_MS = 7000;           // tempo da resposta na tela
  var FADE_MS = 600;              // igual à transição do CSS
  var RELOAD_MS = 10 * 60 * 1000; // busca a lista de novo no servidor

  var bar = document.getElementById('news');
  if (!bar) return;
  var spans = bar.getElementsByTagName('span');
  var srcEl = spans[0];
  var textEl = spans[1];
  var list = [];
  var pos = 0;
  var timer = null;

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Esmaece, troca o texto e volta a mostrar.
  function swap(source, text, isAnswer) {
    bar.className = 'fading';
    setTimeout(function () {
      srcEl.innerHTML = escapeHtml(source);
      textEl.innerHTML = escapeHtml(text);
      bar.className = isAnswer ? 'answer' : '';
    }, FADE_MS);
  }

  function later(fn, ms) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(fn, ms);
  }

  function showCurrent() {
    var it = list[pos];
    swap(it.source, it.title, false);
    if (it.answer) {
      later(function () {
        swap('Resposta', it.answer, true);
        later(advance, ANSWER_MS + FADE_MS);
      }, QUESTION_MS + FADE_MS);
    } else if (list.length > 1) {
      later(advance, NEWS_MS + FADE_MS);
    }
  }

  function advance() {
    if (!list.length) return;
    pos = (pos + 1) % list.length;
    showCurrent();
  }

  function start() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!list.length) {
      bar.style.display = 'none';
      document.body.className = document.body.className.replace(/\s*has-news/g, '');
      return;
    }
    bar.style.display = 'block';
    if (!/has-news/.test(document.body.className)) document.body.className += ' has-news';
    pos = 0;
    showCurrent();
  }

  function sameList(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i].title !== b[i].title) return false;
    return true;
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
      if (!sameList(fresh, list)) {
        list = fresh;
        start();
      }
    };
    xhr.send();
  }

  load();
  setInterval(load, RELOAD_MS);
})();
