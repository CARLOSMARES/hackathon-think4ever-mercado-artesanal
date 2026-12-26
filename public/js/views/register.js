import { api } from '../core/api.js';
import { html, render as paint } from '../core/html.js';
import { navigate } from '../core/router.js';
import { REQUIRED, bindPasswordToggle, emailError, setFieldError, showFieldErrors } from '../core/forms.js';
import { brand } from '../components/layout.js';

const PASSWORD_HINT = 'Mínimo 8 caracteres, con letras y números';
const STRENGTH = [PASSWORD_HINT, 'Contraseña débil', 'Contraseña aceptable', 'Contraseña segura'];

const errorLine = (id) => html`<p class="field-error reg-err" id="${id}_error" role="alert" hidden><i class="fas fa-circle-exclamation" aria-hidden="true"></i><span></span></p>`;

const roleOption = ({ value, icon, title, text, checked }) => html`
  <label class="reg-role">
    <input type="radio" name="role" value="${value}" ${checked ? html`checked` : ''}>
    <span class="reg-role-box">
      <span class="reg-role-icon" aria-hidden="true"><i class="fas ${icon}"></i></span>
      <span class="reg-role-text"><strong>${title}</strong><small>${text}</small></span>
      <i class="reg-check" aria-hidden="true"></i>
    </span>
  </label>`;

const template = html`
<div class="auth-wrap reg">
  <main class="card liquid auth-panel wide" aria-labelledby="regTitle">
    <header class="reg-head">
      ${brand}
      <h1 id="regTitle" class="grad-title">Crea tu cuenta</h1>
      <p>Descubre piezas hechas a mano o abre tu escaparate para vender las tuyas.</p>
    </header>

    <form id="registerForm" method="post" novalidate>
      <fieldset id="reg_role">
        <legend>Tipo de cuenta</legend>
        <div class="reg-roles">
          ${roleOption({ value: 'user', icon: 'fa-bag-shopping', title: 'Usuario', text: 'Quiero comprar', checked: true })}
          ${roleOption({ value: 'artisan', icon: 'fa-palette', title: 'Artesano', text: 'Quiero vender' })}
        </div>
      </fieldset>

      <div class="form-grid reg-fields">
        <div class="reg-field span-2">
          <label for="reg_name">Nombre completo</label>
          <input type="text" id="reg_name" name="fullName" autocomplete="name" placeholder="Ana García López" maxlength="100" required aria-describedby="reg_name_error">
          ${errorLine('reg_name')}
        </div>
        <div class="reg-field span-2">
          <label for="reg_email">Correo electrónico</label>
          <input type="email" id="reg_email" name="email" autocomplete="email" placeholder="nombre@correo.es" maxlength="150" required aria-describedby="reg_email_error">
          ${errorLine('reg_email')}
        </div>
        <div class="reg-field span-2">
          <label for="reg_password">Contraseña</label>
          <div class="reg-pass">
            <input type="password" id="reg_password" name="password" autocomplete="new-password" placeholder="Crea una contraseña segura" maxlength="72" required aria-describedby="regStrength reg_password_error">
            <button type="button" class="reg-eye" id="regEye" aria-label="Mostrar contraseña" aria-pressed="false"><i class="fas fa-eye" aria-hidden="true"></i></button>
          </div>
          <div class="reg-meter" id="regMeter" data-level="0" aria-hidden="true"><span></span></div>
          <div class="reg-pass-info">
            <span id="regStrength" aria-live="polite">${PASSWORD_HINT}</span>
            <span><i class="fas fa-lock" aria-hidden="true"></i>Se guarda cifrada</span>
          </div>
          ${errorLine('reg_password')}
        </div>
      </div>

      <fieldset class="reg-artisan" id="regArtisan" aria-labelledby="regArtisanTitle" hidden disabled>
        <div class="reg-section">
          <h2 id="regArtisanTitle">Tu perfil público</h2>
          <span class="pill pill-neutral">Visible en la tienda</span>
        </div>
        <div class="form-grid">
          <div class="reg-field">
            <label for="reg_shop_name">Nombre público del artesano</label>
            <input type="text" id="reg_shop_name" name="displayName" autocomplete="organization" placeholder="Taller Barro y Luz" maxlength="80" required aria-describedby="reg_shop_name_error">
            ${errorLine('reg_shop_name')}
          </div>
          <div class="reg-field">
            <label for="reg_location">Ubicación <span class="reg-optional">(opcional)</span></label>
            <input type="text" id="reg_location" name="location" placeholder="Granada" maxlength="80" aria-describedby="reg_location_error">
            ${errorLine('reg_location')}
          </div>
          <div class="reg-field span-2">
            <label for="reg_description">Descripción <span class="reg-optional">(opcional)</span></label>
            <textarea id="reg_description" name="bio" rows="3" maxlength="300" placeholder="Cuenta qué haces, con qué materiales y cómo trabajas." aria-describedby="reg_description_error"></textarea>
            <span class="reg-count" id="regCount">0 / 300</span>
            ${errorLine('reg_description')}
          </div>
        </div>
      </fieldset>

      <div class="alert alert-error reg-status" id="regStatus" role="alert" hidden></div>

      <button type="submit" class="btn btn-primary reg-submit" id="reg_submit">
        <i class="fas fa-user-plus" aria-hidden="true"></i> <span>Crear cuenta</span>
      </button>
    </form>

    <p class="reg-foot"><a href="#login" id="reg_login">Ya tengo una cuenta</a></p>
  </main>
</div>`;

