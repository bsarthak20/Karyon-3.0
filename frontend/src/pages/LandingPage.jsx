import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import HeroCanvas from '../components/landing/HeroCanvas.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';

// const featureCards = [
 // ['01', 'Projects', 'Scope work with descriptions, timelines, ownership, and a defined team.'],
  // ['02', 'Teams', 'Keep structure clear with accountable roles and shared visibility.'],
  // ['03', 'Tasks', 'Track priorities, deadlines, status and handoff in a single source of truth.'],
  // ['04', 'Kanban', 'Move work across clear execution stages without losing context.'],
  // ['05', 'Sprints', 'Bundle effort into focused delivery cycles with visible progress.'],
  // ['06', 'Collaboration', 'Keep discussion, decisions and follow-up connected to the actual work.'],
  // ['07', 'Notifications', 'Surface assignment changes, comments and deadlines before they slip.'],
  // ['08', 'Files', 'Attach deliverables and docs to the project or task that depends on them.'],
  // ['09', 'Analytics', 'Turn project movement into operational clarity for teams and leaders.']
// ];

// function AuthModal({ mode, onClose, onSwitch }) {
//   const { login, signup } = useAuth();
//   const navigate = useNavigate();
//   const [values, setValues] = useState({ name: '', email: '', password: '', org: '', role: '' });
//   const [errors, setErrors] = useState({});
//   const [banner, setBanner] = useState('');

  const update = event => setValues(current => ({ ...current, [event.target.name]: event.target.value }));

  const submit = async event => {
    event.preventDefault();
    setErrors({});
    setBanner('');
    const nextErrors = {};
    if (mode === 'signup' && !values.name.trim()) nextErrors.name = 'Enter your full name.';
    if (!values.email.trim()) nextErrors.email = 'Enter an email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) nextErrors.email = "That email doesn't look valid.";
    if (!values.password) nextErrors.password = 'Enter your password.';
    else if (mode === 'signup' && values.password.length < 8) nextErrors.password = 'Password needs at least 8 characters.';
    if (mode === 'signup' && !values.org.trim()) nextErrors.org = 'Enter your organization name.';
    if (mode === 'signup' && !values.role) nextErrors.role = 'Choose a role.';
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }
    try {
      if (mode === 'login') await login(values);
      else await signup(values);
      navigate(mode === 'signup' ? '/dashboard?welcome=1' : '/dashboard');
    } catch (error) {
      if (error.status === 401) setBanner('Email or password is incorrect.');
      else if (error.status === 409) setErrors({ email: 'An account with this email already exists.' });
      else if (Array.isArray(error.details) && error.details.length) {
        const fieldMap = { name: 'name', email: 'email', password: 'password', organization: 'org', jobTitle: 'role' };
        setErrors(Object.fromEntries(error.details.map(item => [fieldMap[item.field] || 'form', item.message])));
      } else setBanner(error.message || 'Unable to reach the Karyon service. Please try again.');
    }
  };

  return (
    <div className="modal-overlay open" role="presentation" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={`${mode}-title`}>
        <div className="modal-head">
          <h3 id={`${mode}-title`}>{mode === 'login' ? 'Log In' : 'Create Account'}</h3>
          <button className="modal-close" type="button" aria-label={`Close ${mode} modal`} onClick={onClose}>×</button>
        </div>
        {banner && <div className="form-error-banner">{banner}</div>}
        <form id={`${mode}-form`} onSubmit={submit} noValidate>
          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="signup-name">Full name</label>
              <input id="signup-name" name="name" type="text" autoComplete="name" value={values.name} onChange={update} />
              <div className="field-error">{errors.name}</div>
            </div>
          )}
          <div className="field">
            <label htmlFor={`${mode}-email`}>Email</label>
            <input id={`${mode}-email`} name="email" type="email" autoComplete="email" value={values.email} onChange={update} />
            <div className="field-error">{errors.email}</div>
          </div>
          <div className="field">
            <label htmlFor={`${mode}-password`}>Password</label>
            <input id={`${mode}-password`} name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={values.password} onChange={update} />
            <div className="field-error">{errors.password}</div>
          </div>
          {mode === 'signup' && (
            <>
              <div className="field">
                <label htmlFor="signup-org">Organization</label>
                <input id="signup-org" name="org" type="text" placeholder="e.g. Northlight Studio" value={values.org} onChange={update} />
                <div className="field-error">{errors.org}</div>
              </div>
              <div className="field">
                <label htmlFor="signup-role">Role</label>
                <select id="signup-role" name="role" value={values.role} onChange={update}>
                  <option value="">Choose a role</option>
                  <option value="Project Manager">Project Manager</option>
                  <option value="Developer">Developer</option>
                  <option value="QA">QA</option>
                </select>
                <div className="field-error">{errors.role}</div>
              </div>
            </>
          )}
          <button type="submit" className="btn btn-solid btn-block">{mode === 'login' ? 'Log In' : 'Create Account'}</button>
        </form>
        <div className="modal-switch">
          {mode === 'login' ? 'No account yet?' : 'Already have an account?'}{' '}
          <a href="#" onClick={event => { event.preventDefault(); onSwitch(); }}>
            {mode === 'login' ? 'Get started' : 'Log in'}
          </a>
        </div>
        {mode === 'login' && <div className="modal-hint">Development demo account is available after running the optional database seed command.</div>}
      </div>
    </div>
  );
}

