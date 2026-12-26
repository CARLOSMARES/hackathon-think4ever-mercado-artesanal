# Diferencias entre el diseño y el código

Auditoría del paso 2. **Punto de partida:** el proyecto solo contenía `README.md`
y la base de datos no tenía tablas. No había código que conservar.

Estados: **existe**, **parcial** o **falta**.

## Pantallas (18)

| # | ID | Pantalla | Rol | Estado | Elementos principales pendientes |
|---|---|---|---|---|---|
| 1 | `login` | Inicio de sesión | Todos | Falta | Correo, contraseña, mensaje de error, redirección por rol |
| 2 | `register` | Registro | Público | Falta | Datos, tipo de cuenta, nombre público solo para artesanos |
| 3 | `shop` | Tienda | Usuario | Falta | Menú, búsqueda, orden, tarjetas, paginación |
| 4 | `item_page` | Página del artículo | Usuario | Falta | Galería, precio, stock, cantidad, carrito, deseos |
| 5 | `artisan_page` | Página del artesano | Usuario | Falta | Imagen, nombre, presentación, artículos |
| 6 | `cart` | Carrito de compras | Usuario | Falta | Cantidades, quitar, total, avisos, compra idempotente |
| 7 | `order_confirmation` | Compra confirmada | Usuario | Falta | Número, resumen, enlaces a compras y tienda |
| 8 | `wishlist` | Lista de deseos | Usuario | Falta | Tarjetas, añadir al carrito, quitar |
| 9 | `my_purchases` | Mis compras | Usuario | Falta | Filtro de estado, tabla de pedidos propios |
| 10 | `purchase_detail` | Detalle de la compra | Usuario | Falta | Cabecera, líneas con precio de compra, total |
| 11 | `artisan_dashboard` | Panel del artesano | Artesano | Falta | Menú lateral, estadísticas, artículos sin stock |
| 12 | `artisan_items` | Mis artículos | Artesano | Falta | Búsqueda, tabla, crear, editar, eliminar con confirmación |
| 13 | `artisan_item_form` | Crear o editar artículo | Artesano | Falta | Datos y subir, ordenar o eliminar imágenes |
| 14 | `artisan_sales` | Ventas y pedidos | Artesano | Falta | Periodo, artículo, estadísticas, tabla, detalle |
| 15 | `artisan_profile_edit` | Editar perfil de artesano | Artesano | Falta | Nombre, presentación, ubicación, imagen |
| 16 | `admin_dashboard` | Panel de administración | Administrador | Falta | Cuentas por rol y estado, registros recientes |
| 17 | `admin_accounts` | Gestión de cuentas | Administrador | Falta | Pestañas, búsqueda, estado, tabla |
| 18 | `admin_account_detail` | Detalle de la cuenta | Administrador | Falta | Edición, cambio de estado con confirmación |

`public/index.html` es una portada provisional y no equivale a ninguna pantalla.

## Endpoints (33 diseñados)

**Los 33 faltan**, porque no existía ningún código de servidor.

La consulta del diseño devolvió la lista recortada. Solo se pudo leer el contrato
de estos cinco:

| ID | Método y ruta | Acceso | Estado |
|---|---|---|---|
| `ep_register` | `POST /v1/auth/register` | Público | Falta |
| `ep_login` | `POST /v1/auth/login` | Público | Falta |
| `ep_logout` | `POST /v1/auth/logout` | Autenticado | Falta |
| `ep_me` | `GET /v1/auth/me` | Autenticado | Falta |
| `ep_accounts_summary` | `GET /v1/accounts/summary` | Por confirmar | Falta |

**Pendiente:** confirmar las rutas y los campos de los otros 28 antes de
implementarlos. Según las pantallas, deben cubrir la gestión de cuentas, el
catálogo, los artesanos, los artículos y sus imágenes, los deseos, el carrito,
los pedidos y las ventas.

## Tablas (10 objetos de datos)

**Faltan todas.** Los nombres marcados con * se deducen de las referencias del
diseño y deben confirmarse al crear el esquema.

