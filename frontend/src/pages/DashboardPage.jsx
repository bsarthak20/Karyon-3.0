import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useWorkspace } from '../context/WorkspaceContext.jsx';
import { api } from '../services/api.js';

const STATUSES = ['To Do', 'In Progress', 'Code Review', 'Testing', 'Completed'];

function initials(name = '') {
  return name.split(' ').map(part => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
}

function highlightedText(text = '', query = '') {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return text;
  const expression = new RegExp(`(${terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  return text.split(expression).map((part, index) =>
    terms.some(term => part.toLowerCase() === term.toLowerCase())
      ? <mark className="search-match" key={`${part}-${index}`}>{part}</mark>
      : part
  );
}

function Modal({ title, children, onClose, wide = false }) {
  return (
    <div className="modal-overlay open" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <div className={`modal${wide ? ' modal-lg' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head"><h3>{title}</h3><button className="modal-close" type="button" aria-label="Close modal" onClick={onClose}>×</button></div>
        {children}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const workspace = useWorkspace();
  const { hydrate } = workspace;
  const [modal, setModal] = useState(null);
  const [activeTab, setActiveTab] = useState('board');
  const [filters, setFilters] = useState({ assignee: '', priority: '', category: '' });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState(null);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchResults, setSearchResults] = useState({ projects: [], tasks: [], members: [], comments: [] });
  const [searchHasMore, setSearchHasMore] = useState({});
  const [loadingMore, setLoadingMore] = useState({});
  const [selectedSearchIndex, setSelectedSearchIndex] = useState(-1);
  const [selectedMember, setSelectedMember] = useState(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState('');
  const [error, setError] = useState('');
  const [organizationMembers, setOrganizationMembers] = useState([]);
  const [leaveOrganizationId, setLeaveOrganizationId] = useState('');
  const [teamInvitations, setTeamInvitations] = useState([]);
  const [revokeInvitationId, setRevokeInvitationId] = useState('');
  const searchBoxRef = useRef(null);
  const searchRequestId = useRef(0);

  useEffect(() => {
    if (user) hydrate().catch(actionError => setError(actionError.message));
  }, [user, hydrate]);

  useEffect(() => {
    const onExpired = () => navigate('/?auth=required');
    window.addEventListener('karyon:session-expired', onExpired);
    return () => window.removeEventListener('karyon:session-expired', onExpired);
  }, [navigate]);

  useEffect(() => {
    const onKey = event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        const target = event.target;
        const editingOtherField = target instanceof HTMLElement &&
          target !== searchBoxRef.current?.querySelector('input') &&
          (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
        if (editingOtherField) return;
        event.preventDefault();
        setSearchOpen(current => {
          if (current) {
            searchBoxRef.current?.querySelector('input')?.blur();
            return false;
          }
          window.setTimeout(() => searchBoxRef.current?.querySelector('input')?.focus(), 0);
          return true;
        });
        return;
      }
      if (event.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
          setSelectedSearchIndex(-1);
        } else {
          setModal(null);
          setSelectedMember(null);
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [searchOpen]);

  useEffect(() => {
    const onPointerDown = event => {
      if (!searchBoxRef.current?.contains(event.target)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    const query = search.trim();
    const requestId = ++searchRequestId.current;
    if (!searchOpen || !query) {
      setSearchResults({ projects: [], tasks: [], members: [], comments: [] });
      setSearchHasMore({});
      setLoadingMore({});
      setSearchLoading(false);
      setSearchError('');
      setSelectedSearchIndex(-1);
      return undefined;
    }

    setSearchLoading(true);
    setSearchError('');
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, limit: '5' });
        const data = await api.get(`/search?${params}`);
        if (requestId !== searchRequestId.current) return;
        setSearchResults(data.results);
        setSearchHasMore(data.hasMore);
      } catch (actionError) {
        if (requestId === searchRequestId.current) setSearchError(actionError.message);
      } finally {
        if (requestId === searchRequestId.current) setSearchLoading(false);
      }
    }, 275);
    return () => window.clearTimeout(timer);
  }, [search, searchOpen]);

  useEffect(() => {
    if (modal !== 'task' || !highlightedCommentId) return;
    document.getElementById(`comment-${highlightedCommentId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [modal, highlightedCommentId, activeTaskId]);

  useEffect(() => {
    const organization = workspace.organizations.find(item => item.id === leaveOrganizationId);
    if (modal !== 'leave-organization' || !organization) return;
    api.get(`/organizations/${encodeURIComponent(organization.id)}/members`)
      .then(setOrganizationMembers)
      .catch(actionError => setError(actionError.message));
  }, [modal, leaveOrganizationId, workspace.organizations]);

  const myProjects = useMemo(() => {
    if (!workspace.projects || !user) return [];
    return workspace.projects.filter(project => project.ownerId === user.id || project.members?.some(member => member.userId === user.id));
  }, [workspace.projects, user]);

  const currentProject = workspace.projects.find(project => project.id === projectId) || null;
  const projectTasks = workspace.tasks.filter(task => task.projectId === projectId);
  const projectMembers = currentProject?.members || [];
  const memberUsers = projectMembers.map(member => workspace.users.find(item => item.id === member.userId)).filter(Boolean);
  const currentProjectMember = projectMembers.find(member => member.userId === user?.id);
  const currentOrganization = workspace.organizations.find(item => item.id === currentProject?.orgId);
  const canManageProject = Boolean(currentProject && (
    currentProject.ownerId === user?.id ||
    currentProjectMember?.role === 'Project Manager' ||
    ['Owner', 'Admin'].includes(currentOrganization?.role)
  ));
  useEffect(() => {
    if (modal !== 'team' || !projectId || !canManageProject) return;
    api.get(`/projects/${encodeURIComponent(projectId)}/invitations`)
      .then(setTeamInvitations)
      .catch(actionError => setError(actionError.message));
  }, [modal, projectId, canManageProject]);
  const selectedOrganization = workspace.organizations.find(item => item.id === leaveOrganizationId);
  const managedOrganizationProjects = workspace.projects.filter(project =>
    project.orgId === leaveOrganizationId &&
    (project.ownerId === user?.id || project.members?.some(member => member.userId === user?.id && member.role === 'Project Manager'))
  );
  const unreadCount = workspace.notifications.filter(notification => !notification.read).length;

  const perform = async (action) => {
    setError('');
    try {
      const result = await workspace.mutate(action);
      return result ?? true;
    } catch (actionError) {
      setError(actionError.message);
      return null;
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const searchableResults = ['projects', 'tasks', 'members', 'comments']
    .flatMap(type => searchResults[type].map(result => ({ type, result })));

  const selectSearchResult = ({ type, result }) => {
    setSearchOpen(false);
    setSelectedSearchIndex(-1);
    if (type === 'projects') {
      navigate(`/dashboard/projects/${result.id}`);
    } else if (type === 'tasks' || type === 'comments') {
      setActiveTaskId(type === 'tasks' ? result.id : result.taskId);
      setHighlightedCommentId(type === 'comments' ? result.id : '');
      navigate(`/dashboard/projects/${result.projectId}`);
      setModal('task');
    } else {
      setSelectedMember(result);
    }
  };

  const handleSearchKeyDown = event => {
    if (event.key === 'Escape') {
      setSearchOpen(false);
      setSelectedSearchIndex(-1);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!searchableResults.length) return;
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      setSelectedSearchIndex(current => current < 0
        ? (direction === 1 ? 0 : searchableResults.length - 1)
        : (current + direction + searchableResults.length) % searchableResults.length);
    } else if (event.key === 'Enter' && searchableResults.length) {
      event.preventDefault();
      selectSearchResult(searchableResults[selectedSearchIndex] || searchableResults[0]);
    }
  };

  const loadMoreSearchResults = async type => {
    const query = search.trim();
    const requestId = searchRequestId.current;
    setLoadingMore(current => ({ ...current, [type]: true }));
    try {
      const params = new URLSearchParams({
        q: query,
        type,
        limit: '5',
        offset: String(searchResults[type].length)
      });
      const data = await api.get(`/search?${params}`);
      if (requestId !== searchRequestId.current) return;
      setSearchResults(current => ({ ...current, [type]: [...current[type], ...data.results[type]] }));
      setSearchHasMore(current => ({ ...current, [type]: data.hasMore[type] }));
    } catch (actionError) {
      if (requestId === searchRequestId.current) setSearchError(actionError.message);
    } finally {
      if (requestId === searchRequestId.current) {
        setLoadingMore(current => ({ ...current, [type]: false }));
      }
    }
  };

  const renderSearchResult = (type, result, index) => {
    let title;
    let detail;
    if (type === 'projects') {
      title = result.name;
      detail = result.description || 'Project';
    } else if (type === 'tasks') {
      title = result.title;
      detail = `${result.projectName} · ${result.status} · ${result.priority}`;
    } else if (type === 'members') {
      title = result.name;
      const contexts = [...result.organizations, ...(result.projects || [])];
      detail = `${result.email}${contexts.length ? ` · ${contexts.join(', ')}` : ''}`;
    } else {
      title = result.taskTitle;
      detail = `${result.projectName} · ${result.excerpt}`;
    }

    return (
      <button
        className={`search-result${selectedSearchIndex === index ? ' selected' : ''}`}
        id={`global-search-result-${index}`}
        key={`${type}-${result.id}`}
        role="option"
        aria-selected={selectedSearchIndex === index}
        onMouseDown={event => event.preventDefault()}
        onMouseEnter={() => setSelectedSearchIndex(index)}
        onClick={() => selectSearchResult({ type, result })}
      >
        <span className="search-result-icon" aria-hidden="true">{({ projects: '◆', tasks: '▤', members: '◉', comments: '↳' })[type]}</span>
        <span className="search-result-copy">
          <strong>{highlightedText(title, search)}</strong>
          <span>{highlightedText(detail, search)}</span>
        </span>
        {type === 'tasks' && <span className={`search-priority priority-${result.priority?.toLowerCase()}`}>{result.priority}</span>}
      </button>
    );
  };

  const renderSearchPanel = () => {
    if (!searchOpen) return null;
    const categoryLabels = { projects: 'Projects', tasks: 'Tasks', members: 'Members', comments: 'Comments' };
    let resultIndex = 0;
    return (
      <div className="global-search-panel" id="global-search-results" role="listbox" aria-label="Global search results">
        <div className="search-panel-hint"><span>Search across your workspace</span><span><kbd>↑</kbd><kbd>↓</kbd> navigate <kbd>↵</kbd> open <kbd>Esc</kbd> close</span></div>
        {searchLoading && <div className="search-panel-state">Searching workspace…</div>}
        {searchError && <div className="search-panel-state search-panel-error" role="alert">{searchError}</div>}
        {!searchLoading && !searchError && search.trim() && !searchableResults.length && <div className="search-panel-state">No results found for “{search.trim()}”.</div>}
        {!search.trim() && <div className="search-panel-state">Type to search projects, tasks, members and comments.</div>}
        {['projects', 'tasks', 'members', 'comments'].map(type => searchResults[type].length > 0 && (
          <section className="search-result-group" key={type}>
            <h3>{categoryLabels[type]}</h3>
            {searchResults[type].map(result => renderSearchResult(type, result, resultIndex++))}
            {searchHasMore[type] && <button className="search-more" onMouseDown={event => event.preventDefault()} onClick={() => loadMoreSearchResults(type)} disabled={loadingMore[type]}>{loadingMore[type] ? 'Loading…' : `See more ${categoryLabels[type].toLowerCase()}`}</button>}
          </section>
        ))}
      </div>
    );
  };

  const moveTask = async (taskId, status) => {
    await perform(() => api.patch(`/tasks/${encodeURIComponent(taskId)}/status`, { status }));
  };

  const createProject = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const organization = workspace.organizations[0];
    if (!organization) return setError('You need an organization before creating a project.');
    await perform(() => api.post(`/organizations/${encodeURIComponent(organization.id)}/projects`, {
      name: form.get('name'), description: form.get('description'), startDate: form.get('startDate'), deadline: form.get('deadline'), visibility: form.get('visibility')
    }));
    setModal(null);
  };

  const createTask = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await perform(() => api.post(`/projects/${encodeURIComponent(projectId)}/tasks`, {
      title: form.get('title'), description: form.get('description'), category: form.get('category'), priority: form.get('priority'),
      assigneeId: form.get('assigneeId') || '', deadline: form.get('deadline') || ''
    }));
    setModal(null);
  };

  const createSprint = async event => {
    event.preventEvent?.();
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const taskIds = form.getAll('taskIds');
    await perform(() => api.post(`/projects/${encodeURIComponent(projectId)}/sprints`, {
      name: form.get('name'), startDate: form.get('startDate') || null, endDate: form.get('endDate') || null, taskIds
    }));
    setModal(null);
  };

  const addMember = async event => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const invitation = await perform(() => api.post(`/projects/${encodeURIComponent(projectId)}/invitations`, { email: form.get('email'), role: form.get('role') }));
    if (invitation && invitation !== true) {
      setTeamInvitations(current => [invitation, ...current.filter(item => item.id !== invitation.id)]);
      formElement.reset();
    }
  };

  const removeMember = async memberId => {
    await perform(() => api.delete(`/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(memberId)}`));
  };

  const acceptProjectInvitation = invitationId => perform(() => api.post(`/invitations/${encodeURIComponent(invitationId)}/accept`, {}));
  const declineProjectInvitation = invitationId => perform(() => api.post(`/invitations/${encodeURIComponent(invitationId)}/decline`, {}));
  const cancelProjectInvitation = async invitationId => {
    const invitation = await perform(() => api.delete(`/invitations/${encodeURIComponent(invitationId)}`));
    if (invitation && invitation !== true) {
      setTeamInvitations(current => current.map(item => item.id === invitationId ? invitation : item));
      setRevokeInvitationId('');
      setModal('team');
    }
  };

  const submitRevokeInvitation = event => {
    event.preventDefault();
    if (revokeInvitationId) cancelProjectInvitation(revokeInvitationId);
  };

  const submitProjectLeave = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const managerId = form.get('managerId');
    const result = await perform(() => api.post(`/projects/${encodeURIComponent(projectId)}/leave`, managerId ? { managerId } : {}));
    if (result !== null) {
      setModal(null);
      navigate('/dashboard');
    }
  };

  const submitProjectManagerTransfer = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await perform(() => api.post(`/projects/${encodeURIComponent(projectId)}/transfer-manager`, { managerId: form.get('managerId') }));
    if (result !== null) setModal(null);
  };

  const submitOrganizationLeave = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const projectTransfers = managedOrganizationProjects.map(project => ({
      projectId: project.id,
      managerId: form.get(`manager-${project.id}`)
    }));
    const organization = selectedOrganization;
    const currentOrganizationMember = organizationMembers.find(item => item.user.id === user?.id);
    const body = { projectTransfers };
    if (currentOrganizationMember?.role === 'Owner') body.ownerTransferUserId = form.get('ownerTransferUserId');
    if (currentOrganizationMember?.role === 'Admin' && organizationMembers.filter(item => item.role === 'Admin').length === 1) {
      body.adminTransferUserId = form.get('adminTransferUserId');
    }
    const result = await perform(() => api.post(`/organizations/${encodeURIComponent(organization.id)}/leave`, body));
    if (result !== null) {
      setModal(null);
      navigate('/dashboard');
    }
  };

  const uploadFile = async event => {
    event.preventDefault();
    const input = event.currentTarget.elements.file;
    if (!input.files?.[0]) return setError('Choose a file.');
    await perform(() => api.upload(`/projects/${encodeURIComponent(projectId)}/files`, input.files[0]));
    setModal(null);
  };

  const activeTask = workspace.tasks.find(task => task.id === activeTaskId) || null;
  const comments = workspace.comments.filter(comment => comment.taskId === activeTaskId);

  const postComment = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await perform(() => api.post(`/tasks/${encodeURIComponent(activeTaskId)}/comments`, { content: form.get('content') }));
  };

  const markAllRead = async () => {
    await perform(() => api.patch('/notifications/read-all', {}));
  };

  const sprintTransition = async (sprintId, action) => {
    await perform(() => api.post(`/sprints/${encodeURIComponent(sprintId)}/${action}`, {}));
  };

  const renderOverview = () => {
    const tasks = workspace.tasks.filter(task => myProjects.some(project => project.id === task.projectId));
    const completed = tasks.filter(task => task.status === 'Completed').length;
    const active = tasks.filter(task => task.status !== 'Completed').length;
    const pct = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
    return (
      <section className="view" id="view-overview">
        {workspace.pendingInvitations.length > 0 && <section className="panel mt-24"><div className="panel-head"><h3>Organization invitations</h3></div><div>{workspace.pendingInvitations.map(invitation => <div className="deadline-row" key={invitation.organizationId}><div><div className="dtitle">{invitation.organizationName}</div><div className="dmeta">Pending organization invitation</div></div><button className="btn btn-outline btn-sm" onClick={() => perform(() => api.post(`/organizations/${invitation.organizationId}/invitations/accept`, {}))}>Accept</button></div>)}</div></section>}
        {workspace.projectInvitations.length > 0 && <section className="panel mt-24"><div className="panel-head"><h3>Project invitations</h3></div><div>{workspace.projectInvitations.map(invitation => <div className="deadline-row" key={invitation.id}><div><div className="dtitle">{invitation.projectName}</div>{invitation.projectDescription && <div className="dmeta">{invitation.projectDescription}</div>}<div className="dmeta">From {invitation.inviterName || 'Project manager'} · {invitation.role} · {invitation.createdAt ? new Date(invitation.createdAt).toLocaleDateString() : ''}</div><div className="dmeta">Status: {invitation.status}</div></div>{invitation.status === 'pending' && invitation.recipientId === user?.id && <div style={{ display: 'flex', gap: 8 }}><button className="btn btn-accent btn-sm" onClick={() => acceptProjectInvitation(invitation.id)}>Accept</button><button className="btn btn-outline btn-sm" onClick={() => declineProjectInvitation(invitation.id)}>Decline</button></div>}</div>)}</div></section>}
        {workspace.organizations.length > 0 && <section className="panel mt-24"><div className="panel-head"><h3>Organization membership</h3></div>{workspace.organizations.map(organization => <div className="deadline-row" key={organization.id}><div><div className="dtitle">{organization.name}</div><div className="dmeta">{organization.role}</div></div><button className="btn btn-outline btn-sm" onClick={() => { setOrganizationMembers([]); setLeaveOrganizationId(organization.id); setModal('leave-organization'); }}>Leave organization</button></div>)}</section>}
        <div className="stat-grid"><div className="stat-card"><span className="eyebrow">Total Projects</span><div className="stat-num">{myProjects.length}</div></div><div className="stat-card"><span className="eyebrow">Active Tasks</span><div className="stat-num">{active}</div></div><div className="stat-card"><span className="eyebrow">Completed Tasks</span><div className="stat-num up">{completed}</div></div><div className="stat-card"><span className="eyebrow">Overdue Tasks</span><div className="stat-num">{tasks.filter(task => task.status !== 'Completed' && task.deadline && new Date(task.deadline) < new Date()).length}</div></div></div>
        <div className="two-col"><div className="panel"><div className="panel-head"><h3>Overall Progress</h3><span className="eyebrow muted">{pct}%</span></div><div className="panel-body" style={{ padding: 22 }}><div className="progress-track"><div className="progress-fill" style={{ width: `${pct}%` }} /></div></div></div><div className="panel"><div className="panel-head"><h3>Upcoming Deadlines</h3></div><div>{tasks.filter(task => task.status !== 'Completed' && task.deadline).sort((a, b) => new Date(a.deadline) - new Date(b.deadline)).slice(0, 6).map(task => <div className="deadline-row" key={task.id}><div><div className="dtitle">{task.title}</div><div className="dmeta">{workspace.projects.find(project => project.id === task.projectId)?.name}</div></div><span className="pill">{task.deadline}</span></div>)}</div></div></div>
        <div className="panel mt-24"><div className="panel-head"><h3>Recent Activity</h3></div><div className="activity-feed">{workspace.activity.length ? workspace.activity.slice(0, 10).map(item => <div className="activity-row" key={item.id}><div className="activity-dot" /><div className="activity-text"><b>{item.userName}</b> {item.text}</div><div className="activity-time">{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}</div></div>) : <div className="empty-state">No activity yet.</div>}</div></div>
      </section>
    );
  };

  const renderProjects = () => (
    <section className="view" id="view-projects">
      <div className="project-grid">{myProjects.length ? myProjects.map(project => {
        const tasks = workspace.tasks.filter(task => task.projectId === project.id);
        const completed = tasks.filter(task => task.status === 'Completed').length;
        const pct = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
        return <article className="project-card" key={project.id} onClick={() => navigate(`/dashboard/projects/${project.id}`)}><div className="pc-head"><span className="status-pill">{project.visibility || 'Team'}</span></div><h4>{project.name}</h4><p>{project.description || 'No description yet.'}</p><div className="pmeta"><span>{tasks.length} tasks · {pct}% done</span><span>{project.deadline || '—'}</span></div></article>;
      }) : <div className="empty-state" style={{ gridColumn: '1/-1' }}>No projects yet. Start one to see it here.<br /><button className="btn btn-accent btn-sm" onClick={() => setModal('project')}>+ New Project</button></div>}</div>
    </section>
  );

  const boardTasks = projectTasks.filter(task => (!filters.assignee || task.assigneeId === filters.assignee) && (!filters.priority || task.priority === filters.priority) && (!filters.category || task.category === filters.category));

  const renderProject = () => {
    if (!currentProject) return <section className="view"><div className="empty-state">Project not found or not accessible.</div></section>;
    return (
      <section className="view" id="view-project">
        <div className="flex-between mb-16"><div><span className="eyebrow">{currentProject.organizationName || 'Project'}</span><h1 style={{ fontSize: 24, textTransform: 'none', fontFamily: 'Inter', fontWeight: 700, marginTop: 4 }}>{currentProject.name}</h1></div><div style={{ display: 'flex', gap: 10 }}><button className="btn btn-outline btn-sm" onClick={() => setModal('team')}>Manage Team</button><button className="btn btn-outline btn-sm" onClick={() => setModal('file')}>Upload File</button><button className="btn btn-accent btn-sm" onClick={() => setModal('task-create')}>+ New Task</button></div></div>
        <div className="tabs">{['board','sprints','files','activity','analytics'].map(tab => <button className={`tab-btn${activeTab === tab ? ' active' : ''}`} key={tab} onClick={() => setActiveTab(tab)}>{tab[0].toUpperCase() + tab.slice(1)}</button>)}</div>
        {activeTab === 'board' && <div className="pd-tab-panel"><div className="board-toolbar"><select value={filters.assignee} onChange={event => setFilters(current => ({ ...current, assignee: event.target.value }))}><option value="">All assignees</option>{memberUsers.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}</select><select value={filters.priority} onChange={event => setFilters(current => ({ ...current, priority: event.target.value }))}><option value="">All priorities</option><option>Low</option><option>Medium</option><option>High</option></select><select value={filters.category} onChange={event => setFilters(current => ({ ...current, category: event.target.value }))}><option value="">All categories</option>{[...new Set(projectTasks.map(task => task.category).filter(Boolean))].map(category => <option key={category}>{category}</option>)}</select></div><div className="kanban-board">{STATUSES.map(status => { const tasks = boardTasks.filter(task => task.status === status); return <div className="kanban-column" key={status} onDragOver={event => event.preventDefault()} onDrop={event => moveTask(event.dataTransfer.getData('text/plain'), status)}><div className="kanban-col-head"><span className="colname">{status}</span><span className="colcount">{tasks.length}</span></div><div className="kanban-col-body">{tasks.map(task => { const assignee = workspace.users.find(item => item.id === task.assigneeId); return <article className="task-card" draggable key={task.id} onDragStart={event => event.dataTransfer.setData('text/plain', task.id)} onClick={() => { setActiveTaskId(task.id); setModal('task'); }}><span className="tcat">{task.category}</span><div className="ttitle">{task.title}</div><div className="task-meta"><span className={`pill pill-${task.priority?.toLowerCase()}`}>{task.priority}</span><div className="avatar" role="img" title={assignee?.name || 'Unassigned'} aria-label={assignee?.name || 'Unassigned'} style={{ width: 24, height: 24, fontSize: 10 }}>{assignee ? initials(assignee.name) : '?'}</div></div></article>; })}</div></div>; })}</div></div>}
        {activeTab === 'sprints' && <div className="pd-tab-panel"><div className="flex-between mb-16"><span className="eyebrow muted">Sprint Planning</span><button className="btn btn-outline btn-sm" onClick={() => setModal('sprint')}>+ New Sprint</button></div><div>{workspace.sprints.filter(sprint => sprint.projectId === projectId).map(sprint => { const tasks = workspace.tasks.filter(task => sprint.taskIds?.includes(task.id)); const completed = tasks.filter(task => task.status === 'Completed').length; const pct = tasks.length ? Math.round(completed / tasks.length * 100) : 0; return <div className="sprint-card" key={sprint.id}><div className="sprint-head"><div><h4>{sprint.name}</h4><span className="sprint-dates">{sprint.startDate || '—'} → {sprint.endDate || '—'}</span></div><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="eyebrow">{pct}% complete</span>{sprint.status === 'planned' && <button className="btn btn-outline btn-sm" onClick={() => sprintTransition(sprint.id, 'start')}>Start</button>}{sprint.status === 'active' && <button className="btn btn-outline btn-sm" onClick={() => sprintTransition(sprint.id, 'complete')}>Complete</button>}<button className="btn btn-ghost btn-sm" onClick={() => perform(() => api.delete(`/sprints/${sprint.id}`))}>Delete</button></div></div><div className="progress-track"><div className="progress-fill" style={{ width: `${pct}%` }} /></div><div className="sprint-task-list">{tasks.length ? tasks.map(task => <div className="sprint-task-row" key={task.id}><span className="stitle">{task.title}</span><span className="pill">{task.priority}</span></div>) : <div className="text-muted">No tasks in this sprint.</div>}</div></div>; })}</div></div>}
        {activeTab === 'files' && <div className="pd-tab-panel"><div className="panel"><div className="panel-head"><h3>Project Files</h3><button className="btn btn-outline btn-sm" onClick={() => setModal('file')}>Upload File</button></div><div className="file-list">{workspace.files.filter(file => file.projectId === projectId).map(file => <div className="file-row" key={file.id}><div className="file-icon">{file.type}</div><div><div className="file-name">{file.name}</div><button className="btn btn-ghost btn-sm" onClick={() => window.open(`${api.baseUrl}/files/${file.id}/download`, '_blank')}>Download</button><button className="btn btn-ghost btn-sm" onClick={() => perform(() => api.delete(`/files/${file.id}`))}>Delete</button></div></div>)}</div></div></div>}
        {activeTab === 'activity' && <div className="pd-tab-panel"><div className="panel"><div className="panel-head"><h3>Activity Log</h3></div><div className="activity-feed">{workspace.activity.filter(item => item.projectId === projectId).map(item => <div className="activity-row" key={item.id}><div className="activity-dot" /><div className="activity-text"><b>{item.userName}</b> {item.text}</div><div className="activity-time">{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}</div></div>)}</div></div></div>}
        {activeTab === 'analytics' && <div className="pd-tab-panel"><div className="analytics-grid"><div className="panel"><div className="panel-head"><h3>Task Status Breakdown</h3></div><div className="bar-chart">{STATUSES.map(status => { const count = projectTasks.filter(task => task.status === status).length; const max = Math.max(1, ...STATUSES.map(item => projectTasks.filter(task => task.status === item).length)); return <div className="bar-col" key={status}><span className="bar-value">{count}</span><div className="bar-fill" style={{ height: `${count / max * 100}%` }} /><span className="bar-label">{status}</span></div>; })}</div></div><div className="panel"><div className="panel-head"><h3>Project Stats</h3></div><div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>{[['Tasks',projectTasks.length],['Completed',projectTasks.filter(task => task.status === 'Completed').length],['In Progress',projectTasks.filter(task => task.status === 'In Progress').length],['Members',projectMembers.length]].map(([label, value]) => <div className="flex-between" key={label}><span className="text-muted">{label}</span><span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{value}</span></div>)}</div></div></div></div>}
      </section>
    );
  };

  return (
    <div className="dashboard-page">
      <div className="app-shell">
        <aside className="sidebar"><div className="brand"><span className="brand-name">KĀRYON</span><span className="brand-sub">PROJECT LABS</span></div><nav className="sidebar-nav"><Link className={`sidebar-link${!projectId && window.location.pathname === '/dashboard' ? ' active' : ''}`} to="/dashboard"><span className="ic">◆</span> Overview</Link><Link className={`sidebar-link${window.location.pathname === '/dashboard/projects' ? ' active' : ''}`} to="/dashboard/projects"><span className="ic">▤</span> Projects</Link><div className="sidebar-section-label">Your Projects</div><div className="sidebar-project-list">{myProjects.map(project => <Link className={project.id === projectId ? 'active' : ''} to={`/dashboard/projects/${project.id}`} key={project.id}>{project.name}</Link>)}</div></nav><div className="sidebar-foot"><div className="user-chip"><div className="avatar">{initials(user?.name)}</div><div className="user-chip-info"><div className="user-chip-name">{user?.name}</div><div className="user-chip-role">{user?.role}</div></div></div><button className="btn btn-ghost btn-block" style={{ marginTop: 8, justifyContent: 'flex-start' }} onClick={handleLogout}>Log Out</button></div></aside>
        <div className="main-area"><header className="topbar"><div className="topbar-title"><span className="eyebrow">Workspace</span><h1>{projectId ? currentProject?.name || 'Project' : window.location.pathname === '/dashboard/projects' ? 'All Projects' : 'Overview'}</h1></div><div className="topbar-actions">                <div className={`search-box${searchOpen ? ' search-open' : ''}`} ref={searchBoxRef}><span className="search-icon" aria-hidden="true">⌕</span><input aria-label="Global search" aria-expanded={searchOpen} aria-controls="global-search-results" aria-activedescendant={selectedSearchIndex >= 0 ? `global-search-result-${selectedSearchIndex}` : undefined} role="combobox" value={search} onFocus={() => setSearchOpen(true)} onClick={() => setSearchOpen(true)} onBlur={event => { if (!searchBoxRef.current?.contains(event.relatedTarget)) setSearchOpen(false); }} onChange={event => { setSearch(event.target.value); setSelectedSearchIndex(-1); }} onKeyDown={handleSearchKeyDown} placeholder="Search projects, tasks, people…" />{search ? <button className="search-clear" aria-label="Clear search" onMouseDown={event => event.preventDefault()} onClick={() => { setSearch(''); setSelectedSearchIndex(-1); searchBoxRef.current?.querySelector('input')?.focus(); }}>×</button> : <kbd className="search-shortcut">{window.navigator.platform?.includes('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>}{renderSearchPanel()}</div><div className="bell-wrap"><button className="bell-btn" onClick={() => setNotificationsOpen(current => !current)}>🔔{unreadCount > 0 && <span className="bell-badge">{unreadCount}</span>}</button>{notificationsOpen && <div className="notif-panel open"><div className="notif-head"><span>Notifications</span><button className="btn btn-ghost btn-sm" onClick={markAllRead}>Mark all read</button></div>{workspace.notifications.map(notification => <div className={`notif-item${notification.read ? '' : ' unread'}`} key={notification.id} onClick={() => perform(() => api.patch(`/notifications/${notification.id}/read`, {}))}><div className="notif-text">{notification.text}</div></div>)}</div>}</div><button className="btn btn-accent" onClick={() => setModal('project')}>+ New Project</button></div></header>{error && <div className="form-error-banner" style={{ margin: 24 }}>{error}</div>}{projectId ? renderProject() : window.location.pathname === '/dashboard/projects' ? renderProjects() : renderOverview()}</div>
      </div>

      {modal === 'project' && <Modal title="New Project" onClose={() => setModal(null)}><form onSubmit={createProject}><div className="field"><label>Project name</label><input name="name" required /></div><div className="field"><label>Description</label><textarea name="description" /></div><div className="detail-grid"><div className="field"><label>Start date</label><input type="date" name="startDate" /></div><div className="field"><label>Deadline</label><input type="date" name="deadline" /></div></div><div className="field"><label>Visibility</label><select name="visibility"><option>Team</option><option>Private</option><option>Organization</option></select></div><button className="btn btn-accent btn-block" type="submit">Create Project</button></form></Modal>}
      {modal === 'task-create' && <Modal title="New Task" onClose={() => setModal(null)}><form onSubmit={createTask}><div className="field"><label>Title</label><input name="title" required /></div><div className="field"><label>Description</label><textarea name="description" /></div><div className="detail-grid"><div className="field"><label>Category</label><select name="category"><option>Frontend</option><option>Backend</option><option>Testing</option></select></div><div className="field"><label>Priority</label><select name="priority"><option>Low</option><option selected>Medium</option><option>High</option></select></div>{canManageProject && <div className="field"><label>Assignee</label><select name="assigneeId"><option value="">Unassigned</option>{memberUsers.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}</select></div>}<div className="field"><label>Deadline</label><input type="date" name="deadline" /></div></div><button className="btn btn-accent btn-block" type="submit">Create Task</button></form></Modal>}
      {modal === 'task' && activeTask && <Modal title={activeTask.title} onClose={() => setModal(null)} wide><span className="eyebrow">{activeTask.category}</span><p className="text-muted" style={{ margin: '12px 0' }}>{activeTask.description}</p><div className="detail-grid"><div className="field"><label>Status</label><select value={activeTask.status} onChange={event => perform(() => api.patch(`/tasks/${activeTask.id}/status`, { status: event.target.value }))}>{STATUSES.map(status => <option key={status}>{status}</option>)}</select></div><div className="detail-block"><label>Priority</label><div className="val">{activeTask.priority}</div></div>{canManageProject ? <div className="field"><label>Assignee</label><select value={activeTask.assigneeId || ''} onChange={event => perform(() => api.patch(`/tasks/${activeTask.id}/assignee`, { assigneeId: event.target.value }))}><option value="">Unassigned</option>{memberUsers.map(member => <option value={member.id} key={member.id}>{member.name}</option>)}</select></div> : <div className="detail-block"><label>Assignee</label><div className="val">{workspace.users.find(item => item.id === activeTask.assigneeId)?.name || '—'}</div></div>}<div className="detail-block"><label>Deadline</label><div className="val">{activeTask.deadline || '—'}</div></div></div><div className="comment-list">{comments.map(comment => <div className={`comment-row${comment.id === highlightedCommentId ? ' search-comment-highlight' : ''}`} id={`comment-${comment.id}`} key={comment.id}><div className="avatar">{initials(workspace.users.find(item => item.id === comment.authorId)?.name)}</div><div><b>{workspace.users.find(item => item.id === comment.authorId)?.name || 'Unknown'}</b><div>{comment.text}</div></div></div>)}</div><form onSubmit={postComment}><div className="comment-compose"><input name="content" placeholder="Write a comment… use @ to mention" required /><button className="btn btn-accent btn-sm" type="submit">Post</button></div></form></Modal>}
      {modal === 'team' && <Modal title="Manage Team" onClose={() => setModal(null)}>
        <div className="panel-head"><h4>Active members</h4></div>
        <div id="team-current-list" className="mb-16">{projectMembers.map(member => {
          const person = workspace.users.find(item => item.id === member.userId);
          if (!person) return null;
          return <div className="deadline-row" key={member.userId}>
            <div className="user-chip" style={{ padding: 0 }}>
              <div className="avatar">{initials(person.name)}</div>
              <div className="user-chip-info">
                <div className="user-chip-name">{person.name}</div>
                <div className="user-chip-role">{person.email} · {member.role}</div>
              </div>
            </div>
            {canManageProject && person.id !== user?.id && person.id !== currentProject.ownerId &&
              <button className="btn btn-outline btn-sm" onClick={() => removeMember(person.id)}>Remove</button>}
          </div>;
        })}</div>
        {canManageProject && <>
          <div className="panel-head"><h4>Pending Invitations</h4></div>
          {teamInvitations.filter(invitation => invitation.status === 'pending').map(invitation => <div className="deadline-row" key={invitation.id}>
            <div>
              <div className="dtitle">{invitation.recipientName || invitation.recipientEmail || 'Invited member'}</div>
              <div className="dmeta">Proposed role: {invitation.role}</div>
              <div className="dmeta">Invited by {invitation.inviterName || (invitation.inviterId === user?.id ? user.name : 'Project manager')} · {invitation.createdAt ? new Date(invitation.createdAt).toLocaleDateString() : ''}</div>
              <div className="dmeta">Expires {invitation.expiresAt ? new Date(invitation.expiresAt).toLocaleDateString() : '—'} · Status: {invitation.status}</div>
            </div>
            <button className="btn btn-outline btn-sm" onClick={() => { setRevokeInvitationId(invitation.id); setModal('revoke-invitation'); }}>Revoke Invitation</button>
          </div>)}
          <form onSubmit={addMember}>
            <div className="field"><label>Email</label><input name="email" type="email" required /></div>
            <div className="field"><label>Role</label><select name="role"><option>Developer</option><option>QA</option><option>Project Manager</option></select></div>
            <button className="btn btn-outline btn-block" type="submit">Send invitation</button>
          </form>
          {teamInvitations.some(invitation => invitation.status !== 'pending') && <>
            <div className="panel-head mt-24"><h4>Invitation History</h4></div>
            {teamInvitations.filter(invitation => invitation.status !== 'pending').map(invitation => <div className="deadline-row" key={invitation.id}>
              <div>
                <div className="dtitle">{invitation.recipientName || invitation.recipientEmail || 'Invited member'}</div>
                <div className="dmeta">{invitation.role} · {invitation.createdAt ? new Date(invitation.createdAt).toLocaleDateString() : ''} · Status: {invitation.status}</div>
              </div>
            </div>)}
          </>}
        </>}
        {(currentProjectMember || currentProject.ownerId === user?.id) && <div className="mt-24" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {canManageProject && <button className="btn btn-outline btn-sm" onClick={() => setModal('transfer-project')}>Transfer management</button>}
          <button className="btn btn-outline btn-sm" onClick={() => setModal('leave-project')}>Leave project</button>
        </div>}
      </Modal>}
      {modal === 'revoke-invitation' && <Modal title="Revoke Invitation" onClose={() => { setModal('team'); setRevokeInvitationId(''); }}>
        <p className="text-muted">Revoke the pending invitation for {teamInvitations.find(item => item.id === revokeInvitationId)?.recipientEmail || 'this recipient'}? They will no longer be able to accept it.</p>
        <form onSubmit={submitRevokeInvitation}>
          <button className="btn btn-outline btn-block" type="button" onClick={() => { setModal('team'); setRevokeInvitationId(''); }}>Keep invitation</button>
          <button className="btn btn-accent btn-block" type="submit">Revoke Invitation</button>
        </form>
      </Modal>}
      {modal === 'leave-project' && currentProject && <Modal title="Leave Project" onClose={() => setModal(null)}><form onSubmit={submitProjectLeave}><p className="text-muted">This removes only your project membership. Project history and organization membership are preserved.</p>{(currentProject.ownerId === user?.id || currentProjectMember?.role === 'Project Manager') ? <><p className="form-error-banner">You cannot leave this project while you are its Senior Project Manager. Transfer project management responsibilities to another member before leaving.</p><div className="field"><label>Transfer management to</label><select name="managerId" required defaultValue=""><option value="" disabled>Select a project member</option>{projectMembers.filter(member => member.userId !== user?.id && member.role !== 'Viewer').map(member => <option value={member.userId} key={member.userId}>{workspace.users.find(item => item.id === member.userId)?.name || member.userId}</option>)}</select></div></> : <p>Are you sure you want to leave this project?</p>}<button className="btn btn-accent btn-block" type="submit">Confirm and leave</button></form></Modal>}
      {modal === 'transfer-project' && currentProject && <Modal title="Transfer Project Management" onClose={() => setModal(null)}><form onSubmit={submitProjectManagerTransfer}><p className="text-muted">Choose an existing eligible project member to take over management responsibilities.</p><div className="field"><label>New project manager</label><select name="managerId" required defaultValue=""><option value="" disabled>Select a project member</option>{projectMembers.filter(member => member.userId !== user?.id && member.role !== 'Viewer').map(member => <option value={member.userId} key={member.userId}>{workspace.users.find(item => item.id === member.userId)?.name || member.userId}</option>)}</select></div><button className="btn btn-accent btn-block" type="submit">Transfer management</button></form></Modal>}
      {modal === 'leave-organization' && selectedOrganization && <Modal title="Leave Organization" onClose={() => setModal(null)} wide><form onSubmit={submitOrganizationLeave}><p className="text-muted">Leave {selectedOrganization.name}? Your organization and project memberships will be removed. Historical project activity and task attribution will be preserved.</p>{managedOrganizationProjects.map(project => <div className="field" key={project.id}><label>Transfer {project.name} management to</label><select name={`manager-${project.id}`} required defaultValue=""><option value="" disabled>Select an eligible project member</option>{project.members.filter(member => member.userId !== user?.id && member.role !== 'Viewer').map(member => <option value={member.userId} key={member.userId}>{workspace.users.find(item => item.id === member.userId)?.name || member.userId}</option>)}</select></div>)}{organizationMembers.find(item => item.user.id === user?.id)?.role === 'Owner' && <div className="field"><label>Transfer organization ownership to</label><select name="ownerTransferUserId" required defaultValue=""><option value="" disabled>Select an active organization member</option>{organizationMembers.filter(item => item.user.id !== user?.id && item.role !== 'Owner').map(item => <option value={item.user.id} key={item.user.id}>{item.user.name} · {item.role}</option>)}</select></div>}{organizationMembers.find(item => item.user.id === user?.id)?.role === 'Admin' && organizationMembers.filter(item => item.role === 'Admin').length === 1 && <div className="field"><label>Promote an organization member to Admin</label><select name="adminTransferUserId" required defaultValue=""><option value="" disabled>Select an active organization member</option>{organizationMembers.filter(item => item.user.id !== user?.id && item.role !== 'Owner').map(item => <option value={item.user.id} key={item.user.id}>{item.user.name} · {item.role}</option>)}</select></div>}<button className="btn btn-accent btn-block" type="submit">Confirm and leave organization</button></form></Modal>}
      {modal === 'file' && <Modal title="Upload File" onClose={() => setModal(null)}><form onSubmit={uploadFile}><div className="field"><label>Choose file</label><input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.docx,.xlsx,.pptx" /></div><button className="btn btn-accent btn-block" type="submit">Attach File</button></form></Modal>}
      {modal === 'sprint' && <Modal title="New Sprint" onClose={() => setModal(null)}><form onSubmit={createSprint}><div className="field"><label>Sprint name</label><input name="name" required /></div><div className="detail-grid"><div className="field"><label>Start date</label><input type="date" name="startDate" /></div><div className="field"><label>End date</label><input type="date" name="endDate" /></div></div><div className="field"><label>Tasks</label><div id="ns-task-checklist">{projectTasks.map(task => <label className="checkbox-row" key={task.id}><input type="checkbox" name="taskIds" value={task.id} /> {task.title}</label>)}</div></div><button className="btn btn-accent btn-block" type="submit">Create Sprint</button></form></Modal>}
      {selectedMember && <Modal title="Member" onClose={() => setSelectedMember(null)}><div className="search-member-card"><div className="avatar">{initials(selectedMember.name)}</div><div><h4>{selectedMember.name}</h4><p className="text-muted">{selectedMember.email}</p></div></div>{selectedMember.organizations.length > 0 && <div className="detail-block"><label>Organizations</label><div className="val">{selectedMember.organizations.join(', ')}</div></div>}{selectedMember.projects?.length > 0 && <div className="detail-block"><label>Projects</label><div className="val">{selectedMember.projectRoles.map(item => `${item.projectName} · ${item.role}`).join(', ')}</div></div>}<div className="detail-block"><label>Role</label><div className="val">{selectedMember.role}</div></div></Modal>}
    </div>
  );
}
