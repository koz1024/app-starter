'use strict';
// The shared popup window (<dialog id="popup">, see components/popup.hbs). Pure helpers: popup-core.js.
(function (root) {
  // htmx re-executes body scripts when it restores a history snapshot: only the first copy initialises.
  // Until then `window.popup` is the <dialog id="popup"> element itself, so look for the function.
  if (root.popup && typeof root.popup.open === 'function') return;
  var core = root.popupCore;
  var stack = core.createStack();
  var recorded = new WeakMap();   // form -> serialized values after load / after its own save
  var reqLevel = new WeakMap();   // xhr -> stack depth when the request was made
  var saving = 0;                 // saves from the popup in flight
  var idleWaiters = [];
  var loading = false;
  var titled = false;
  var opener = null;
  var openedUrl = '';
  var ignorePop = 0;
  var escapeSeen = false;

  function el(id) { return document.getElementById(id); }
  function dialog() { return el('popup'); }
  function body() { return el('popup-body'); }
  function isOpen() { var d = dialog(); return !!d && d.open; }
  function contains(element) { var b = body(); return !!b && !!element && b.contains(element); }
  function isLoad(element) { return !!element && element === body(); }
  function setTitle(text) {
    var t = el('popup-title');
    if (t) t.textContent = text || '';
    titled = true;
  }

  function whenIdle() {
    if (saving === 0) return Promise.resolve();
    return new Promise(function (resolve) { idleWaiters.push(resolve); });
  }
  function ready() {
    return new Promise(function (resolve) {
      if (root.hybridRender && root.hybridRender.whenReady) root.hybridRender.whenReady(resolve);
      else resolve();
    });
  }

  // ---- unsaved input ----
  function checkedForms() {
    var b = body();
    if (!b) return [];
    return Array.prototype.filter.call(b.querySelectorAll('form'), function (f) {
      var hasWrite = f.hasAttribute('hx-post') || f.hasAttribute('hx-put') || f.hasAttribute('hx-patch') || f.hasAttribute('hx-delete');
      return hasWrite && !f.closest('[data-autosave]');
    });
  }
  function snapshot(form) { return core.serialize(Array.from(new FormData(form).entries())); }
  function record() { checkedForms().forEach(function (f) { recorded.set(f, snapshot(f)); }); }
  function changed() {
    if (document.activeElement && document.activeElement !== document.body && contains(document.activeElement)) {
      document.activeElement.blur(); // a field that saves on change sends its save now
    }
    return checkedForms().some(function (f) { return recorded.has(f) && recorded.get(f) !== snapshot(f); });
  }
  /** Runs fn now, or after "Discard changes?" is answered yes. Resolves true when fn ran. */
  function guard(fn) {
    var before = document.activeElement; // changed() blurs it; "Keep editing" puts focus back there
    if (!changed()) { fn(); return Promise.resolve(true); }
    return root.confirmDialog.ask({ question: 'Discard changes?', confirmLabel: 'Discard', cancelLabel: 'Keep editing', danger: true })
      .then(function (yes) {
        if (yes) fn(); else refocus(before);
        return yes;
      });
  }
  /** Back into the popup after the question closed: the element focused before it, else the title. */
  function refocus(prev) {
    var d = dialog();
    if (!d || !d.open) return;
    var t = prev && prev.isConnected && d.contains(prev) && prev.focus ? prev : null;
    if (!t) { var a = document.activeElement; t = a && a !== document.body && d.contains(a) ? a : el('popup-title'); }
    if (t && t.focus) t.focus();
  }

  // ---- loading ----
  function showBusy(on) {
    var d = dialog();
    var b = body();
    if (d) d.classList.toggle('popup--loading', on);
    if (b) { if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); }
  }
  function clearBody() {
    if (body()) root.htmx.swap('#popup-body', '', { swapStyle: 'innerHTML' }); // never innerHTML = '': htmx and Alpine must clean up
  }
  function load(path) {
    return whenIdle().then(function () {
      root.htmx.trigger('#popup-body', 'htmx:abort');
      loading = true;
      titled = false;
      var t = el('popup-title');
      if (t) t.textContent = 'Loading…';
      showBusy(true);
      var page = el('popup-page');
      if (page) page.setAttribute('href', path);
      return root.htmx.ajax('GET', path, { source: '#popup-body', target: '#popup-body', swap: 'innerHTML' })
        .catch(function () { /* shown by the error handlers */ });
    });
  }
  function syncBack() { var b = el('popup-back'); if (b) b.hidden = stack.depth() <= 1; }

  function loaded() {
    loading = false;
    showBusy(false);
    var b = body();
    var page = el('popup-page');
    if (page && stack.current()) page.setAttribute('href', stack.current());
    if (!titled) {
      var h1 = b.querySelector('h1');
      el('popup-title').textContent = h1 ? h1.textContent.trim() : '';
    }
    syncBack();
    record();
    var target = b.querySelector('[autofocus]') || el('popup-title');
    if (target) target.focus();
  }

  function failed(message) {
    loading = false;
    showBusy(false);
    clearBody();
    var b = body();
    var p = document.createElement('p');
    p.className = 'popup__error';
    p.setAttribute('role', 'alert');
    p.textContent = message;
    var retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn--primary';
    retry.setAttribute('data-popup-retry', '');
    retry.textContent = 'Try again';
    b.append(p, retry);
    el('popup-title').textContent = 'Error';
    titled = true;
    syncBack();
    retry.focus();
  }

  // ---- opening and closing ----
  function open(path, from, replace) {
    return ready().then(function () {
      if (!isOpen()) {
        stack.clear();
        stack.open(path);
        opener = from || document.activeElement;
        openedUrl = location.pathname + location.search;
        dialog().showModal();
        history.pushState({ popup: true }, '');
        syncBack();
        return load(path);
      }
      return guard(function () {
        if (replace) stack.replace(path); else stack.open(path);
        syncBack();
        load(path);
      });
    });
  }

  var endRestore = null; // one focus-restore session at a time
  function restoreFocus(path) {
    if (endRestore) endRestore();
    function target() {
      if (opener && opener.isConnected) {
        if (opener.getClientRects().length > 0) return opener;
        // Inside a closed dropdown menu: the menu's button gets the focus.
        var menuButton = opener.closest('.menu') && opener.closest('.menu').querySelector('.menu__button');
        if (menuButton) return menuButton;
        return opener;
      }
      var same = Array.prototype.find.call(document.querySelectorAll('[data-popup]'), function (n) {
        return (n.getAttribute('data-popup') || n.getAttribute('href')) === path;
      });
      if (same) return same;
      var main = el('main');
      if (main && !main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
      return main;
    }
    function apply() { var t = target(); if (t && t.focus) t.focus(); }
    apply();
    function stop() {
      if (endRestore) endRestore = null;
      document.removeEventListener('htmx:afterSettle', again);
      document.removeEventListener('pointerdown', stop, true);
      document.removeEventListener('keydown', stop, true);
    }
    function again() { if (document.activeElement === document.body || !document.activeElement) apply(); }
    endRestore = function () { stop(); endRestore = null; };
    document.addEventListener('htmx:afterSettle', again);
    document.addEventListener('pointerdown', stop, true);
    document.addEventListener('keydown', stop, true);
  }

  /** Closes without asking. `viaHistory`: also step the history entry back (swallowing that popstate). */
  function finishClose(viaHistory) {
    var path = stack.current();
    var from = opener;
    return whenIdle().then(function () {
      loading = false;
      root.htmx.trigger('#popup-body', 'htmx:abort');
      clearBody();
      showBusy(false);
      stack.clear();
      if (isOpen()) dialog().close();
      el('popup-title').textContent = '';
      opener = from;
      if (viaHistory && history.state && history.state.popup) { ignorePop++; history.back(); }
      restoreFocus(path);
    });
  }
  function close() { return guard(function () { finishClose(true); }); }
  function back() {
    return guard(function () {
      var path = stack.back();
      if (path) { syncBack(); load(path); }
    });
  }
  function leave(path) {
    return guard(function () { location.replace(path); });
  }

  /** A successful non-GET from the popup that answered HX-Location: finished. */
  function done(detail) {
    var xhr = detail.xhr;
    var verb = (detail.requestConfig && detail.requestConfig.verb) || 'post';
    var level = reqLevel.get(xhr);
    var message = null;
    core.readTriggers(xhr.getResponseHeader('HX-Trigger')).forEach(function (t) {
      if (t.name === 'app:saved') message = t.detail && t.detail.message;
      root.htmx.trigger(document.body, t.name, t.detail);
    });
    function toast() { if (root.toast) root.toast.success(message || core.defaultMessage(verb)); }
    setTimeout(function () {
      var finish = detail.elt && detail.elt.hasAttribute && detail.elt.hasAttribute('data-popup-finish');
      if (level === stack.depth() && (stack.depth() <= 1 || finish)) {
        finishClose(true).then(toast); // the toast goes up once the dialog is gone: it then lives on <body>
        return;
      }
      if (level === stack.depth()) {
        var prev = stack.back();
        syncBack();
        load(prev);
      }
      toast();
    }, 0);
  }

  // ---- events ----
  document.addEventListener('click', function (evt) {
    var t = evt.target instanceof Element ? evt.target : null;
    if (!t) return;
    if (t.closest('#popup-close')) { close(); return; }
    if (t.closest('#popup-back')) { back(); return; }
    var retry = t.closest('[data-popup-retry]');
    if (retry && contains(retry)) { var cur = stack.current(); if (cur) load(cur); return; }
    var page = t.closest('#popup-page');
    if (page) { if (core.isPlainClick(evt)) { evt.preventDefault(); leave(stack.current() || page.getAttribute('href')); } return; }
    var closer = t.closest('[data-popup-close]');
    if (closer && contains(closer)) {
      if (!core.isPlainClick(evt)) return;
      evt.preventDefault();
      if (stack.depth() > 1) back(); else close();
      return;
    }
    var opener_ = t.closest('[data-popup]');
    if (opener_) {
      if (!core.isPlainClick(evt)) return;
      var raw = opener_.getAttribute('data-popup') || opener_.getAttribute('href');
      var path = raw && core.pathOf(raw, location.href);
      if (!path) return;
      evt.preventDefault();
      open(path, opener_, opener_.hasAttribute('data-popup-replace'));
      return;
    }
    var link = t.closest('a[href]');
    if (link && contains(link) && core.isPlainClick(evt) && !link.hasAttribute('target')
      && !link.getAttributeNames().some(function (n) { return n.indexOf('hx-') === 0; })) {
      var to = core.pathOf(link.getAttribute('href'), location.href);
      if (to && link.getAttribute('href').charAt(0) !== '#') { evt.preventDefault(); leave(to); }
    }
  });

  // backdrop: pointerdown and click must both hit the dialog element
  var downOnBackdrop = false;
  document.addEventListener('pointerdown', function (evt) { downOnBackdrop = evt.target === dialog(); }, true);
  document.addEventListener('click', function (evt) {
    if (evt.target === dialog() && downOnBackdrop) close();
    downOnBackdrop = false;
  });

  document.addEventListener('keydown', function (evt) {
    if (evt.key !== 'Escape' || evt.defaultPrevented || evt.isComposing || !isOpen()) return;
    if (root.confirmDialog && root.confirmDialog.isOpen()) return;
    evt.preventDefault();
    escapeSeen = true;
    setTimeout(function () { escapeSeen = false; }, 0);
    close();
  });
  document.addEventListener('cancel', function (evt) {
    if (evt.target !== dialog()) return;
    evt.preventDefault();
    if (!escapeSeen && !(root.confirmDialog && root.confirmDialog.isOpen())) close();
  }, true);

  root.addEventListener('popstate', function (evt) {
    if (ignorePop > 0) { ignorePop--; evt.stopImmediatePropagation(); return; }
    if (root.confirmDialog) root.confirmDialog.cancel();
    if (isOpen()) {
      if (location.pathname + location.search !== openedUrl) { finishClose(false); return; } // a jump: let htmx handle it
      evt.stopImmediatePropagation();
      if (changed()) {
        history.pushState({ popup: true }, '');
        guard(function () { finishClose(true); });
      } else {
        finishClose(false);
      }
      return;
    }
    if (evt.state && evt.state.popup) { // Forward onto a popup entry
      evt.stopImmediatePropagation();
      ignorePop++;
      history.back();
    }
  }, true);
  if (history.state && history.state.popup) { ignorePop++; history.back(); } // reload with a popup entry

  document.addEventListener('htmx:beforeRequest', function (evt) {
    var d = evt.detail;
    if (!contains(d.elt)) return;
    var verb = String((d.requestConfig && d.requestConfig.verb) || 'get').toLowerCase();
    reqLevel.set(d.xhr, stack.depth());
    if (verb === 'get') return;
    saving++;
    d.xhr.addEventListener('loadend', function () {
      saving--;
      if (saving === 0) idleWaiters.splice(0).forEach(function (fn) { fn(); });
    });
  });

  document.addEventListener('htmx:beforeOnLoad', function (evt) {
    var d = evt.detail;
    if (!contains(d.elt) || !d.xhr) return;
    var loc = core.readLocation(d.xhr.getResponseHeader('HX-Location'));
    if (!loc) return;
    var verb = String((d.requestConfig && d.requestConfig.verb) || 'get').toLowerCase();
    if (verb === 'get') {
      if (!isLoad(d.elt) && d.requestConfig && d.requestConfig.target && d.requestConfig.target.id !== 'popup-body') return;
      evt.preventDefault();
      stack.replace(loc);
      load(loc);
      return;
    }
    if (d.xhr.status < 200 || d.xhr.status >= 300) return;
    evt.preventDefault();
    done(d);
  });

  // GETs aimed at the page behind leave the popup for that page
  document.addEventListener('htmx:confirm', function (evt) {
    var d = evt.detail;
    if (!d || !contains(d.elt) || isLoad(d.elt)) return;
    if (String(d.verb).toLowerCase() !== 'get' || !d.target || d.target.id !== 'main') return;
    evt.preventDefault();
    var path = d.path;
    if (d.elt instanceof HTMLFormElement) {
      var qs = new URLSearchParams(Array.from(new FormData(d.elt).entries()).filter(function (e) { return typeof e[1] === 'string'; })).toString();
      if (qs) path += (path.indexOf('?') < 0 ? '?' : '&') + qs;
    }
    leave(path);
  });

  document.addEventListener('htmx:afterSettle', function (evt) {
    if (evt.target === body() && loading) loaded();
  });
  document.addEventListener('htmx:afterRequest', function (evt) {
    var d = evt.detail;
    if (!d.successful || !(d.elt instanceof HTMLFormElement) || !contains(d.elt) || isLoad(d.elt)) return;
    if (checkedForms().indexOf(d.elt) >= 0) recorded.set(d.elt, snapshot(d.elt));
  });

  function failure(evt, message) {
    if (!isLoad(evt.detail.elt) || !loading) return;
    failed(message);
  }
  document.addEventListener('htmx:responseError', function (evt) {
    var xhr = evt.detail.xhr;
    if (xhr.status === 401) return;
    failure(evt, root.errorFeedback.messageFor(xhr.status, xhr.responseText) || root.errorFeedback.GENERIC_ERROR);
  });
  ['htmx:sendError', 'htmx:timeout'].forEach(function (name) {
    document.addEventListener(name, function (evt) { failure(evt, root.errorFeedback.NETWORK_ERROR); });
  });

  root.popup = { open: open, close: close, back: back, leave: leave, done: done, contains: contains, isLoad: isLoad, setTitle: setTitle };
})(window);