| Objeto | Tabla | Estado |
|---|---|---|
| `account` | `accounts` | Falta |
| `artisan_profile` | `artisan_profiles` * | Falta |
| `item` | `items` * | Falta |
| `item_image` | `item_images` * | Falta |
| `wishlist` | `wishlists` * | Falta |
| `wishlist_item` | `wishlist_items` * | Falta |
| `cart` | `carts` * | Falta |
| `cart_item` | `cart_items` * | Falta |
| `order` | `orders` * | Falta |
| `order_item` | `order_items` * | Falta |

## Base creada en este paso

| Parte | Archivos |
|---|---|
| Servidor | `server.js`, `src/app.js`, `src/routes/` |
| Configuración | `src/config.js`, `.env.example`, `scripts/ensure-env.js` |
| MySQL y transacciones | `src/db.js` |
| Caché, contadores y reservas | `src/services/cache.js` |
| Errores JSON en español | `src/errors.js`, `src/middleware/error-handler.js` |
| Validación y UUID | `src/middleware/validate.js` |
| Límite de frecuencia | `src/middleware/rate-limit.js` |
| Estado del servicio | `GET /health` y `GET /v1/health` |
| Pruebas | `test/foundation.test.js` |

El límite general ya se aplica a `/v1`. El límite de autenticación está
configurado, pero debe aplicarse al crear las rutas de acceso y registro.

## Adaptaciones del diseño

| Diseño | Implementación | Motivo |
|---|---|---|
| NestJS y Next.js | Express y Bootstrap | Tecnología obligatoria del proyecto |
| Argon2 | `bcryptjs` | Dependencia fijada en el plan; bcrypt solo procesa 72 bytes, por lo que el registro debe limitar la longitud |
| Redis obligatorio | Redis opcional, con memoria como alternativa | La aplicación debe funcionar sin Redis |
| SMTP obligatorio | SMTP opcional | La aplicación debe funcionar sin SMTP |
| Puertos de contenedores, `NEXT_PUBLIC_API_URL`, `MYSQL_ROOT_PASSWORD` | Omitidos | No se aplican a un único servicio |
| Selector de rol de demostración | Redirección según el rol real | Requisito del plan |

La lista de variables de entorno también llegó recortada. Los nombres
`RATE_LIMIT_*`, `SMTP_SECURE` y `TRUST_PROXY` se eligieron en este paso.

La memoria no se comparte entre procesos y se vacía al reiniciar. La unicidad de
los pedidos debe garantizarse también con una restricción en MySQL.## Paso 5: catálogo, artículos y perfil

| Método y ruta | Rol | Notas |
|---|---|---|
| `GET /v1/items` | Usuario | `q`, `artisanId`, `category`, `sort` (`recent`, `price_asc`, `price_desc`), `page` |
| `GET /v1/items/:id` | Usuario | `{ item }` con `images` y `artisan` |
| `GET /v1/artisans/:id` | Usuario | `{ artisan }`; sus artículos, con `GET /v1/items?artisanId=` |
| `GET`, `PATCH /v1/artisan/profile` | Artesano | `displayName`, `bio`, `location`, archivos `avatar` y `cover`, `removeAvatar`, `removeCover` |
| `GET /v1/artisan/items` | Artesano | `q`, `sort` (`recent`, `name`, `price`, `stock`), `filter` (`all`, `available`, `low`, `out`), `page`; incluye `summary` |
| `POST /v1/artisan/items` | Artesano | JSON o multipart, archivos en `images` |
| `GET`, `PATCH`, `DELETE /v1/artisan/items/:id` | Artesano | `PATCH` parcial; `DELETE` es un borrado lógico |

`imageLayout` es una lista JSON con el orden final de las imágenes: `{ "id": "..." }`
para las existentes y `{ "upload": 0 }` para los archivos nuevos, con `altText`
opcional. Las existentes que no aparecen se eliminan. Máximo: 8 imágenes.

- **Borrador y Desactivado:** la pantalla "Mis artículos" los muestra, pero ni el
  modelo de datos ni el formulario los definen. No se han implementado.
