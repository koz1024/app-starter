'use strict';

/**
 * HTMX hybrid-render extension.
 *
 * When the server responds with JSON matching { template: string, data: object }
 * the extension compiles the HBS template with Handlebars and returns the HTML.
 * Otherwise it passes the raw text through unchanged, so standard HTMX swaps
 * (plain HTML responses) still work normally.
 *
 * On page load the extension fetches /_partials so all shared HBS components are
 * available to Handlebars before the first HTMX request fires.
 */

(function () {
  let partialsReady = false;
  const partialsQueue = [];

  async function loadPartials() {
    try {
      const res = await fetch('/_partials');
      if (!res.ok) return;
      const partials = await res.json();
      for (const [name, source] of Object.entries(partials)) {
        Handlebars.registerPartial(name, source);
      }
    } catch (e) {
      console.warn('[hybrid-render] Failed to load partials:', e);
    } finally {
      partialsReady = true;
      partialsQueue.forEach((fn) => fn());
      partialsQueue.length = 0;
    }
  }

  function waitForPartials(fn) {
    if (partialsReady) {
      fn();
    } else {
      partialsQueue.push(fn);
    }
  }

  htmx.defineExtension('hybrid-render', {
    transformResponse: function (text, _xhr, _elt) {
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        return text;
      }

      if (!payload || typeof payload.template !== 'string' || !payload.data) {
        return text;
      }
      if (payload && payload?.data?.pageTitle) {
        document.title = payload.data.pageTitle;
      }

      // Compile synchronously; partials will be ready since we awaited loadPartials.
      try {
        const compiled = Handlebars.compile(payload.template);
        return compiled(payload.data);
      } catch (e) {
        console.error('[hybrid-render] Handlebars compile error:', e);
        return text;
      }
    },
  });

  // Kick off partial loading before HTMX processes any response.
  document.addEventListener('DOMContentLoaded', () => {
    if (typeof Handlebars === 'undefined') {
      console.error('[hybrid-render] Handlebars is not loaded.');
      return;
    }
    // Keep in sync with the helpers registered server-side in src/main.ts,
    // so templates compiled client-side (hx-request path) behave identically
    // to server-rendered ones (direct navigation).
    Handlebars.registerHelper('eq', (a, b) => a === b);
    Handlebars.registerHelper('json', (value) => JSON.stringify(value, null, 2));
    Handlebars.registerHelper('date', (value) => {
      if (value == null || value === '') return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
    });
    loadPartials();
  });

  /**
   * Error feedback for failed HTMX requests.
   *
   * A <form> with `data-error-for="<fieldName>"` slots (plus an optional
   * `data-error-for="form"` slot) paints its errors inline: 422
   * `{ errors: { field: string[] } }` per field, any other 4xx `{ message }`
   * in the `form` slot, a 5xx as the generic text. Any other element shows a
   * toast instead. A 401 is never painted or toasted (HX-Redirect handles it).
   * Network failures and timeouts always toast. Message rules live in
   * error-feedback.js.
   */
  function paintsInline(elt) {
    return elt instanceof HTMLFormElement && !!elt.querySelector('[data-error-for]');
  }

  document.body.addEventListener('htmx:afterRequest', (evt) => {
    const form = evt.detail.elt;
    if (!paintsInline(form)) return;
    form.querySelectorAll('[data-error-for]').forEach((el) => { el.textContent = ''; });
    const xhr = evt.detail.xhr;
    const status = xhr ? xhr.status : 0;
    if (status < 400 || status === 401) return; // success; aborted/network (toast); 401 (HX-Redirect)
    let payload = {};
    try { payload = JSON.parse(xhr.responseText || '{}'); } catch { /* non-JSON body */ }
    const errors = status < 500 && payload.errors
      ? payload.errors
      : { form: [window.errorFeedback.messageFor(status, xhr.responseText)] };
    for (const [field, messages] of Object.entries(errors)) {
      const target = form.querySelector(`[data-error-for="${field}"]`) ?? form.querySelector('[data-error-for="form"]');
      if (target) target.textContent = Array.isArray(messages) ? messages[0] : String(messages);
    }
  });

  let toastTimer = null;
  function hideToast() {
    clearTimeout(toastTimer);
    const toast = document.querySelector('.toast-region .toast');
    if (toast) toast.hidden = true;
  }
  function showToast(message) {
    let region = document.querySelector('.toast-region');
    if (!region) {
      region = document.createElement('div');
      region.className = 'toast-region';
      region.setAttribute('aria-live', 'assertive');
      region.innerHTML = '<div class="toast" role="alert" hidden><span class="toast__text"></span>'
        + '<button type="button" class="toast__close" aria-label="Dismiss">&times;</button></div>';
      region.querySelector('.toast__close').addEventListener('click', hideToast);
      document.body.append(region);
    }
    const toast = region.querySelector('.toast');
    toast.querySelector('.toast__text').textContent = message; // never innerHTML: messages can echo user input
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 6000);
  }

  document.body.addEventListener('htmx:responseError', (evt) => {
    const xhr = evt.detail.xhr;
    if (xhr.status === 401) { // htmx normally follows HX-Redirect before this event; belt and braces
      const to = xhr.getResponseHeader('HX-Redirect');
      if (to) window.location.href = to;
      return;
    }
    if (paintsInline(evt.detail.elt)) return;
    const message = window.errorFeedback.messageFor(xhr.status, xhr.responseText);
    if (message) showToast(message);
  });
  ['htmx:sendError', 'htmx:timeout'].forEach((name) =>
    document.body.addEventListener(name, () => showToast(window.errorFeedback.NETWORK_ERROR)));

  /** For `hx-on::after-request` on delete buttons: leave the page only when the request succeeded. */
  window.navigateOnSuccess = function (event, path) {
    const status = event.detail && event.detail.xhr ? event.detail.xhr.status : 0;
    if (status >= 200 && status < 300) window.location = path;
  };

  // Ensure partials are loaded before the extension compiles any response.
  document.body.addEventListener('htmx:beforeSwap', (evt) => {
    if (!partialsReady) {
      evt.detail.shouldSwap = false;
      waitForPartials(() => {
        // Re-trigger the swap once partials are available.
        const el = evt.detail.elt;
        if (el) htmx.trigger(el, 'htmx:afterRequest');
      });
    }
  });
})();
