export const REQUIRED = 'Este campo es obligatorio.';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export function emailError(value) {
  if (!value.trim()) return REQUIRED;
  return EMAIL_PATTERN.test(value.trim()) ? '' : 'Introduce un correo electrónico válido.';
}

// El mensaje está en el elemento "<id del campo>_error"; si tiene un <span>, se conserva el icono.
export function setFieldError(input, message = '') {
  const element = input.ownerDocument.getElementById(`${input.id}_error`);
  (element.querySelector('span') || element).textContent = message;
  element.hidden = !message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

// inputs y errors usan los nombres de la API. Devuelve true si algún campo tiene error.
export function showFieldErrors(inputs, errors) {
  let first = null;
  for (const [name, input] of Object.entries(inputs)) {
    setFieldError(input, errors[name] || '');
    if (errors[name] && !first) first = input;
  }
  first?.focus();
  return first !== null;
}

export function bindPasswordToggle(button, input) {
  button.addEventListener('click', () => {
    const visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(visible));
    button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
    button.querySelector('i').className = `fas ${visible ? 'fa-eye-slash' : 'fa-eye'}`;
  });
}