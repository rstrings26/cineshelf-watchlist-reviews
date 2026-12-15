import { api, signIn } from '../api.js';
import { $, esc, sticker, toast, confetti } from '../ui.js';

export async function render(app, { params, query }) {
  const register = params.mode === 'register';
  const next = query.get('next') ? decodeURIComponent(query.get('next')) : '';
  let demo = false;
  try { demo = (await api('/health')).demoLogin; } catch { /* ignore */ }

  app.innerHTML = `<div class="wrap auth">
    <div class="auth-art">${sticker(register ? 'flower' : 'smiley')}<h1>${register ? 'Join the <span class="tag pink">club</span>' : 'Welcome <span class="tag">back</span>'}</h1>
      <p class="muted">${register ? 'Free forever. Build your shelf in a minute.' : 'Your shelf is waiting.'}</p></div>
    <form class="sticker-card" id="form" novalidate>
      <h2 style="font-size:1.6rem;margin-bottom:1rem">${register ? 'Create account' : 'Log in'}</h2>
      <ul class="errors" id="errors" role="alert"></ul>
      ${register ? '<div class="field"><label for="name">Name</label><input id="name" autocomplete="name" required minlength="2" maxlength="40"></div>' : ''}
      <div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="email" required></div>
      <div class="field"><label for="password">Password</label><input id="password" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" required minlength="${register ? 8 : 1}">
        ${register ? '<p class="hint">At least 8 characters, with a letter and a number.</p>' : ''}</div>
      <div class="actions"><button class="btn big" id="go">${register ? 'Join CineShelf' : 'Log in'}</button>
        ${!register && demo ? '<button type="button" class="btn white" id="demo">Use demo account</button>' : ''}</div>
      <p class="switch">${register ? 'Already a member? <a href="#/login">Log in</a>' : 'New here? <a href="#/register">Create an account</a>'}</p>
    </form></div>`;

  const form = $('#form', app), errors = $('#errors', app);
  const demoBtn = $('#demo', app);
  if (demoBtn) demoBtn.onclick = () => { $('#email', app).value = 'demo@cineshelf.dev'; $('#password', app).value = 'Demo@12345'; form.requestSubmit(); };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errors.innerHTML = '';
    const body = { email: $('#email', app).value, password: $('#password', app).value };
    if (register) body.name = $('#name', app).value;
    const go = $('#go', app);
    go.disabled = true;
    try {
      const data = await api(register ? '/auth/register' : '/auth/login', { method: 'POST', body });
      signIn(data);
      toast(register ? `Welcome, ${data.user.name.split(' ')[0]}!` : `Good to see you, ${data.user.name.split(' ')[0]}!`);
      confetti(innerWidth / 2, innerHeight / 3, 70);
      location.hash = next ? `#/${next.replace(/^#?\/?/, '')}` : '#/';
    } catch (err) {
      errors.innerHTML = `<li>${esc(err.message)}</li>`;
      go.disabled = false;
    }
  });
}
