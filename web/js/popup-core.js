'use strict';
// Pure helpers for the popup (no DOM access), so they can be unit tested. See popup.js.
(function (root) {
  /** A plain left click: no modifier key, not already handled. */
  function isPlainClick(evt) {
    return !!evt && evt.button === 0 && !evt.ctrlKey && !evt.metaKey && !evt.shiftKey && !evt.altKey && !evt.defaultPrevented;
  }

  /** Path + query + hash of an address on the same origin as `base`, else null. */
  function pathOf(href, base) {
    try {
      var b = new URL(base);
      var u = new URL(href, b);
      if (u.origin !== b.origin) return null;
      return u.pathname + u.search + u.hash;
    } catch (e) { return null; }
  }

  /** HX-Trigger header: JSON object ({ name: detail }) or a comma list of names. */
  function readTriggers(header) {
    if (header === null || header === undefined || String(header).trim() === '') return [];
    var text = String(header).trim();
    if (text.charAt(0) === '{') {
      try {
        var obj = JSON.parse(text);
        return Object.keys(obj).map(function (name) {
          var d = obj[name];
          return { name: name, detail: d !== null && typeof d === 'object' ? d : (d === undefined || d === null ? {} : { value: d }) };
        });
      } catch (e) { return []; }
    }
    return text.split(',').map(function (s) { return s.trim(); }).filter(Boolean).map(function (name) { return { name: name, detail: {} }; });
  }

  /** HX-Location header: a plain path or JSON { path }. */
  function readLocation(header) {
    if (header === null || header === undefined) return null;
    var text = String(header).trim();
    if (!text) return null;
    if (text.charAt(0) === '{') {
      try {
        var p = JSON.parse(text).path;
        return typeof p === 'string' && p ? p : null;
      } catch (e) { return null; }
    }
    return text;
  }

  function defaultMessage(verb) {
    return String(verb).toUpperCase() === 'DELETE' ? 'Deleted.' : 'Saved.';
  }

  /** Comparable string of form entries ([name, value] pairs); files by name and size. */
  function serialize(entries) {
    var out = [];
    for (var i = 0; i < entries.length; i++) {
      var name = entries[i][0];
      var v = entries[i][1];
      if (v !== null && typeof v === 'object') out.push([name, 'file', v.name, v.size]);
      else out.push([name, String(v)]);
    }
    return JSON.stringify(out);
  }

  /** The levels of content in the popup. Opening the current path again adds nothing. */
  function createStack() {
    var items = [];
    return {
      open: function (path) { if (items[items.length - 1] !== path) items.push(path); },
      replace: function (path) { if (items.length) items[items.length - 1] = path; else items.push(path); },
      back: function () {
        if (items.length < 2) return null;
        items.pop();
        return items[items.length - 1];
      },
      current: function () { return items.length ? items[items.length - 1] : null; },
      depth: function () { return items.length; },
      clear: function () { items = []; }
    };
  }

  root.popupCore = {
    isPlainClick: isPlainClick, pathOf: pathOf, readTriggers: readTriggers, readLocation: readLocation,
    defaultMessage: defaultMessage, serialize: serialize, createStack: createStack
  };
})(window);
