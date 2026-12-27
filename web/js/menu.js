'use strict';
// Dropdown menu: <div class="menu" x-data="menu"> <button class="menu__button" ...> <div class="menu__items" x-show="open">.
// Escape, a click outside or choosing an item closes it and focuses the button.
document.addEventListener('alpine:init', function () {
  Alpine.data('menu', function () {
    return {
      open: false,
      button: function () { return this.$root.querySelector('.menu__button'); },
      toggle: function () { this.open = !this.open; },
      close: function (refocus) {
        this.open = false;
        if (refocus) {
          var b = this.button();
          if (b) b.focus();
        }
      },
      onEscape: function (evt) {
        if (!this.open) return;
        evt.preventDefault();
        this.close(true);
      },
      onItem: function () { this.close(true); },
    };
  });
});