export default function LandingPage() {
  const [searchParams] = useSearchParams();
  const [modal, setModal] = useState(() => searchParams.get('auth') === 'required' ? 'login' : null);
  const [projects, setProjects] = useState(0);
  const [tasks, setTasks] = useState(0);
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    api.get('/public/stats').then(stats => {
      setProjects(stats.projects);
      setTasks(stats.tasks);
    }).catch(() => {
      setProjects(0);
      setTasks(0);
    });
  }, []);

  useEffect(() => {
    const revealItems = document.querySelectorAll('.reveal:not(.in-view)');
    if (!('IntersectionObserver' in window)) {
      revealItems.forEach(item => item.classList.add('in-view'));
      return undefined;
    }
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in-view');
        observer.unobserve(entry.target);
      }
    }), { threshold: 0.16 });
    revealItems.forEach(item => observer.observe(item));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onScroll = () => document.querySelector('.navbar')?.classList.toggle('scrolled', window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKey = event => event.key === 'Escape' && setModal(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const archive = () => {
    if (user) navigate('/dashboard/projects');
    else setModal('login');
  };

  return (
    <div>
      <nav className="navbar" aria-label="Main navigation">
        <div className="container nav-inner">
          <a className="brand" href="/" aria-label="Kāryon home">
            <img src="/Logo7.png" alt="Kāryon logo" className="brand-mark" />
            <span className="brand-sub">Project Labs</span>
          </a>
          <div className="nav-links" aria-label="Primary navigation links">
            <a href="#features">Features</a><a href="#workflow">Workflow</a><a href="#security">Control</a>
          </div>
          <div className="nav-actions">
            <button className="btn btn-ghost" type="button" onClick={() => setModal('login')}>Login</button>
            <button className="btn btn-solid" type="button" onClick={() => setModal('signup')}>Get Started</button>
          </div>
        </div>
      </nav>

      <main>
        <section className="hero" id="top" aria-label="Kāryon hero section">
          <HeroCanvas />
          <div className="hero-ghost-word" aria-hidden="true">KĀRYON</div>
          <div className="container hero-grid">
            <div className="hero-copy reveal in-view">
              <span className="eyebrow">Project Execution, Centralized</span>
              <h1 className="hero-title">One workspace for <span className="accent-word">every</span> moving part</h1>
              <p className="hero-sub">Kāryon brings projects, teams, tasks, sprints, files, and conversation into a single system of record — so work stops living in seven different tabs.</p>
              <div className="hero-cta">
                <button className="btn btn-solid" type="button" onClick={() => setModal('signup')}>Start Project</button>
                <button className="btn btn-outline" type="button" onClick={archive}>View Archive</button>
              </div>
            </div>
            <div className="hero-panel reveal in-view" aria-label="Kāryon workspace status">
              <span className="eyebrow">Workspace Status</span>
              <div className="hero-stat"><span>{projects}</span></div><div className="hero-stat-label">Active Projects</div>
              <div className="hero-divider" />
              <div className="hero-stat"><span>{tasks}</span><span className="accent-word">+</span></div><div className="hero-stat-label">Tasks Tracked</div>
              <div className="hero-divider" />
              <div className="hero-status-row"><span className="eyebrow muted"><span className="hero-status-dot" />Live Workspace</span><span className="eyebrow muted">Est. 2026</span></div>
            </div>
          </div>
        </section>

        <section className="section trust-section" id="inspiration"><div className="container trust-inner reveal"><span className="eyebrow">Work should move forward.</span><h2>Projects. People. Tasks. Execution.</h2><p>All connected in one workspace.</p></div></section>
        <section className="section problem-section"><div className="container"><div className="section-head reveal"><span className="eyebrow">The problem</span><h2>Stop managing work across disconnected tools.</h2><p>Projects, tasks, teams, files, communication and progress should not live across scattered tabs and disconnected systems.</p></div><div className="comparison-grid"><div className="comparison-panel comparison-panel-left reveal"><div className="panel-kicker">Without Kāryon</div><div className="spoke-list" aria-label="Disconnected systems">{['Projects','Tasks','Email','Files','Messages','Spreadsheets','Meetings'].map(item => <span key={item}>{item}</span>)}</div><div className="spoke-lines" aria-hidden="true" /></div><div className="comparison-panel comparison-panel-right reveal"><div className="panel-kicker">With Kāryon</div><div className="central-node"><div className="central-node-title">Kāryon</div><div className="workspace-grid">{['Projects','Tasks','Teams','Sprints','Files','Analytics','Collaboration','Notifications'].map(item => <span key={item}>{item}</span>)}</div></div></div></div></div></section>
        <section className="section product-preview-section" id="product-preview"><div className="container"><div className="section-head reveal"><span className="eyebrow">See Kāryon in action</span><h2>Everything your team needs to execute.</h2></div><div className="product-preview reveal" aria-label="Kāryon dashboard preview"><aside className="preview-sidebar"><div className="preview-brand"><span className="brand-mark small">K</span><span>Kāryon</span></div><nav className="preview-nav" aria-label="Dashboard menu preview"><a className="active" href="#product-preview">Dashboard</a><a href="#product-preview">Projects</a><a href="#product-preview">Tasks</a><a href="#product-preview">Sprints</a><a href="#product-preview">Teams</a><a href="#product-preview">Analytics</a></nav></aside><div className="preview-main"><header className="preview-header"><div><span className="eyebrow subtle">Portfolio</span><h3>Website Redesign</h3></div><span className="status-pill">Live</span></header><div className="preview-summary"><div><div className="project-progress-label">Progress</div><div className="project-progress-number">78% complete</div></div><div className="progress-bar"><span /></div></div><div className="stats-row"><div className="stat-box"><span className="stat-label">Tasks</span><strong>24</strong></div><div className="stat-box"><span className="stat-label">Completed</span><strong>18</strong></div><div className="stat-box"><span className="stat-label">Remaining</span><strong>6</strong></div></div><div className="kanban-board" aria-label="Kanban board preview">{[
          ['To Do','UX','Homepage wireframes','Due today',''],
          ['In Progress','UI','Design system refresh','4 team members','accent-card'],
          ['Code Review','Dev','Navigation update','2 comments',''],
          ['Testing','QA','Accessibility pass','1 blocker',''],
          ['Completed','Done','Content audit','Approved','done-card']
        ].map(([column, tag, title, meta, cls]) => <div className="kanban-column" key={column}><span className="column-label">{column}</span><div className={`task-card ${cls}`}><span className="task-tag">{tag}</span><strong>{title}</strong><small>{meta}</small></div></div>)}</div><div className="preview-bottom-row"><div className="team-panel"><div className="panel-title">Team</div><div className="avatar-row"><span className="team-avatar a1">A</span><span className="team-avatar a2">D</span><span className="team-avatar a3">P</span><span className="team-avatar a4">M</span></div></div><div className="chart-panel"><div className="panel-title">Sprint</div><svg viewBox="0 0 220 90" className="chart-svg" aria-label="Progress chart"><path d="M0 70 C 40 60, 60 52, 90 58 S 150 28, 220 18 L220 90 L0 90 Z" className="svg-fill" /><path d="M0 70 C 40 60, 60 52, 90 58 S 150 28, 220 18" className="svg-line" /></svg></div></div></div></div></div></section>

        <section className="section features-section" id="features"><div className="container"><div className="section-head reveal"><span className="eyebrow">Nine systems. One workspace.</span><h2>Everything that moves work.</h2><p>Every part of execution — from the first task to the final sprint report — lives in the same place, referencing the same data.</p></div><div className="feature-grid">{featureCards.map(([number, title, copy]) => <article className="feature-card reveal" key={title}><span className="fnum">{number}</span><h3>{title}</h3><p>{copy}</p></article>)}</div></div></section>
        <section className="section workflow-section" id="workflow"><div className="container"><div className="section-head reveal"><span className="eyebrow">Task lifecycle</span><h2>From idea to execution.</h2><p>Every task follows a visible lifecycle, so everyone knows what needs attention and what "done" means.</p></div><div className="workflow-rail reveal" aria-label="Task lifecycle"><div className="workflow-track" />{['To Do','In Progress','Code Review','Testing','Completed'].map((name, index) => <div className={`workflow-step${index === 0 ? ' active' : ''}`} key={name}><span className="wnum">{String(index + 1).padStart(2, '0')}</span><div className="wname">{name}</div></div>)}</div></div></section>

        <section className="section roles-section" id="roles"><div className="container"><div className="section-head reveal"><span className="eyebrow">One workspace. Every role.</span><h2>Built for the people driving execution.</h2></div><div className="roles-grid">{[
          ['pm-card','Project Manager',['Projects','Teams','Analytics','Sprints'],'Track project health, deadlines, workload and execution from one place.'],
          ['dev-card','Developer',['Tasks','Kanban','Sprints','Collaboration'],'Know what to build, what comes next and what needs attention.'],
          ['qa-card','QA',['Tasks','Testing','Files','Collaboration'],'Move work through review and testing without losing context.']
        ].map(([cls, role, items, copy]) => <article className={`role-card reveal ${cls}`} key={role}><span className="role-pill">{role}</span><h3>Track</h3><ul>{items.map(item => <li key={item}>{item}</li>)}</ul><p>{copy}</p></article>)}</div></div></section>

        <section className="section analytics-section" id="analytics"><div className="container"><div className="section-head reveal"><span className="eyebrow">Know what's moving.</span><h2>Know what's stuck.</h2><p>Kāryon turns project activity into a clear operational picture.</p></div><div className="analytics-shell reveal"><div className="analytics-topline">{[['Active Projects','12'],['Tasks','184'],['Completion','78%']].map(([label, value]) => <div className="metric-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div><div className="analytics-grid"><div className="analytics-panel chart-panel-large"><div className="panel-title-row"><span className="panel-title">Task Completion</span><span className="panel-metric">78%</span></div><svg viewBox="0 0 280 120" className="bars-svg" aria-label="Task completion chart"><g><rect x="20" y="52" width="24" height="48" rx="4"/><rect x="62" y="40" width="24" height="60" rx="4"/><rect x="104" y="30" width="24" height="70" rx="4"/><rect x="146" y="18" width="24" height="82" rx="4"/><rect x="188" y="26" width="24" height="74" rx="4"/><rect x="230" y="14" width="24" height="86" rx="4"/></g></svg></div><div className="analytics-panel chart-panel-small"><div className="panel-title-row"><span className="panel-title">Team Throughput</span><span className="panel-metric">+18%</span></div><svg viewBox="0 0 240 120" className="line-svg" aria-label="Team throughput chart"><path d="M0 95 C 30 82, 60 68, 90 70 S 150 48, 210 35"/><circle cx="210" cy="35" r="4"/></svg></div></div><div className="analytics-progress-panel"><div className="panel-title-row"><span className="panel-title">Project progress</span><span className="panel-metric">6/8 active</span></div><div className="project-bars"><div><span>Portal Refresh</span><i style={{ '--w': '82%' }}/></div><div><span>API Upgrade</span><i style={{ '--w': '71%' }}/></div><div><span>QA Sweep</span><i style={{ '--w': '64%' }}/></div></div></div><p className="analytics-caption">Execution visibility without the spreadsheet.</p></div></div></section>

        <section className="section security-section" id="security"><div className="container narrow-layout reveal"><div className="section-head reveal"><span className="eyebrow">Security &amp; control</span><h2>Your workspace. Your data. Your control.</h2></div><div className="security-list">{['Secure authentication','Role-based access','Project-level organization','Centralized workspace data','Controlled collaboration'].map(item => <span key={item}>✓ {item}</span>)}</div></div></section>
        <section className="section philosophy-section" id="philosophy"><div className="container philosophy-inner reveal"><div className="karyon-word">KĀRYON</div><p className="philosophy-line">Work should move forward.</p><p className="philosophy-line muted">Not sideways.<br />Not between seven different tools.<br />Not buried inside conversations.</p><p className="philosophy-callout">Forward.</p><p className="philosophy-text">Kāryon is built around one idea: execution should be visible.</p></div></section>
        <section className="section final-cta-section" id="final-cta"><div className="container final-cta reveal"><span className="eyebrow">Ready to execute?</span><h2>Bring your entire workflow into one workspace.</h2><p>Projects, teams, tasks, communication and execution — connected through Kāryon.</p><div className="final-cta-actions"><button className="btn btn-solid" type="button" onClick={() => setModal('signup')}>Get Started</button><a className="btn btn-outline" href="#workflow">Explore Workflow</a></div><p className="final-support">No scattered tasks.<br />No lost context.<br />No seven-tab workflow.</p></div></section>
      </main>

      <footer className="site-footer"><div className="container"><div className="footer-main"><div className="footer-brand"><a href="/" className="footer-logo" aria-label="Kāryon home"><img src="/Logo7.png" alt="Kāryon logo" /></a><p className="footer-tagline">One workspace for projects, teams, tasks, and everything in between.</p><div className="footer-status"><span className="footer-status-dot" /><span>Platform operational</span></div></div>{[
        ['Product',['Features','Workflow','Projects','Tasks','Kanban','Analytics']],
        ['Platform',['How Kāryon Works','Teams','Collaboration','Notifications','Files','Sprints']],
        ['Resources',['Documentation','Help Center','Getting Started','Release Notes','Contact Support']],
        ['Company',['About Kāryon','Our Vision','Careers','Contact']]
      ].map(([title, items]) => <div className="footer-column" key={title}><h4>{title}</h4>{items.map(item => <a href="#features" key={item}>{item}</a>)}</div>)}</div><div className="footer-cta"><div><span className="eyebrow">Ready to execute?</span><h3>Bring your entire workflow into one workspace.</h3></div><button className="btn btn-solid" type="button" onClick={() => setModal('signup')}>Get Started</button></div><div className="footer-bottom"><div className="footer-copyright"><span>© 2026 Kāryon Project Labs.</span><span>Built for execution.</span></div><div className="footer-legal"><a href="#security">Privacy</a><a href="#features">Terms</a><a href="#security">Security</a><a href="#workflow">Status</a></div></div></div></footer>

      {modal && <AuthModal mode={modal} onClose={() => setModal(null)} onSwitch={() => setModal(modal === 'login' ? 'signup' : 'login')} />}
    </div>
  );
}
