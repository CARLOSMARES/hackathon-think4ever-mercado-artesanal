import { html, render as paint } from '../core/html.js';
import { HOME, ROUTES } from '../core/routes.js';
import { appShell, localSidebar } from '../components/layout.js';

// Pantalla provisional para las rutas del diseño que aún no tienen vista.
export function render({ root, page, account }) {
  const home = HOME[account.role];
  const sidebar = page === home
    ? null
    : localSidebar([{ page: home, label: ROUTES[home].title, icon: 'fa-arrow-left' }]);
  paint(root, appShell({
    page,
    sidebar,
    content: html`<header class="page-head">
        <h1 class="grad-title">${ROUTES[page].title}</h1>
        ${page === 'shop' ? '' : html`<button type="button" class="btn btn-ghost" data-action="logout">
          <i class="fas fa-arrow-right-from-bracket" aria-hidden="true"></i> Cerrar sesión</button>`}
      </header>
      <section class="card empty-state"><p>Esta pantalla estará disponible próximamente.</p></section>`,
  }));
}