-- Datos de entrega del pedido y precio visto al añadir un artículo al carrito.
-- Repetible: cada ALTER se ejecuta solo si faltan sus columnas.
SET @add_delivery = IF(
  (SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE() AND table_name = 'orders' AND column_name = 'delivery_name') = 0,
  'ALTER TABLE orders
     ADD COLUMN delivery_name VARCHAR(150) NULL AFTER idempotency_key,
     ADD COLUMN delivery_address VARCHAR(255) NULL AFTER delivery_name,
     ADD COLUMN delivery_city VARCHAR(100) NULL AFTER delivery_address,
     ADD COLUMN delivery_postal_code VARCHAR(10) NULL AFTER delivery_city,
     ADD COLUMN delivery_phone VARCHAR(40) NULL AFTER delivery_postal_code,
     ADD COLUMN delivery_notes VARCHAR(500) NULL AFTER delivery_phone',
  'DO 0'
);
PREPARE add_delivery FROM @add_delivery;
EXECUTE add_delivery;
DEALLOCATE PREPARE add_delivery;

SET @add_cart_price = IF(
  (SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema = DATABASE() AND table_name = 'cart_items' AND column_name = 'price_at_add') = 0,
  'ALTER TABLE cart_items ADD COLUMN price_at_add DECIMAL(10,2) NULL AFTER quantity',
  'DO 0'
);
PREPARE add_cart_price FROM @add_cart_price;
EXECUTE add_cart_price;
DEALLOCATE PREPARE add_cart_price;