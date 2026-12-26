# Correos

La aplicación envía dos correos: bienvenida (`tpl_welcome`) y confirmación de
compra (`tpl_order_confirmation`). Sin SMTP, el registro y las compras funcionan
igual y los correos quedan pendientes en la tabla `email_jobs`.

## Datos que debe facilitar el cliente

| Variable | Obligatoria | Valor |
|---|---|---|
| `SMTP_HOST` | Sí | Servidor SMTP del proveedor |
| `MAIL_FROM` | Sí | Remitente autorizado, por ejemplo `Mercado Artesanal <pedidos@tu-dominio.com>` |
| `SMTP_PORT` | No | `587` por defecto |
| `SMTP_SECURE` | No | `true` con el puerto 465; `false` con el 587 |
| `SMTP_USER` | Según el proveedor | Usuario SMTP |
| `SMTP_PASSWORD` | Con `SMTP_USER` | Contraseña o clave SMTP |
| `FRONTEND_URL` | Recomendada | URL pública completa de la tienda; sin ella, los correos no llevan enlaces |

Guarda estos valores en las variables de entorno del servicio o en `.env`, que
no se incluye en el repositorio, y reinicia la aplicación. Con usuario y
contraseña se exige siempre una conexión cifrada.

Al configurar SMTP se envían también los correos pendientes acumulados.

## Funcionamiento

- **Eventos:** `src/services/domain-events.js` define `account.registered` y
  `order.confirmed`. El trabajo se guarda en la misma transacción que la cuenta o
  el pedido. Al confirmarse, se activa el envío; un pedido invalida además la
  caché del catálogo.
- **Reintentos:** un envío inicial y hasta tres reintentos, tras 1, 2 y 4 minutos.
  Después el trabajo queda como `failed`.
- **Interrupciones:** un envío interrumpido se recupera a los 10 minutos. Si el
  servidor SMTP ya lo había aceptado, el correo puede llegar duplicado, con el
  mismo `Message-ID`.
- **Registro:** solo se anotan el identificador del trabajo y el código de error.
- **Enlaces:** las pantallas deben admitir `#login` y `#purchase_detail?id=<id>`.

Para reintentar los correos fallidos tras corregir la configuración:

```sql
UPDATE email_jobs SET status = 'pending', attempts = 0, next_attempt_at = CURRENT_TIMESTAMP
WHERE status = 'failed';
```