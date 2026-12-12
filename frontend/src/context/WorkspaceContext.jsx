import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../services/api.js';

const WorkspaceContext = createContext(null);
const empty = { user: null, organizations: [], pendingInvitations: [], projectInvitations: [], users: [], projects: [], tasks: [], sprints: [], comments: [], notifications: [], files: [], activity: [] };

export function WorkspaceProvider({ children }) {
  const [workspace, setWorkspace] = useState(empty);

  const hydrate = useCallback(async () => {
    const [data, projectInvitations] = await Promise.all([
      api.get('/workspace'),
      api.get('/invitations')
    ]);
    setWorkspace({
      user: data.user,
      organizations: data.organizations || [],
      pendingInvitations: data.pendingInvitations || [],
      projectInvitations: projectInvitations || [],
      users: data.users || [],
      projects: data.projects || [],
      tasks: data.tasks || [],
      sprints: data.sprints || [],
      comments: data.comments || [],
      notifications: data.notifications || [],
      files: data.files || [],
      activity: data.activity || []
    });
  }, []);

  useEffect(() => {
    const onRestored = event => setWorkspace({
      user: event.detail.user,
      organizations: event.detail.organizations || [],
      pendingInvitations: event.detail.pendingInvitations || [],
      projectInvitations: [],
      users: event.detail.users || [],
      projects: event.detail.projects || [],
      tasks: event.detail.tasks || [],
      sprints: event.detail.sprints || [],
      comments: event.detail.comments || [],
      notifications: event.detail.notifications || [],
      files: event.detail.files || [],
      activity: event.detail.activity || []
    });
    window.addEventListener('karyon:workspace-restored', onRestored);
    return () => window.removeEventListener('karyon:workspace-restored', onRestored);
  }, []);

  const mutate = useCallback(async (action) => {
    const result = await action();
    await hydrate();
    return result;
  }, [hydrate]);

  return (
    <WorkspaceContext.Provider value={{ ...workspace, hydrate, mutate }}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  return useContext(WorkspaceContext);
}
