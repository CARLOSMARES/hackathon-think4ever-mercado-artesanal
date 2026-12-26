'use strict';

// Comprueba las restricciones reales de MySQL. Todo se revierte al terminar.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { after, test } = require('node:test');
const db = require('../src/db');

after(() => db.close());

test('el esquema protege los datos', { skip: !process.env.DB_HOST }, async () => {
  const connection = await db.pool.getConnection();
  const insert = (table, row) => connection.query('INSERT INTO ?? SET ?', [table, row]);
  const rejects = (promise, code) => assert.rejects(promise, { code });
  const CHECK = 'ER_CHECK_CONSTRAINT_VIOLATED';
  const DUPLICATE = 'ER_DUP_ENTRY';

  try {
    await connection.beginTransaction();
    const [account, artisan, item, cart, wishlist, order] = Array.from({ length: 6 }, () =>
      randomUUID()
    );
    const person = { full_name: 'Prueba', email: `${account}@test.invalid`, password_hash: 'x' };
    await insert('accounts', { id: account, ...person });
    await rejects(insert('accounts', person), DUPLICATE);
    await rejects(
      insert('accounts', { ...person, email: `${randomUUID()}@test.invalid`, role: 'otro' }),
      'WARN_DATA_TRUNCATED'
    );

    await insert('artisan_profiles', { id: artisan, account_id: account, display_name: 'Taller' });
    const product = { artisan_id: artisan, name: 'Jarrón', description: 'Barro', price: '10.50' };
    await insert('items', { id: item, ...product, stock: 1 });
    await rejects(insert('items', { ...product, stock: -1 }), CHECK);
    await rejects(connection.query('UPDATE items SET stock = stock - 2 WHERE id = ?', [item]), CHECK);
    await rejects(insert('items', { ...product, artisan_id: randomUUID() }), 'ER_NO_REFERENCED_ROW_2');

    await insert('carts', { id: cart, account_id: account });
    await rejects(insert('cart_items', { cart_id: cart, item_id: item, quantity: 0 }), CHECK);
    await insert('cart_items', { cart_id: cart, item_id: item, quantity: 1 });
    await rejects(insert('cart_items', { cart_id: cart, item_id: item, quantity: 1 }), DUPLICATE);

    await insert('wishlists', { id: wishlist, account_id: account });
    await insert('wishlist_items', { wishlist_id: wishlist, item_id: item });
    await rejects(insert('wishlist_items', { wishlist_id: wishlist, item_id: item }), DUPLICATE);

    const number = randomUUID().slice(0, 20);
    const purchase = { buyer_id: account, total_amount: '10.50' };
    await insert('orders', { id: order, ...purchase, order_number: number, idempotency_key: 'a' });
    await rejects(
      insert('orders', { ...purchase, order_number: number, idempotency_key: 'b' }),
      DUPLICATE
    );
    await rejects(
      insert('orders', { ...purchase, order_number: `${number}-2`, idempotency_key: 'a' }),
      DUPLICATE
    );

    const line = { order_id: order, item_id: item, artisan_id: artisan, item_name: 'Jarrón', unit_price: '10.50' };
    await rejects(insert('order_items', { ...line, quantity: 0 }), CHECK);
    await insert('order_items', { ...line, quantity: 1 });
    await rejects(
      connection.query('DELETE FROM items WHERE id = ?', [item]),
      'ER_ROW_IS_REFERENCED_2'
    );
  } finally {
    await connection.rollback();
    connection.release();
  }
});