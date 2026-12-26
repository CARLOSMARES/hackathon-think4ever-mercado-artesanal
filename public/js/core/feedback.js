import { html, render } from './html.js';

// type: success, warning o error
export function toast(message, type = 'success') {
  const element = document.createElement('div');
  element.className = `toast-message is-${type}`;
  render(element, html`<span>${message}</span>
    <button type="button" class="btn-close btn-close-white" aria-label="Cerrar aviso"></button>`);
  const close = () => element.remove();
  element.querySelector('button').addEventListener('click', close);
  document.getElementById('toasts').append(element);
  setTimeout(close, 6000);
}

// Muestra una confirmación y devuelve true solo si se acepta.
export function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = false }) {
  return new Promise((resolve) => {
    const element = document.createElement('div');
    element.className = 'modal fade';
    element.tabIndex = -1;
    element.setAttribute('aria-labelledby', 'confirm_title');
    render(element, html`<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      <div class="modal-header"><h2 class="modal-title" id="confirm_title">${title}</h2>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button></div>
      <div class="modal-body">${message}</div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancelar</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${confirmLabel}</button>
      </div></div></div>`);
    document.body.append(element);
    const modal = new window.bootstrap.Modal(element);
    let accepted = false;
    element.querySelector('[data-confirm]').addEventListener('click', () => {
      accepted = true;
      modal.hide();
    });
    element.addEventListener('hidden.bs.modal', () => {
      modal.dispose();
      element.remove();
      resolve(accepted);
    });
    modal.show();
  });
}