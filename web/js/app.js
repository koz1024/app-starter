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
  // htmx re-executes body scripts when it restores a history snapshot (Back/Forward). A second copy would
  // never see the partials as ready and would cancel every swap, so only the first copy initialises.
  if (window.hybridRender) return;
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

  window.hybridRender = { whenReady: waitForPartials };

  htmx.defineExtension('hybrid-render', {
    transformResponse: function (text, _xhr, elt) {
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
        // A page shown in the popup titles the popup; the tab keeps the title of the page behind.
        if (window.popup && window.popup.contains(elt)) window.popup.setTitle(payload.data.pageTitle);
        else document.title = payload.data.pageTitle;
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
    Handlebars.registerHelper('date', window.dateHelper);
    // Login and register forms send the browser's zone, so the account has one.
    document.querySelectorAll('input[data-browser-timezone]').forEach((input) => {
      try {
        input.value = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      } catch {
        input.value = '';
      }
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
  /** A modal dialog covers the page and makes it inert, so the region lives in the topmost open one. */
  function toastHost() {
    const confirmDlg = document.getElementById('confirm-dialog');
    if (confirmDlg && confirmDlg.open) return confirmDlg;
    const popupDlg = document.getElementById('popup');
    if (popupDlg && popupDlg.open) return popupDlg;
    return document.body;
  }
  function showToast(message, kind) {
    let region = document.querySelector('.toast-region');
    if (!region) {
      region = document.createElement('div');
      region.className = 'toast-region';
      region.innerHTML = '<div class="toast" hidden><span class="toast__text"></span>'
        + '<button type="button" class="toast__close" aria-label="Dismiss">&times;</button></div>';
      region.querySelector('.toast__close').addEventListener('click', hideToast);
    }
    const host = toastHost();
    if (region.parentElement !== host) host.append(region);
    const toast = region.querySelector('.toast');
    const success = kind === 'success';
    region.setAttribute('aria-live', success ? 'polite' : 'assertive');
    toast.setAttribute('role', success ? 'status' : 'alert');
    toast.classList.toggle('toast--success', success);
    toast.querySelector('.toast__text').textContent = message; // never innerHTML: messages can echo user input
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 6000);
  }
  window.toast = {
    success: (message) => showToast(message, 'success'),
    error: (message) => showToast(message, 'error'),
  };
  // `close` doesn't bubble: capture it to bring the region back to <body> when its dialog closes
  document.addEventListener('close', (evt) => {
    const region = document.querySelector('.toast-region');
    if (!region || !(evt.target instanceof HTMLDialogElement) || !evt.target.contains(region)) return;
    const host = toastHost();
    if (region.parentElement !== host) host.append(region);
  }, true);

  document.body.addEventListener('htmx:responseError', (evt) => {
    const xhr = evt.detail.xhr;
    if (xhr.status === 401) { // htmx normally follows HX-Redirect before this event; belt and braces
      const to = xhr.getResponseHeader('HX-Redirect');
      if (to) window.location.href = to;
      return;
    }
    if (paintsInline(evt.detail.elt) || (window.popup && window.popup.isLoad(evt.detail.elt))) return;
    const message = window.errorFeedback.messageFor(xhr.status, xhr.responseText);
    if (message) showToast(message);
  });
  ['htmx:sendError', 'htmx:timeout'].forEach((name) =>
    document.body.addEventListener(name, (evt) => {
      if (window.popup && window.popup.isLoad(evt.detail && evt.detail.elt)) return; // the popup shows its own error
      showToast(window.errorFeedback.NETWORK_ERROR);
    }));

  /** For `hx-on::after-request` on delete buttons: leave the page only when the request succeeded. */
  window.navigateOnSuccess = function (event, path) {
    const status = event.detail && event.detail.xhr ? event.detail.xhr.status : 0;
    if (status < 200 || status >= 300) return;
    if (window.popup && window.popup.contains(event.detail.elt)) {
      // inside the popup "finished" means close or go back; an HX-Location answer was already finished by popup.js
      if (!event.detail.xhr.getResponseHeader('HX-Location')) window.popup.done(event.detail);
      return;
    }
    window.location = path;
  };

  /**
   * Sidebar highlighting + breadcrumbs.
   *
   * The sidebar (components/nav.hbs) is the single source of truth: the
   * current path is matched against its links (longest href prefix wins,
   * deeper items win ties, so a parent link and its "All …" child
   * with the same href resolve to the child), and the
   * trail is built from the enclosing section and parent item. When the path
   * goes deeper than the matched link (a detail/new/edit page), the page's
   * <h1> becomes the last crumb. The layout isn't re-rendered on HTMX swaps,
   * so this re-runs after every swap and on history navigation.
   */
  const SECTIONS_KEY = 'sidebar:open-sections';

  function readOpenSections() {
    try {
      return JSON.parse(localStorage.getItem(SECTIONS_KEY) || '[]');
    } catch {
      return [];
    }
  }

  function saveOpenSections() {
    const open = [...document.querySelectorAll('.nav-section[open]')].map((d) => d.dataset.section);
    try {
      localStorage.setItem(SECTIONS_KEY, JSON.stringify(open));
    } catch {
      // Storage unavailable (private mode etc.) - sections just won't persist.
    }
  }

  function linkHref(link) {
    const href = link?.getAttribute('href');
    return href && href !== '#' ? href : null;
  }

  function findActiveLink(path) {
    let best = null;
    let bestLen = -1;
    let bestDepth = -1;
    document.querySelectorAll('#sidebar .nav-link').forEach((link) => {
      const href = linkHref(link);
      if (!href || (path !== href && !path.startsWith(href + '/'))) return;
      const depth = link.closest('.nav-children') ? 1 : 0;
      if (href.length > bestLen || (href.length === bestLen && depth > bestDepth)) {
        best = link;
        bestLen = href.length;
        bestDepth = depth;
      }
    });
    return best;
  }

  function buildTrail(path) {
    const heading = document.querySelector('#main h1')?.textContent.trim();
    const link = findActiveLink(path);
    if (!link) return heading ? [{ label: heading }] : [];

    const trail = [{ label: link.textContent.trim(), href: linkHref(link) }];
    const children = link.closest('.nav-children');
    if (children) {
      const parent = children.parentElement.querySelector(':scope > .nav-link');
      trail.unshift({ label: parent.textContent.trim(), href: linkHref(parent) });
    }
    const section = link.closest('.nav-section');
    if (section) trail.unshift({ label: section.querySelector('summary').textContent.trim() });
    if (path !== linkHref(link) && heading) trail.push({ label: heading });
    return trail;
  }

  function renderBreadcrumbs(trail) {
    const nav = document.getElementById('breadcrumbs');
    if (!nav) return;
    nav.replaceChildren();
    trail.forEach((crumb, i) => {
      if (i > 0) {
        const sep = document.createElement('span');
        sep.className = 'breadcrumbs__sep';
        sep.textContent = '/';
        nav.append(sep);
      }
      const isLast = i === trail.length - 1;
      const el = document.createElement(crumb.href && !isLast ? 'a' : 'span');
      if (crumb.href && !isLast) el.href = crumb.href;
      if (isLast) el.className = 'breadcrumbs__current';
      el.textContent = crumb.label;
      nav.append(el);
    });
  }

  function syncNavigation() {
    const path = window.location.pathname;
    document.querySelectorAll('#sidebar .nav-link.is-active').forEach((l) => l.classList.remove('is-active'));
    const active = findActiveLink(path);
    if (active) {
      active.classList.add('is-active');
      const section = active.closest('.nav-section');
      if (section) section.open = true;
    }
    renderBreadcrumbs(buildTrail(path));
  }

  /** Turns new `<i data-lucide>` placeholders into icons. */
  function renderIcons() {
    if (typeof lucide === 'undefined') return;
    lucide.createIcons();
    // Lucide copies `data-lucide` onto the svg and would rebuild every icon on the next run.
    document.querySelectorAll('svg[data-lucide]').forEach((svg) => svg.removeAttribute('data-lucide'));
  }

  document.addEventListener('DOMContentLoaded', () => {
    const remembered = readOpenSections();
    document.querySelectorAll('.nav-section').forEach((section) => {
      if (remembered.includes(section.dataset.section)) section.open = true;
    });
    syncNavigation();
    renderIcons();
    // <details> "toggle" doesn't bubble, so listen in the capture phase.
    document.getElementById('sidebar')?.addEventListener('toggle', saveOpenSections, true);
  });
  document.body.addEventListener('htmx:afterSettle', () => {
    syncNavigation();
    renderIcons();
  });
  document.body.addEventListener('htmx:historyRestore', syncNavigation);
  // In-place actions answer with HX-Trigger "app:notice" (triggerEvents(res, events, notice)).
  document.body.addEventListener('app:notice', (evt) => {
    const message = evt.detail && evt.detail.message;
    if (message) window.toast.success(message);
  });
  window.addEventListener('popstate', () => setTimeout(syncNavigation));

  // Ensure partials are loaded before the extension compiles any response. A swap postponed here is not
  // resumed by htmx, so once the partials are ready the request is sent again (and now swaps normally).
  document.body.addEventListener('htmx:beforeSwap', (evt) => {
    if (partialsReady) return;
    const { target, requestConfig, xhr } = evt.detail;
    if (xhr && xhr.status >= 400) return; // error feedback needs no partials
    evt.detail.shouldSwap = false;
    // The event fires on the target; the element that sent the request holds hx-push-url, hx-swap and so on.
    const source = requestConfig && requestConfig.elt;
    // Only a GET is safe to send twice; any other request keeps its server effect and just isn't swapped.
    if (!source || !requestConfig.path || String(requestConfig.verb).toLowerCase() !== 'get') return;
    waitForPartials(() => {
      if (!document.body.contains(source)) return;
      htmx.ajax('get', requestConfig.path, { source, target });
    });
  });
})();
