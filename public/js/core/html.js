// Plantillas seguras: html`<p>${valor}</p>` escapa todos los valores.
// Los atributos deben ir siempre entre comillas.
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

class SafeHtml {
  constructor(value) {
    this.value = value;
  }
}

function toHtml(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return '';
  if (Array.isArray(value)) return value.map(toHtml).join('');
  if (value instanceof SafeHtml) return value.value;
  return String(value).replace(/[&<>"']/g, (char) => ENTITIES[char]);
}

export function html(strings, ...values) {
  return new SafeHtml(strings.reduce((out, text, i) => out + toHtml(values[i - 1]) + text));
}

export function render(target, content) {
  const template = document.createElement('template');
  template.innerHTML = toHtml(content);
  target.replaceChildren(template.content);
}