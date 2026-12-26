// Pantallas del diseño. Una pantalla nueva solo necesita añadir aquí su "load".
// Cada módulo exporta render({ root, page, params, account, state, signal }).
const user = ['user'];
const artisan = ['artisan'];
const admin = ['admin'];

export const ROUTES = {
  login: { title: 'Inicio de sesión', public: true, load: () => import('../views/login.js') },
  register: { title: 'Registro', public: true, load: () => import('../views/register.js') },
  shop: { title: 'Tienda', roles: user },
  item_page: { title: 'Página del artículo', roles: user },
  artisan_page: { title: 'Página del artesano', roles: user },
  cart: { title: 'Carrito de compras', roles: user },
  order_confirmation: { title: 'Compra confirmada', roles: user },
  wishlist: { title: 'Lista de deseos', roles: user },
  my_purchases: { title: 'Mis compras', roles: user },
  purchase_detail: { title: 'Detalle de la compra', roles: user },
  artisan_dashboard: { title: 'Panel del artesano', roles: artisan },
  artisan_items: { title: 'Mis artículos', roles: artisan },
  artisan_item_form: { title: 'Crear o editar artículo', roles: artisan },
  artisan_sales: { title: 'Ventas y pedidos', roles: artisan },
  artisan_profile_edit: { title: 'Editar perfil de artesano', roles: artisan },
  admin_dashboard: { title: 'Panel de administración', roles: admin },
  admin_accounts: { title: 'Gestión de cuentas', roles: admin },
  admin_account_detail: { title: 'Detalle de la cuenta', roles: admin },
};

export const HOME = { user: 'shop', artisan: 'artisan_dashboard', admin: 'admin_dashboard' };

export const findRoute = (page) => (Object.hasOwn(ROUTES, page) ? ROUTES[page] : null);

export function pageHref(page, params = {}) {
  const query = new URLSearchParams(params).toString();
  return `#${page}${query ? `?${query}` : ''}`;
}

export function parseHash(hash) {
  const [page, query = ''] = hash.replace(/^#/, '').split('?');
  return { page, params: Object.fromEntries(new URLSearchParams(query)) };
}