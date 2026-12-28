/* Тема сайта и кабинета. Применяется до отрисовки, чтобы не было вспышки. По умолчанию — светлая.
   ui: 2 — новая версия оформления: сохранённая ранее тёмная тема один раз сбрасывается на светлую.
   Кнопка-переключатель добавляется в шапку сайта и чек-ина; в кабинете своя кнопка. Выбор общий. */
(function () {
  var KEY = 'asp_app_v1', root = document.documentElement, btn = null;
  var MOON = '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>';
  var SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
  function read() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
  function apply(t) {
    if (t === 'system') t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    var dark = t === 'dark', meta = document.querySelector('meta[name="theme-color"]');
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    if (meta) meta.setAttribute('content', dark ? '#0e0f12' : '#f4f3f1');
    if (!btn) return;
    btn.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему');
    btn.title = dark ? 'Светлая тема' : 'Тёмная тема';
    btn.innerHTML = '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (dark ? SUN : MOON) + '</svg>';
  }
  function saved() { var s = read(); return s.ui === 2 && s.theme ? s.theme : 'light'; }
  apply(saved());
  if (read().compact) root.setAttribute('data-density', 'compact');

  document.addEventListener('DOMContentLoaded', function () {
    var slot = document.querySelector('.header-actions, .ci-head');
    if (!slot) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn theme-toggle';
    btn.addEventListener('click', function () {
      var s = read();
      s.theme = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      s.ui = 2;
      try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* хранилище недоступно: тема до перезагрузки */ }
      apply(s.theme);
    });
    if (slot.classList.contains('ci-head')) slot.appendChild(btn); else slot.insertBefore(btn, slot.firstChild);
    apply(root.getAttribute('data-theme'));
    /* тему сменили в другой вкладке, или сюда вернулись кнопкой «назад» */
    window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === null) apply(saved()); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) apply(saved()); });
  });
})();
