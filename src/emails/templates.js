'use strict';

const { formatEuros } = require('../services/money');

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ENTITIES[char]);

// content debe llegar ya escapado; link es opcional.
function layout(title, content, link) {
  const button = link
    ? `<p style="margin:24px 0 0"><a href="${escapeHtml(link.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#0e7490;color:#ffffff;text-decoration:none;font-weight:bold">${escapeHtml(link.label)}</a></p>`
    : '';
  return `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f1f5f9;color:#0f172a;font-family:Arial,sans-serif;line-height:1.5">
<div style="max-width:560px;margin:0 auto;padding:28px;background:#ffffff;border-radius:12px">
<p style="margin:0 0 16px;font-weight:bold;color:#0e7490">Mercado Artesanal</p>
<h1 style="margin:0 0 16px;font-size:22px">${escapeHtml(title)}</h1>
${content}
${button}
</div>
</body>
</html>`;
}

const plainText = (lines) => lines.filter((line) => line !== null).join('\n');

// tpl_welcome
function welcome({ fullName, loginUrl }) {
  const title = 'Te damos la bienvenida a Mercado Artesanal';
  const message = 'Tu cuenta se ha creado correctamente. Ya puedes iniciar sesión con tu correo y tu contraseña.';
  return {
    subject: title,
    html: layout(
      title,
      `<p>Hola, ${escapeHtml(fullName)}:</p><p>${message}</p>`,
      loginUrl && { url: loginUrl, label: 'Iniciar sesión' }
    ),
    text: plainText([
      `Hola, ${fullName}:`, '', message, loginUrl ? `\nIniciar sesión: ${loginUrl}` : null,
      '', 'Mercado Artesanal',
    ]),
  };
}

// tpl_order_confirmation. items: [{ name, quantity, subtotal }]
function orderConfirmation({ fullName, orderNumber, items, totalAmount, orderUrl }) {
  const title = '¡Gracias por tu compra!';
  const message = 'Tu pedido se ha registrado correctamente.';
  const cell = 'padding:10px 0;border-bottom:1px solid #e2e8f0';
  const rows = items.map(({ name, quantity, subtotal }) =>
    `<tr><td style="${cell}">${escapeHtml(name)} × ${escapeHtml(quantity)}</td>` +
    `<td align="right" style="${cell};white-space:nowrap">${escapeHtml(formatEuros(subtotal))}</td></tr>`
  ).join('\n');
  const total = formatEuros(totalAmount);
  return {
    subject: `Confirmación de tu pedido ${orderNumber}`,
    html: layout(
      title,
      `<p>Hola, ${escapeHtml(fullName)}:</p><p>${message}</p>
<p>Número de pedido: <strong>${escapeHtml(orderNumber)}</strong></p>
<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
${rows}
<tr><td style="padding:12px 0"><strong>Total</strong></td><td align="right" style="padding:12px 0"><strong>${escapeHtml(total)}</strong></td></tr>
</table>`,
      orderUrl && { url: orderUrl, label: 'Ver mi pedido' }
    ),
    text: plainText([
      `Hola, ${fullName}:`, '', message, `Número de pedido: ${orderNumber}`, '',
      ...items.map(({ name, quantity, subtotal }) => `- ${name} × ${quantity}: ${formatEuros(subtotal)}`),
      `Total: ${total}`, orderUrl ? `\nVer mi pedido: ${orderUrl}` : null,
      '', 'Mercado Artesanal',
    ]),
  };
}

module.exports = { escapeHtml, welcome, orderConfirmation };