import { api } from '../core/api.js';
import { html, render as paint } from '../core/html.js';
import { enterApp } from '../core/router.js';
import { REQUIRED, bindPasswordToggle, emailError, setFieldError, showFieldErrors } from '../core/forms.js';
import { brand } from '../components/layout.js';

const template = ({ message = '', success = false, email = '' }) => html`
<div class="auth-wrap login-page">
  <main class="login-stage">
    <span class="login-drop login-drop-a" aria-hidden="true"></span>
    <span class="login-drop login-drop-b" aria-hidden="true"></span>
    <section class="card liquid auth-panel login-panel fade-in" aria-labelledby="login_title">
      <header class="login-head">
        ${brand}
        <h1 id="login_title" class="grad-title">Bienvenido de nuevo</h1>
        <p>Piezas hechas a mano, con nombre y origen.</p>
      </header>

      ${message && html`<div id="login_notice" class="alert ${success ? 'alert-success' : 'alert-warning'} login-alert" role="status">
        <i class="fas ${success ? 'fa-circle-check' : 'fa-circle-info'}" aria-hidden="true"></i><span>${message}</span>
      </div>`}
      <div id="login_error" class="alert alert-error login-alert" role="alert" hidden>
        <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
        <span data-alert-text></span>
      </div>

      <form id="login_form" class="login-form" method="post" novalidate>
        <div class="login-field">
          <label for="login_email">Correo electrónico</label>
          <div class="login-control">
            <i class="fas fa-envelope" aria-hidden="true"></i>
            <input type="email" id="login_email" name="email" autocomplete="username" placeholder="nombre@correo.com" aria-describedby="login_email_error" value="${email}" required>
          </div>
          <p class="field-error" id="login_email_error" aria-live="polite" hidden></p>
        </div>

        <div class="login-field">
          <label for="login_password">Contraseña</label>
          <div class="login-control has-toggle">
            <i class="fas fa-lock" aria-hidden="true"></i>
            <input type="password" id="login_password" name="password" autocomplete="current-password" placeholder="Tu contraseña" aria-describedby="login_password_error" required>
            <button type="button" class="login-eye" id="login_toggle" aria-label="Mostrar contraseña" aria-pressed="false">
              <i class="fas fa-eye" aria-hidden="true"></i>
            </button>
          </div>
          <p class="login-caps" id="login_caps" role="status" hidden>Bloq Mayús está activado.</p>
          <p class="field-error" id="login_password_error" aria-live="polite" hidden></p>
        </div>

        <button type="submit" class="btn btn-primary login-submit" id="login_submit">
          <span data-submit-text>Iniciar sesión</span>
          <i class="fas fa-arrow-right" aria-hidden="true"></i>
        </button>
      </form>

      <footer class="login-foot">
        <span>¿Aún no tienes cuenta?</span>
        <a href="#register" id="login_register">Crear una cuenta</a>
      </footer>
    </section>
  </main>
</div>`;

export function render({ root, state }) {
  paint(root, template(state));
  const find = (selector) => root.querySelector(selector);
  const inputs = { email: find('#login_email'), password: find('#login_password') };
  const submit = find('#login_submit');
  const submitText = find('[data-submit-text]');
  const alert = find('#login_error');
  const caps = find('#login_caps');

  const showAlert = (message) => {
    alert.querySelector('[data-alert-text]').textContent = message;
    alert.hidden = !message;
  };

  bindPasswordToggle(find('#login_toggle'), inputs.password);
  for (const input of Object.values(inputs)) {
    input.addEventListener('input', () => setFieldError(input));
  }
  for (const type of ['keydown', 'keyup']) {
    inputs.password.addEventListener(type, (event) => {
      caps.hidden = !event.getModifierState?.('CapsLock');
    });
  }
  inputs.password.addEventListener('blur', () => { caps.hidden = true; });

  find('#login_form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    find('#login_notice')?.remove();
    showAlert('');
    const body = { email: inputs.email.value, password: inputs.password.value };
    const invalid = showFieldErrors(inputs, {
      email: emailError(body.email),
      password: body.password.trim() ? '' : REQUIRED,
    });
    if (invalid) return;

    submit.disabled = true;
    submitText.textContent = 'Entrando…';
    try {
      // El destino depende del rol de la cuenta, que decide el servidor.
      const { account, redirectTo } = await api('/auth/login', { method: 'POST', body });
      enterApp(account, redirectTo);
    } catch (err) {
      if (!showFieldErrors(inputs, err.fields || {})) showAlert(err.message);
      submit.disabled = false;
      submitText.textContent = 'Iniciar sesión';
    }
  });
}