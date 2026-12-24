'use strict';
const form = document.getElementById('form');
const password = document.getElementById('password');
const error = document.getElementById('error');
const submit = document.getElementById('submit');

form.addEventListener('submit', async event => {
  event.preventDefault();
  error.textContent = '';
  submit.disabled = true;
  try {
    const res = await fetch('/alarm/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: password.value })
    });
    if (res.ok) { location.replace('/alarm'); return; }
    const data = await res.json().catch(() => ({}));
    error.textContent = data.error || 'Sign-in failed. Try again.';
    password.select();
  } catch (e) {
    error.textContent = 'The Pi did not answer. Check that your phone is on the right network.';
  }
  submit.disabled = false;
});
