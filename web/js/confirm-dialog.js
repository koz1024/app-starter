'use strict';
// The app's own confirmation dialog, replacing the browser's for every hx-confirm. See components/popup.hbs.
(function (root) {
  if (root.confirmDialog) return; // htmx re-executes body scripts when it restores a history snapshot
  var resolver = null;

  function dialog() { return document.getElementById('confirm-dialog'); }
  function isOpen() { var d = dialog(); return !!d && d.open; }

  function settle(answer) {
    var d = dialog();
    var done = resolver;
    resolver = null;
    if (d && d.open) d.close();
    if (done) done(answer);
  }

  /** Resolves true on yes, false on Cancel or Escape. Focus starts on Cancel. */
  function ask(opts) {
    var d = dialog();
    if (!d) return Promise.resolve(false);
    if (resolver) settle(false);
    d.querySelector('#confirm-question').textContent = opts.question; // textContent: questions can echo user input
    var no = d.querySelector('[data-confirm="no"]');
    var yes = d.querySelector('[data-confirm="yes"]');
    no.textContent = opts.cancelLabel || 'Cancel';
    yes.textContent = opts.confirmLabel || 'OK';
    yes.classList.toggle('btn--danger', !!opts.danger);
    yes.classList.toggle('btn--primary', !opts.danger);
    return new Promise(function (resolve) {
      resolver = resolve;
      d.showModal();
      no.focus();
    });
  }

  function cancel() { if (resolver) settle(false); }

  document.addEventListener('click', function (evt) {
    var btn = evt.target instanceof Element ? evt.target.closest('#confirm-dialog [data-confirm]') : null;
    if (btn && resolver) settle(btn.getAttribute('data-confirm') === 'yes');
  });
  document.addEventListener('keydown', function (evt) {
    // An Escape already handled earlier in this event (the popup opening this very question) is not an answer.
    if (evt.key === 'Escape' && !evt.defaultPrevented && isOpen()) { evt.preventDefault(); settle(false); }
  });
  document.addEventListener('cancel', function (evt) {
    if (evt.target && evt.target.id === 'confirm-dialog') { evt.preventDefault(); settle(false); }
  }, true);
  window.addEventListener('popstate', cancel, true); // Back answers no first, then acts as usual

  document.addEventListener('htmx:confirm', function (evt) {
    var detail = evt.detail;
    if (!detail || !detail.question || evt.defaultPrevented) return;
    evt.preventDefault();
    var pressed = (detail.triggeringEvent && detail.triggeringEvent.submitter) || detail.elt;
    var label = pressed && pressed.tagName !== 'FORM'
      ? (pressed.getAttribute('data-confirm-label') || pressed.textContent || '').trim() : '';
    ask({
      question: detail.question,
      confirmLabel: label || 'OK',
      danger: !!(pressed && pressed.classList && (pressed.classList.contains('btn--danger') || pressed.classList.contains('icon-btn--danger')))
    }).then(function (yes) {
      if (!yes) {
        // A checkbox already flipped when it asked: declining puts it back.
        if (pressed && pressed.type === 'checkbox') pressed.checked = !pressed.checked;
        return;
      }
      if (pressed && pressed.focus) pressed.focus(); // htmx remembers the focused submit button
      detail.issueRequest(true);
    });
  });

  root.confirmDialog = { ask: ask, cancel: cancel, isOpen: isOpen };
})(window);
