(function () {
  const form = document.getElementById('loginForm');
  const emailInput = document.getElementById('email');
  const pwInput = document.getElementById('password');
  const pwToggle = document.getElementById('pwToggle');
  const errBox = document.getElementById('loginError');
  const btn = document.getElementById('loginBtn');

  function showError(msg) {
    errBox.textContent = msg;
    errBox.hidden = false;
  }

  function clearError() {
    errBox.textContent = '';
    errBox.hidden = true;
  }

  pwToggle.addEventListener('click', () => {
    const showing = pwInput.type === 'text';
    pwInput.type = showing ? 'password' : 'text';
    pwToggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  });

  // Redirect immediately if already signed in
  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then((r) => {
      if (r.ok) window.location.replace('/admin');
    })
    .catch(() => {});

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();

    const email = emailInput.value.trim();
    const password = pwInput.value;

    if (!email || !password) {
      showError('Please enter both your email address and password.');
      return;
    }

    btn.disabled = true;
    const label = btn.querySelector('span');
    const prevText = label.textContent;
    label.textContent = 'Signing in...';

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email, password })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showError(data.error || 'Sign in failed. Please check your credentials.');
        btn.disabled = false;
        label.textContent = prevText;
        return;
      }
      window.location.replace('/admin');
    } catch (err) {
      showError('Unable to reach the server right now. Please try again in a moment.');
      btn.disabled = false;
      label.textContent = prevText;
    }
  });
})();
