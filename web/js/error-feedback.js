'use strict';
// Messages for failed HTMX requests. GENERIC_ERROR must match src/shared/ui/errors/messages.ts.
(function (root) {
  var GENERIC_ERROR = 'Something went wrong. Please try again.';
  var NETWORK_ERROR = "Can't reach the server. Check your connection and try again.";
  /** Text for a failed response, or null for status < 400, 401 and 0 (handled elsewhere). */
  function messageFor(status, responseText) {
    if (!(status >= 400) || status === 401) return null;
    if (status >= 500 && status !== 502) return GENERIC_ERROR;
    var payload;
    try { payload = JSON.parse(responseText || ''); } catch (e) { return GENERIC_ERROR; }
    var m = payload && payload.message;
    if (typeof m === 'string' && m.trim()) return m;
    if (Array.isArray(m) && typeof m[0] === 'string' && m[0].trim()) return m[0];
    return GENERIC_ERROR;
  }
  root.errorFeedback = { GENERIC_ERROR: GENERIC_ERROR, NETWORK_ERROR: NETWORK_ERROR, messageFor: messageFor };
})(window);
