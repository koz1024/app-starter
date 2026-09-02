<div class="page-header">
  <h1>New __Title__</h1>
</div>

<form class="form" hx-post="/__routePrefix__" hx-swap="none">
  <p class="form-error" data-error-for="form"></p>

  <div class="form-group">
    <label for="name">Name</label>
    <input id="name" type="text" name="name" required maxlength="255" />
    <p class="form-error" data-error-for="name"></p>
  </div>

  <div class="form-actions">
    <button type="submit" class="btn btn--primary">Create __model__</button>
    <!-- The enclosing form sets hx-swap="none" so its own submit doesn't
         touch the DOM; hx-swap is inherited by descendants, so this link
         must override it back to a real swap or the navigation silently
         no-ops (URL pushes, but #main never updates). -->
    <a class="btn btn--ghost" href="/__routePrefix__" hx-get="/__routePrefix__" hx-target="#main" hx-swap="innerHTML" hx-push-url="true">Cancel</a>
  </div>
</form>
