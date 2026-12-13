/* Browser-side view cache for API responses. MongoDB remains authoritative;
   this module deliberately does not read or write application records to localStorage. */
const DB = {
  state: {
    user: null,
    organizations: [],
    pendingInvitations: [],
    users: [],
    projects: [],
    tasks: [],
    sprints: [],
    comments: [],
    notifications: [],
    files: [],
    activity: []
  },

  // async initialize() {
  //   const data = await Api.get('/workspace');
  //   this.state = {
  //     user: data.user,
  //     organizations: data.organizations || [],
  //     pendingInvitations: data.pendingInvitations || [],
  //     users: data.users || [],
  //     projects: data.projects || [],
  //     tasks: data.tasks || [],
  //     sprints: data.sprints || [],
  //     comments: data.comments || [],
  //     notifications: data.notifications || [],
  //     files: data.files || [],
  //     activity: data.activity || []
  //   };
  //   return this.state.user;
  // },

  clearSession() {
    this.state.user = null;
    this.state.organizations = [];
    this.state.pendingInvitations = [];
    this.state.users = [];
    this.state.projects = [];
    this.state.tasks = [];
    this.state.sprints = [];
    this.state.comments = [];
    this.state.notifications = [];
    this.state.files = [];
    this.state.activity = [];
  },

  currentUser() { return this.state.user; },
  getUsers() { return this.state.users; },
  findUserByEmail(email) { return this.state.users.find(user => user.email.toLowerCase() === email.toLowerCase()); },
  getUserById(id) { return this.state.users.find(user => user.id === id); },
  getOrgs() { return this.state.organizations; },
  getProjects() { return this.state.projects; },
  getProject(id) { return this.state.projects.find(project => project.id === id); },
  getTasks() { return this.state.tasks; },
  getTasksByProject(projectId) { return this.state.tasks.filter(task => task.projectId === projectId); },
  getTask(id) { return this.state.tasks.find(task => task.id === id); },
  getSprints() { return this.state.sprints; },
  getSprintsByProject(projectId) { return this.state.sprints.filter(sprint => sprint.projectId === projectId); },
  getComments() { return this.state.comments; },
  getCommentsByTask(taskId) { return this.state.comments.filter(comment => comment.taskId === taskId).sort((a, b) => a.createdAt - b.createdAt); },
  getNotifications() { return this.state.notifications; },
  getNotificationsForUser(userId) { return this.state.notifications.filter(item => item.userId === userId).sort((a, b) => b.createdAt - a.createdAt); },
  getFiles() { return this.state.files; },
  getFilesByProject(projectId) { return this.state.files.filter(file => file.projectId === projectId); },
  getActivity() { return this.state.activity; },
  getActivityByProject(projectId) { return this.state.activity.filter(item => item.projectId === projectId).sort((a, b) => b.createdAt - a.createdAt); },

  async createProject(input) {
    const organization = this.state.organizations[0];
    if (!organization) throw new Error('You need an organization before creating a project.');
    const project = await Api.post(`/organizations/${encodeURIComponent(organization.id)}/projects`, input);
    await this.initialize();
    return this.getProject(project.id);
  },

  async createTask(projectId, input) {
    const task = await Api.post(`/projects/${encodeURIComponent(projectId)}/tasks`, input);
    await this.initialize();
    return this.getTask(task.id);
  },

  async updateTaskStatus(taskId, status) {
    const task = await Api.patch(`/tasks/${encodeURIComponent(taskId)}/status`, { status });
    await this.initialize();
    return this.getTask(task.id);
  },

  async createSprint(projectId, input) {
    const sprint = await Api.post(`/projects/${encodeURIComponent(projectId)}/sprints`, input);
    await this.initialize();
    return this.state.sprints.find(item => item.id === sprint.id);
  },

  async createComment(taskId, content) {
    const comment = await Api.post(`/tasks/${encodeURIComponent(taskId)}/comments`, { content });
    await this.initialize();
    return this.state.comments.find(item => item.id === comment.id);
  },

  async addProjectMember(projectId, email, role) {
    const result = await Api.post(`/projects/${encodeURIComponent(projectId)}/members`, { email, role });
    await this.initialize();
    return { result, user: this.findUserByEmail(email) };
  },

  async acceptOrganizationInvitation(organizationId) {
    await Api.post(`/organizations/${encodeURIComponent(organizationId)}/invitations/accept`);
    await this.initialize();
  },

  async removeProjectMember(projectId, userId) {
    await Api.delete(`/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`);
    await this.initialize();
  },

  async leaveProject(projectId) {
    await Api.post(`/projects/${encodeURIComponent(projectId)}/leave`);
    await this.initialize();
  },

  async leaveOrganization(organizationId) {
    await Api.post(`/organizations/${encodeURIComponent(organizationId)}/leave`);
    await this.initialize();
  },

  async uploadFile(projectId, file) {
    const record = await Api.upload(`/projects/${encodeURIComponent(projectId)}/files`, file);
    await this.initialize();
    return this.state.files.find(item => item.id === record.id);
  },

  async markNotificationRead(notificationId) {
    const record = await Api.patch(`/notifications/${encodeURIComponent(notificationId)}/read`, {});
    this.replaceById(this.state.notifications, record);
  },

  async markAllNotificationsRead() {
    await Api.patch('/notifications/read-all', {});
    this.state.notifications.forEach(notification => { notification.read = true; });
  },

  replaceById(list, item) {
    const index = list.findIndex(existing => existing.id === item.id);
    if (index >= 0) list[index] = item;
    else list.push(item);
  }
};