- **Caché:** al cambiar existencias o el estado de una cuenta de artesano hay que
  llamar a `invalidateCatalog()` de `src/services/catalog.js`.## Paso 6: carrito, deseos y compras

Rutas elegidas a partir de las pantallas: el contrato del diseño llegó recortado
y no se pudo leer. Todas son solo para usuarios.

| Método y ruta | Notas |
|---|---|
| `GET /v1/cart` | `{ cart }` con `items`, `units`, `total`, `notices` y `canCheckout` |
| `POST /v1/cart/items` | `itemId`, `quantity`; suma a la cantidad existente |
| `PATCH`, `DELETE /v1/cart/items/:itemId` | `PATCH` recibe la cantidad final |
| `GET /v1/wishlist` | `{ items: [{ item, savedAt }] }` |
| `POST /v1/wishlist/items`, `DELETE /v1/wishlist/items/:itemId` | Se pueden repetir sin error |
| `POST /v1/orders` | Cabecera `Idempotency-Key`; `expectedTotal`, `fullName`, `address`, `city`, `postalCode`, `phone`, `notes` |
| `GET /v1/orders` | `status` (`all`, `pending`, `confirmed`, `cancelled`), `page`; incluye `summary` |
| `GET /v1/orders/:id` | `{ order }` con `items` y `delivery` |

- **Repetición:** la misma clave devuelve el pedido original con 200 y `replayed: true`.
- **Avisos:** los errores 409 `stock_changed` y `price_changed` incluyen
  `details.notices` y `details.total`.
- **Sin stock:** la compra se revierte y no queda ningún pedido `cancelled`.
- **Pago:** no hay proveedor definido; no se cobra ni se muestra forma de pago.
- **Estados:** las pantallas muestran Entregado, Preparado y Enviado, pero el
  ciclo de vida solo define `pending`, `confirmed` y `cancelled`.## Paso 7: ventas y cuentas

El contrato de ventas del diseño llegó recortado y no se pudo leer. Sus rutas se
han elegido a partir de las pantallas.

| Método y ruta | Rol | Notas |
|---|---|---|
| `GET /v1/artisan/sales` | Artesano | `from`, `to` (`AAAA-MM-DD`), `itemId`, `status`, `page`; una fila por línea de pedido |
| `GET /v1/artisan/sales/summary` | Artesano | Mismos filtros; `totals`, `statusCounts`, `byItem`, `itemOptions` |
| `GET /v1/artisan/sales/:orderId` | Artesano | `{ order }` con las líneas propias y `ownSubtotal` |
| `GET /v1/artisan/dashboard` | Artesano | `stats` y `recentSales` |
| `GET /v1/accounts/summary` | Administrador | `totals`, `byRole`, `signupsByMonth`, `recent` |
| `GET /v1/accounts` | Administrador | `q`, `role` (`all`, `user`, `artisan`), `status` (`all`, `active`, `inactive`), `page` |
| `GET`, `PATCH /v1/accounts/:id` | Administrador | `PATCH` admite `fullName` y `email`; el rol es de solo lectura |
| `PATCH /v1/accounts/:id/status` | Administrador | `status`; 403 `admin_status_protected` para administradores |

- **Fechas:** los periodos y los meses se calculan en UTC.
- **Importes:** los pedidos cancelados no suman. `statusCounts` cuenta líneas.
- **Privacidad:** el artesano ve el nombre del comprador, como en la pantalla,
  pero no su correo, su dirección ni el total del pedido.
- **Administradores:** no aparecen en los listados ni en los totales.
- **Sin datos:** "Último acceso" y "Actividad de la cuenta" aparecen en la
  pantalla de detalle, pero el modelo de datos no los registra.## Paso 8: eventos y correos

`evt_account_registered`, `notif_welcome`, `evt_order_confirmed` y `notif_order`
están implementados. La cola usa MySQL en lugar de Redis para guardar cada correo
en la misma transacción que su cuenta o pedido. Configuración y enlaces que deben
admitir las pantallas: `docs/email.md`.