import { html } from '../core/html.js';
import { pageHref } from '../core/routes.js';

const icon = (content) => html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${content}</svg>`;

export const brand = html`<div class="brand"><span class="brand-mark" aria-hidden="true">M</span><span>Mercado Artesanal</span></div>`;

export function artisanSidebar() {
  return html`<aside class="sidebar artisan-sidebar">${brand}<nav aria-label="Menú del artesano">
    <a class="nav-item" href="#artisan_items">${icon(html`<path d="M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10"/>`)}Mis artículos</a>
    <a class="nav-item" href="#artisan_sales">${icon(html`<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6"/>`)}Ventas y pedidos</a>
    <a class="nav-item" href="#artisan_profile_edit">${icon(html`<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>`)}Mi perfil</a>
  </nav></aside>`;
}

export function userNavbar() {
  return html`<header class="user-navbar glass">${brand}<nav aria-label="Menú del usuario">
    <a class="nav-item" href="#cart">${icon(html`<path d="M3 4h2l2.5 11h11L21 8H6"/><circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/>`)}Carrito</a>
    <a class="nav-item" href="#wishlist">${icon(html`<path d="M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z"/>`)}Lista de deseos</a>
    <a class="nav-item" href="#my_purchases">${icon(html`<path d="M5 8h14l-1 13H6z M9 8a3 3 0 0 1 6 0"/>`)}Mis compras</a>
    <a class="nav-item" href="#login" data-action="logout">${icon(html`<path d="M10 4H5v16h5 M15 8l4 4-4 4 M19 12H9"/>`)}Cerrar sesión</a>
  </nav></header>`;
}

// Menú propio de una pantalla. entries: [{ page, params, label, icon: 'fa-store' }]
export function localSidebar(entries, { label = 'Navegación', className = '' } = {}) {
  return html`<aside class="sidebar ${className}">${brand}<nav aria-label="${label}">
    ${entries.map((entry) => html`<a class="nav-item" href="${pageHref(entry.page, entry.params)}"><i class="fas ${entry.icon}" aria-hidden="true"></i>${entry.label}</a>`)}
  </nav></aside>`;
}

// Los menús compartidos solo aparecen en las pantallas que indica el diseño.
export function appShell({ page, content, sidebar = null, mainClass = '' }) {
  const top = page === 'shop';
  let menu = sidebar;
  if (top) menu = userNavbar();
  else if (page === 'artisan_dashboard') menu = artisanSidebar();
  return html`<div class="app-shell${top || !menu ? ' app-shell--top' : ''}">${menu}<main class="page-main ${mainClass}">${content}</main></div>`;
}