// Mismas condiciones que rules.newPassword en el servidor.
function passwordError(value) {
  if (!value.trim()) return REQUIRED;
  if (value.length < 8) return 'Introduce al menos 8 caracteres.';
  if (!/\p{L}/u.test(value) || !/\d/.test(value)) return 'Incluye al menos una letra y un número.';
  if (new TextEncoder().encode(value).length > 72) return 'La contraseña es demasiado larga.';
  return '';
}

function strength(value) {
  if (!value) return 0;
  if (passwordError(value)) return 1;
  return value.length >= 12 ? 3 : 2;
}

export function render({ root }) {
  paint(root, template);
  const find = (selector) => root.querySelector(selector);
  const inputs = {
    fullName: find('#reg_name'),
    email: find('#reg_email'),
    password: find('#reg_password'),
    displayName: find('#reg_shop_name'),
    location: find('#reg_location'),
    bio: find('#reg_description'),
  };
  const artisanFields = find('#regArtisan');
  const status = find('#regStatus');
  const submit = find('#reg_submit');
  const role = () => find('input[name="role"]:checked').value;

  const showStatus = (message) => {
    status.textContent = message;
    status.hidden = !message;
  };

  find('#reg_role').addEventListener('change', () => {
    artisanFields.hidden = role() !== 'artisan';
    artisanFields.disabled = artisanFields.hidden;
  });
  for (const input of Object.values(inputs)) {
    input.addEventListener('input', () => setFieldError(input));
  }
  bindPasswordToggle(find('#regEye'), inputs.password);
  inputs.password.addEventListener('input', () => {
    const level = strength(inputs.password.value);
    find('#regMeter').dataset.level = String(level);
    find('#regStrength').textContent = STRENGTH[level];
  });
  inputs.bio.addEventListener('input', () => {
    find('#regCount').textContent = `${inputs.bio.value.length} / 300`;
  });

  find('#registerForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    showStatus('');
    const isArtisan = role() === 'artisan';
    const body = {
      role: role(),
      fullName: inputs.fullName.value,
      email: inputs.email.value,
      password: inputs.password.value,
      ...(isArtisan ? {
        displayName: inputs.displayName.value,
        location: inputs.location.value,
        bio: inputs.bio.value,
      } : {}),
    };
    const invalid = showFieldErrors(inputs, {
      fullName: body.fullName.trim() ? '' : REQUIRED,
      email: emailError(body.email),
      password: passwordError(body.password),
      displayName: isArtisan && !body.displayName.trim() ? REQUIRED : '',
    });
    if (invalid) return;

    submit.disabled = true;
    submit.querySelector('span').textContent = 'Creando cuenta…';
    try {
      await api('/auth/register', { method: 'POST', body });
      navigate('login', {}, {
        state: {
          success: true,
          message: 'Tu cuenta se ha creado. Ya puedes iniciar sesión.',
          email: body.email.trim(),
        },
      });
    } catch (err) {
      const fields = err.fields || {};
      if (!showFieldErrors(inputs, fields)) showStatus(fields.role || err.message);
      submit.disabled = false;
      submit.querySelector('span').textContent = 'Crear cuenta';
    }
  });
}