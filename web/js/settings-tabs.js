'use strict';
// Settings tabs (auth/views/settings.hbs): every group is in the page and the address hash says which one shows.
// Switching replaces the address, so it sends no request and adds no step to Back.
// `settingsTabs.pick` has no DOM access so it can be unit tested.
(function (root) {
  /** The key to open: the one `hash` names when there is such a tab, else the first; null without tabs. */
  function pick(hash, keys) {
    var wanted = String(hash || '').replace(/^#/, '');
    if (keys.indexOf(wanted) >= 0) return wanted;
    return keys.length ? keys[0] : null;
  }

  root.settingsTabs = { pick: pick };

  var document = root.document;
  if (!document) return;

  function all(selector) {
    return Array.prototype.slice.call(document.querySelectorAll(selector));
  }

  /** Shows the panel of `key` and marks its entry. */
  function show(key) {
    all('.settings-panel').forEach(function (panel) { panel.classList.toggle('is-active', panel.id === key); });
    all('[data-settings-tab]').forEach(function (link) {
      var active = link.getAttribute('data-settings-tab') === key;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }

  function replaceAddress(key) {
    // htmx draws a page before or after it pushes the address: only write to the Settings address itself.
    if (root.location.pathname.replace(/\/+$/, '') !== '/settings') return;
    root.history.replaceState(root.history.state, '', root.location.pathname + root.location.search + '#' + key);
  }

  /** Opens the tab the address names; a hash that names none is replaced by the first tab's. */
  function apply() {
    var keys = all('.settings-panel').map(function (panel) { return panel.id; });
    var key = pick(root.location.hash, keys);
    if (key === null) return;
    show(key);
    if (root.location.hash && root.location.hash !== '#' + key) replaceAddress(key);
  }

  // After the current task, so an address htmx pushes along with the swap is already there.
  function later() { setTimeout(apply); }

  document.addEventListener('click', function (evt) {
    var link = evt.target.closest && evt.target.closest('[data-settings-tab]');
    if (!link || evt.button !== 0 || evt.metaKey || evt.ctrlKey || evt.shiftKey || evt.altKey) return;
    evt.preventDefault(); // following the link would add a history entry
    var key = link.getAttribute('data-settings-tab');
    show(key);
    replaceAddress(key);
  });
  document.addEventListener('DOMContentLoaded', apply);
  document.addEventListener('htmx:afterSettle', later);
  document.addEventListener('htmx:pushedIntoHistory', later);
  document.addEventListener('htmx:historyRestore', later);
  root.addEventListener('hashchange', apply);
})(window);
