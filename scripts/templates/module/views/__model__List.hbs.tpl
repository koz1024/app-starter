<div class="page-header">
  <h1>__TitlePlural__</h1>
  {{#if user}}
  <a class="btn btn--primary" href="/__routePrefix__/new" hx-get="/__routePrefix__/new" hx-target="#main" hx-push-url="true">+ New __Title__</a>
  {{/if}}
</div>

<form class="page-search" hx-get="/__routePrefix__/search" hx-target="#main" hx-push-url="true">
  <input
    type="search"
    name="q"
    placeholder="Search by name… (3+ characters)"
    value="{{query}}"
    hx-get="/__routePrefix__/search"
    hx-trigger="keyup[target.value.length >= 3] changed delay:300ms, search"
    hx-target="#main"
    hx-push-url="true"
  >
  <button type="submit" class="btn btn--ghost btn--sm">Search</button>
  {{#if query}}
  <a class="btn btn--ghost btn--sm" href="/__routePrefix__" hx-get="/__routePrefix__" hx-target="#main" hx-push-url="true">Clear</a>
  {{/if}}
</form>

{{#if __models__.length}}
<div class="card-list">
  {{#each __models__}}
  <div class="card" id="__model__-{{id}}">
    <div class="card__title">
      <a href="/__routePrefix__/{{id}}" hx-get="/__routePrefix__/{{id}}" hx-target="#main" hx-push-url="true">{{name}}</a>
    </div>
    <div class="card__meta">
      Updated {{updatedAt}}
    </div>
    {{#if canEdit}}
    <div class="card__actions">
      <a class="btn btn--ghost btn--sm" href="/__routePrefix__/{{id}}/edit" hx-get="/__routePrefix__/{{id}}/edit" hx-target="#main" hx-push-url="true">Edit</a>
      <button
        class="btn btn--danger btn--sm"
        hx-delete="/__routePrefix__/{{id}}"
        hx-confirm="Delete this __model__?"
        hx-target="#__model__-{{id}}"
        hx-swap="outerHTML"
        hx-push-url="false"
      >Delete</button>
    </div>
    {{/if}}
  </div>
  {{/each}}
</div>

{{#if pagination}}
<div class="pagination">
  {{#if pagination.hasPrev}}
  <a class="btn btn--ghost btn--sm" href="/__routePrefix__?page={{pagination.prevPage}}" hx-get="/__routePrefix__?page={{pagination.prevPage}}" hx-target="#main" hx-push-url="true">&larr; Prev</a>
  {{/if}}
  <span class="pagination__info">Page {{pagination.page}} of {{pagination.totalPages}}</span>
  {{#if pagination.hasNext}}
  <a class="btn btn--ghost btn--sm" href="/__routePrefix__?page={{pagination.nextPage}}" hx-get="/__routePrefix__?page={{pagination.nextPage}}" hx-target="#main" hx-push-url="true">Next &rarr;</a>
  {{/if}}
</div>
{{/if}}
{{else}}
<p style="color:#94a3b8">
  {{#if query}}
  No __models__ match “{{query}}”.
  {{else}}
  No __models__ yet.{{#if user}} <a href="/__routePrefix__/new" hx-get="/__routePrefix__/new" hx-target="#main" hx-push-url="true">Create the first one.</a>{{/if}}
  {{/if}}
</p>
{{/if}}
