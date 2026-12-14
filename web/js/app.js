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
   * Generic AJAX-form error painter.
   *
   * Any <form> that submits via hx-post/hx-put/hx-delete and marks its error
   * slots with `data-error-for="<fieldName>"` (plus an optional
   * `data-error-for="form"` slot for non-field errors) gets its errors
   * painted automatically. The server just needs to answer like `delete`
   * does: 2xx + empty/ignored body on success, or a JSON body on failure
   * shaped either as `{ errors: { field: string[] } }` (validation) or
   * `{ message: string }` (a thrown exception, handled by Nest's default
   * filter). Forms without any `data-error-for` slot are left untouched.
   */
  document.body.addEventListener('htmx:afterRequest', (evt) => {
    const form = evt.detail.elt;
    if (!(form instanceof HTMLFormElement)) return;

    const slots = form.querySelectorAll('[data-error-for]');
    if (!slots.length) return;

    slots.forEach((el) => { el.textContent = ''; });
    if (evt.detail.successful) return;

    let payload = {};
    try {
      payload = JSON.parse(evt.detail.xhr.responseText || '{}');
    } catch {
      // Non-JSON error body (e.g. an HTML error page) - nothing to paint.
    }

    const errors = payload.errors ?? { form: [payload.message ?? 'Something went wrong.'] };
    for (const [field, messages] of Object.entries(errors)) {
      const target = form.querySelector(`[data-error-for="${field}"]`) ?? form.querySelector('[data-error-for="form"]');
      if (target) target.textContent = Array.isArray(messages) ? messages[0] : String(messages);
    }
  });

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
