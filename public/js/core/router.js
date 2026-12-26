import { html, render } from './html.js';
import { loadSession } from './session.js';
import { toast } from './feedback.js';
import { HOME, findRoute, pageHref, parseHash } from './routes.js';

let controller = null;
let nextState = null;
let returnTo = null;
let firstView = true;

// state se entrega una sola vez a la pantalla de destino y no aparece en la URL.
export function navigate(page, params = {}, { state = null, replace = false } = {}) {
  nextState = state;
  const hash = pageHref(page, params);
  if (window.location.hash === hash) return showCurrentPage();
  if (replace) {
    window.history.replaceState(null, '', hash);
    return showCurrentPage();
  }
  window.location.hash = hash;
  return undefined;
}

export function requireLogin() {
  if (!findRoute(parseHash(window.location.hash).page)?.public) returnTo = window.location.hash;
  return navigate('login', {}, { replace: true, state: { message: 'Inicia sesión para continuar.' } });
}

// Vuelve a la pantalla solicitada antes de entrar, si el rol puede verla.
export function enterApp(account, redirectTo) {
  const target = returnTo ? parseHash(returnTo) : null;
  returnTo = null;
  if (target && findRoute(target.page)?.roles?.includes(account.role)) {
    return navigate(target.page, target.params);
  }
  return navigate(redirectTo);
}

function showError(root, message) {
  render(root, html`<main class="view-status"><h1>No se pudo abrir la pantalla</h1><p>${message}</p>
    <button type="button" class="btn btn-primary">Reintentar</button></main>`);
  root.querySelector('button').addEventListener('click', () => showCurrentPage());
}

export async function showCurrentPage() {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  const state = nextState || {};
  nextState = null;
  const app = document.getElementById('app');
  // Contenedor propio: una pantalla abandonada no puede escribir en la siguiente.
  const root = document.createElement('div');
  try {
    const { page, params } = parseHash(window.location.hash);
    const route = findRoute(page);
    const account = await loadSession(signal);
    if (signal.aborted) return;
    if (!route) {
      await navigate(account ? HOME[account.role] : 'login', {}, { replace: true });
      return;
    }
    if (route.public && account) {
      await navigate(HOME[account.role], {}, { replace: true });
      return;
    }
    if (!route.public && !account) {
      await requireLogin();
      return;
    }
    if (!route.public && !route.roles.includes(account.role)) {
      toast('No tienes permiso para acceder.', 'error');
      await navigate(HOME[account.role], {}, { replace: true });
      return;
    }
    const view = await (route.load ? route.load() : import('../views/pending.js'));
    if (signal.aborted) return;
    document.title = `${route.title} · Mercado Artesanal`;
    app.replaceChildren(root);
    window.scrollTo(0, 0);
    await view.render({ root, page, params, account, state, signal });
    if (signal.aborted) return;
    const main = root.querySelector('main');
    if (main) main.tabIndex = -1;
    // Anuncia el cambio a los lectores de pantalla, sin mover el foco al cargar.
    if (!firstView && !root.contains(document.activeElement)) main?.focus({ preventScroll: true });
    firstView = false;
  } catch (err) {
    if (signal.aborted) return;
    app.replaceChildren(root);
    showError(root, err.name === 'ApiError' ? err.message : 'Ha ocurrido un error inesperado.');
    if (err.name !== 'ApiError') console.error(err);
  }
}