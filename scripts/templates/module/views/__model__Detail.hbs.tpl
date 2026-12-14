<div class="detail-header">
  <h1>{{__model__.name}}</h1>
  <p class="detail-meta">
    Last updated {{__model__.updatedAt}}
  </p>
</div>

{{#if canEdit}}
<div class="card__actions" style="margin-bottom:1.5rem">
  <a class="btn btn--ghost btn--sm" href="/__routePrefix__/{{__model__.id}}/edit" hx-get="/__routePrefix__/{{__model__.id}}/edit" hx-target="#main" hx-push-url="true">Edit</a>
  <button
    class="btn btn--danger btn--sm"
    hx-delete="/__routePrefix__/{{__model__.id}}"
    hx-confirm="Delete this __model__?"
    hx-on::after-request="navigateOnSuccess(event, '/__routePrefix__')"
  >Delete</button>
</div>
{{/if}}

<!-- Any hand-written hx-get used for full navigation (as opposed to an
     in-place action like the delete button above) must set hx-push-url,
     otherwise HTMX swaps the content but leaves the address bar stale. -->
<p style="margin-top:2rem"><a href="/__routePrefix__" hx-get="/__routePrefix__" hx-target="#main" hx-push-url="true">&larr; Back to __TitlePlural__</a></p>
