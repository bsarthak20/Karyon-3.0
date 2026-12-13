/* Authentication is managed by the API using HttpOnly session cookies. */
const Auth = {
  EMAIL_RE: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  get user() { return DB.currentUser(); },

  validateSignup({ name, email, password, org, role }) {
    const errors = {};
    if (!name || !name.trim()) errors.name = 'Enter your full name.';
    if (!email || !email.trim()) errors.email = 'Enter an email address.';
    else if (!this.EMAIL_RE.test(email)) errors.email = 'That email doesn\'t look valid.';
    if (!password || password.length < 8) errors.password = 'Password needs at least 8 characters.';
    if (!org || !org.trim()) errors.org = 'Enter your organization name.';
    if (!role) errors.role = 'Choose a role.';
    return errors;
  },

  validateLogin({ email, password }) {
    const errors = {};
    if (!email || !email.trim()) errors.email = 'Enter your email address.';
    else if (!this.EMAIL_RE.test(email)) errors.email = 'That email doesn\'t look valid.';
    if (!password) errors.password = 'Enter your password.';
    return errors;
  },

  async signup({ name, email, password, org, role }) {
    const errors = this.validateSignup({ name, email, password, org, role });
    if (Object.keys(errors).length) return { ok: false, errors };
    try {
      await Api.post('/auth/register', {
        name: name.trim(),
        email: email.trim(),
        password,
        organization: org.trim(),
        jobTitle: role
      });
      await DB.initialize();
      return { ok: true, user: DB.currentUser() };
    } catch (error) {
      return { ok: false, errors: this.formErrors(error) };
    }
  },

  async login({ email, password }) {
    const errors = this.validateLogin({ email, password });
    if (Object.keys(errors).length) return { ok: false, errors };
    try {
      await Api.post('/auth/login', { email: email.trim(), password });
      await DB.initialize();
      return { ok: true, user: DB.currentUser() };
    } catch (error) {
      return { ok: false, errors: this.formErrors(error) };
    }
  },

  // formErrors(error) {
  //   if (error.status === 401 || error.code === 'INVALID_CREDENTIALS') return { form: 'Email or password is incorrect.' };
  //   if (error.status === 409 || error.code === 'EMAIL_IN_USE') return { email: 'An account with this email already exists.' };
  //   if (Array.isArray(error.details) && error.details.length) {
  //     const fieldMap = { name: 'name', email: 'email', password: 'password', organization: 'org', jobTitle: 'role' };
  //     return Object.fromEntries(error.details.map(item => [fieldMap[item.field] || 'form', item.message]));
  //   }
  //   return { form: error.message || 'Unable to reach the Karyon service. Please try again.' };
  // },

  async restoreSession() {
    try {
      await Api.get('/auth/me');
      await DB.initialize();
      return DB.currentUser();
    } catch (error) {
      if (error.status === 401) {
        DB.clearSession();
        return null;
      }
      throw error;
    }
  },

  async logout() {
    await Api.post('/auth/logout');
    DB.clearSession();
  },

  isAuthed() {
    return !!DB.currentUser();
  },

  async requireAuth() {
    if (this.isAuthed()) return true;
    const user = await this.restoreSession();
    if (!user) {
      window.location.href = 'index.html?auth=required';
      return false;
    }
    return true;
  }
};
