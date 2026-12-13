// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  useAuth: vi.fn(),
  useWorkspace: vi.fn(),
  api: {
    post: vi.fn(),
    get: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    upload: vi.fn(),
    baseUrl: '/api/v1'
  }
}));

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: mocks.useAuth }));
vi.mock('../context/WorkspaceContext.jsx', () => ({ useWorkspace: mocks.useWorkspace }));
vi.mock('../services/api.js', () => ({ api: mocks.api }));

import DashboardPage from './DashboardPage.jsx';

const currentUser = { id: 'current-user', name: 'Jordan Member', role: 'Developer' };

// function workspace(overrides = {}) {
//   return {
//     organizations: [{ id: 'org-1', name: 'Studio', role: 'Member' }],
//     pendingInvitations: [],
//     projectInvitations: [],
//     users: [currentUser, { id: 'other-user', name: 'Taylor Teammate', email: 'taylor@example.test' }],
//     projects: [],
//     tasks: [],
//     sprints: [],
//     comments: [],
//     notifications: [],
//     files: [],
//     activity: [],
//     hydrate: vi.fn().mockResolvedValue(undefined),
//     mutate: vi.fn(async action => action()),
//     ...overrides
//   };
// }

function renderDashboard(path, state) {
  mocks.useAuth.mockReturnValue({ user: currentUser, logout: vi.fn() });
  mocks.useWorkspace.mockReturnValue(state);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/dashboard/projects/:projectId" element={<DashboardPage />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.api.post.mockResolvedValue(null);
  mocks.api.get.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Dashboard invitation and membership controls', () => {
  test('shows invitation details and lets only the recipient accept or decline pending invitations', async () => {
    const state = workspace({
      projectInvitations: [{
        id: 'invitation-1',
        projectId: 'project-1',
        projectName: 'Website refresh',
        inviterId: 'manager-1',
        inviterName: 'Morgan Manager',
        recipientId: currentUser.id,
        role: 'Developer',
        status: 'pending',
        createdAt: '2025-01-10T00:00:00.000Z'
      }]
    });
    const user = userEvent.setup();
    renderDashboard('/dashboard', state);

    expect(screen.getByText('Website refresh')).toBeTruthy();
    expect(screen.getByText(/Morgan Manager.*Developer/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Accept' }));
    await user.click(screen.getByRole('button', { name: 'Decline' }));

    expect(mocks.api.post).toHaveBeenNthCalledWith(1, '/invitations/invitation-1/accept', {});
    expect(mocks.api.post).toHaveBeenNthCalledWith(2, '/invitations/invitation-1/decline', {});
  });

  test('does not show response actions for invitations that are no longer pending', () => {
    renderDashboard('/dashboard', workspace({
      projectInvitations: [{
        id: 'invitation-2',
        projectId: 'project-1',
        projectName: 'Website refresh',
        recipientId: currentUser.id,
        role: 'Developer',
        status: 'accepted'
      }]
    }));

    expect(screen.getByText('Status: accepted')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Decline' })).toBeNull();
  });

  test('shows member management actions to a persisted project manager', async () => {
    const state = workspace({
      users: [currentUser, { id: 'other-user', name: 'Taylor Teammate', email: 'taylor@example.test' }],
      projects: [{
        id: 'project-1',
        orgId: 'org-1',
        ownerId: 'manager-1',
        name: 'Website refresh',
        members: [
          { userId: currentUser.id, role: 'Project Manager' },
          { userId: 'other-user', role: 'Developer' }
        ]
      }]
    });
    const user = userEvent.setup();
    renderDashboard('/dashboard/projects/project-1', state);
    await user.click(screen.getByRole('button', { name: 'Manage Team' }));

    expect(screen.getByRole('button', { name: 'Send invitation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Transfer management' })).toBeTruthy();
  });

  test('requires confirmation to revoke and updates invitation history without adding a member', async () => {
    const pending = {
      id: 'invitation-3',
      projectId: 'project-1',
      projectName: 'Website refresh',
      recipientId: 'other-user',
      recipientEmail: 'taylor@example.test',
      inviterId: currentUser.id,
      inviterName: currentUser.name,
      role: 'Developer',
      status: 'pending',
      createdAt: '2025-01-10T00:00:00.000Z',
      expiresAt: '2025-02-09T00:00:00.000Z'
    };
    const state = workspace({
      projects: [{
        id: 'project-1',
        orgId: 'org-1',
        ownerId: 'manager-1',
        name: 'Website refresh',
        members: [{ userId: currentUser.id, role: 'Project Manager' }]
      }]
    });
    let status = 'pending';
    mocks.api.get.mockImplementation(path => path === '/projects/project-1/invitations' ? Promise.resolve([{ ...pending, status }]) : Promise.resolve([]));
    mocks.api.delete.mockImplementation(async () => {
      status = 'cancelled';
      return { ...pending, status, revokedBy: currentUser.id };
    });
    const user = userEvent.setup();
    renderDashboard('/dashboard/projects/project-1', state);
    await user.click(screen.getByRole('button', { name: 'Manage Team' }));
    await user.click(await screen.findByRole('button', { name: 'Revoke Invitation' }));

    expect(screen.getByText(/They will no longer be able to accept it/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Revoke Invitation' }));

    expect(mocks.api.delete).toHaveBeenCalledWith('/invitations/invitation-3');
    expect(await screen.findByText(/Status: cancelled/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Revoke Invitation' })).toBeNull();
  });

  test('hides invitation and removal controls from junior developers while allowing project departure', async () => {
    const state = workspace({
      projects: [{
        id: 'project-1',
        orgId: 'org-1',
        ownerId: 'manager-1',
        name: 'Website refresh',
        members: [
          { userId: currentUser.id, role: 'Developer' },
          { userId: 'other-user', role: 'Developer' }
        ]
      }]
    });
    const user = userEvent.setup();
    renderDashboard('/dashboard/projects/project-1', state);
    await user.click(screen.getByRole('button', { name: 'Manage Team' }));

    expect(screen.queryByRole('button', { name: 'Send invitation' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Leave project' }));
    expect(screen.getByRole('button', { name: 'Confirm and leave' })).toBeTruthy();
  });
});

describe('Dashboard global search', () => {
  test('debounces a search and displays grouped, highlighted results', async () => {
    mocks.api.get.mockResolvedValue({
      query: 'website',
      results: {
        projects: [{ id: 'project-1', name: 'Website refresh', description: 'Refresh customer website' }],
        tasks: [{ id: 'task-1', title: 'Refresh the header', projectId: 'project-1', projectName: 'Website refresh', status: 'In Progress', priority: 'High' }],
        members: [],
        comments: []
      },
      hasMore: { projects: false, tasks: false, members: false, comments: false }
    });
    const input = renderDashboard('/dashboard', workspace()).getByRole('combobox', { name: 'Global search' });

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'website' } });
    expect(mocks.api.get).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.api.get).toHaveBeenCalledWith('/search?q=website&limit=5'));

    expect(screen.getByRole('heading', { name: 'Projects' })).toBeTruthy();
    expect(screen.getAllByRole('option', { name: /website refresh/i })).toHaveLength(2);
    expect(screen.getByText('Refresh the header')).toBeTruthy();
    expect(document.querySelector('.search-match')).toBeTruthy();
  });

  test('opens with Cmd/Ctrl+K, moves through results and opens a selected member', async () => {
    mocks.api.get.mockResolvedValue({
      query: 'taylor',
      results: {
        projects: [],
        tasks: [],
        members: [{ id: 'other-user', name: 'Taylor Teammate', email: 'taylor@example.test', organizations: ['Studio'], role: 'Member' }],
        comments: []
      },
      hasMore: { projects: false, tasks: false, members: false, comments: false }
    });
    renderDashboard('/dashboard', workspace());

    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    const input = screen.getByRole('combobox', { name: 'Global search' });
    expect(screen.getByRole('listbox', { name: 'Global search results' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'k', metaKey: true });
    expect(screen.queryByRole('listbox', { name: 'Global search results' })).toBeNull();
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    fireEvent.change(input, { target: { value: 'taylor' } });
    await waitFor(() => expect(mocks.api.get).toHaveBeenCalledWith('/search?q=taylor&limit=5'));
    await screen.findByRole('option');

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('taylor@example.test')).toBeTruthy();
  });

  test('navigates to a selected organization-visible project', async () => {
    mocks.api.get.mockResolvedValue({
      query: 'website',
      results: {
        projects: [{ id: 'project-1', name: 'Website refresh', description: 'Refresh customer website' }],
        tasks: [],
        members: [],
        comments: []
      },
      hasMore: { projects: false, tasks: false, members: false, comments: false }
    });
    renderDashboard('/dashboard', workspace({
      projects: [{
        id: 'project-1',
        orgId: 'org-1',
        ownerId: 'another-user',
        name: 'Website refresh',
        visibility: 'Organization',
        members: []
      }]
    }));
    const input = screen.getByRole('combobox', { name: 'Global search' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'website' } });
    await screen.findByRole('option');
    fireEvent.click(screen.getByRole('option', { name: /website refresh/i }));

    expect(screen.getAllByRole('heading', { name: 'Website refresh', level: 1 })).toHaveLength(2);
  });

  test('shows an explicit no-results state and Escape closes the panel', async () => {
    mocks.api.get.mockResolvedValue({
      query: 'missing',
      results: { projects: [], tasks: [], members: [], comments: [] },
      hasMore: { projects: false, tasks: false, members: false, comments: false }
    });
    renderDashboard('/dashboard', workspace());
    const input = screen.getByRole('combobox', { name: 'Global search' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'missing' } });
    await waitFor(() => expect(mocks.api.get).toHaveBeenCalled());
    expect(await screen.findByText('No results found for “missing”.')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'Global search results' })).toBeNull();
  });
});
