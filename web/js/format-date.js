'use strict';
// Keep in sync with src/shared/ui/formatDate.ts.
(function (root) {
  function usableZone(timezone) {
    // Must start with a letter: Node also accepts '+05:30', which is not IANA.
    if (typeof timezone !== 'string' || !/^[A-Za-z]/.test(timezone)) return 'UTC';
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone });
      return timezone;
    } catch (e) {
      return 'UTC';
    }
  }
  /** A date and time in the given IANA zone; a missing or unsupported zone means UTC. */
  function formatDate(value, timezone) {
    if (value == null || value === '') return '';
    var date = new Date(value);
    if (isNaN(date.getTime())) return String(value);
    return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: usableZone(timezone) });
  }
  /** The Handlebars `date` helper: the zone comes from the root view data's user. */
  function dateHelper(value, options) {
    var user = options && options.data && options.data.root && options.data.root.user;
    return formatDate(value, user ? user.timezone : null);
  }
  root.formatDate = formatDate;
  root.dateHelper = dateHelper;
})(window);
