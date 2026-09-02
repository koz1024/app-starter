<div class="page-header">
  <h1>Edit __Title__</h1>
</div>

<form class="form" hx-put="/__routePrefix__/{{__model__.id}}" hx-swap="none">
  <p class="form-error" data-error-for="form"></p>

  <div class="form-group">
    <label for="name">Name</label>
    <input id="name" type="text" name="name" value="{{__model__.name}}" required maxlength="255" />
    <p class="form-error" data-error-for="name"></p>
  </div>

  <div class="form-actions">
    <button type="submit" class="btn btn--primary">Save changes</button>
    <!-- The enclosing form sets hx-swap="none" so its own submit doesn't
         touch the DOM; hx-swap is inherited by descendants, so this link
         must override it back to a real swap or the navigation silently
         no-ops (URL pushes, but #main never updates). -->
    <a class="btn btn--ghost" href="/__routePrefix__/{{__model__.id}}" hx-get="/__routePrefix__/{{__model__.id}}" hx-target="#main" hx-swap="innerHTML" hx-push-url="true">Cancel</a>
  </div>
</form>
