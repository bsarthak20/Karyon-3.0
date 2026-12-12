import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { Organization, OrganizationMembership, User } from '../models/identity.js';
import { ActivityLog, Comment, Notification } from '../models/collaboration.js';
import { Project, Sprint, Task } from '../models/work.js';

dotenv.config();

if (process.env.NODE_ENV === 'production') {
  throw new Error('The development seed cannot run in production.');
}
if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI in backend/.env before seeding.');

const demoAccounts = [
  { name: 'Aria Shah', email: 'demo@karyon.app', jobTitle: 'Project Manager', projectRole: 'Project Manager' },
  { name: 'Devon Park', email: 'devon@karyon.app', jobTitle: 'Developer', projectRole: 'Developer' },
  { name: 'Priya Nair', email: 'priya@karyon.app', jobTitle: 'Developer', projectRole: 'Developer' },
  { name: 'Marcus Lee', email: 'marcus@karyon.app', jobTitle: 'QA', projectRole: 'QA' }
];

try {
  await connectDatabase(process.env.MONGODB_URI);
  const users = [];
  for (const account of demoAccounts) {
    const passwordHash = await bcrypt.hash('demo1234', 12);
    const user = await User.findOneAndUpdate(
      { email: account.email },
      { $setOnInsert: { name: account.name, email: account.email, passwordHash, jobTitle: account.jobTitle } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    users.push(user);
  }

  const orgOwner = users[0];
  const org = await Organization.findOneAndUpdate(
    { slug: 'northlight-studio-demo' },
    { $setOnInsert: { name: 'Northlight Studio', slug: 'northlight-studio-demo', owner: orgOwner.id, description: 'Karyon seeded development workspace.' } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  for (let index = 0; index < users.length; index += 1) {
    await OrganizationMembership.findOneAndUpdate(
      { organization: org.id, user: users[index].id },
      { $set: { role: index === 0 ? 'Owner' : 'Member', status: 'active' }, $setOnInsert: { invitedBy: orgOwner.id, joinedAt: new Date() } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  const memberRoles = users.map((user, index) => ({ user: user.id, role: demoAccounts[index].projectRole }));
  const project = await Project.findOneAndUpdate(
    { organization: org.id, name: 'Aperture — Client Portal Revamp' },
    {
      $setOnInsert: {
        name: 'Aperture — Client Portal Revamp',
        description: 'Rebuild the client-facing portal with a new design system, faster reporting, and self-serve billing.',
        organization: org.id,
        owner: orgOwner.id,
        members: memberRoles,
        visibility: 'Team',
        startDate: new Date(),
        dueDate: new Date(Date.now() + 30 * 86400000)
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const taskNames = [
    'Design token audit', 'Set up component library', 'Build auth screens',
    'Wire billing API', 'Portal dashboard layout', 'Notification center',
    'QA pass on onboarding flow', 'Fix Safari flexbox bug', 'Write API integration tests',
    'Set up CI pipeline', 'Empty states for tables', 'Accessibility audit'
  ];
  const statuses = ['To Do', 'In Progress', 'Code Review', 'Testing', 'Completed'];
  const tasks = [];
  for (let index = 0; index < taskNames.length; index += 1) {
    const task = await Task.findOneAndUpdate(
      { project: project.id, title: taskNames[index] },
      {
        $setOnInsert: {
          title: taskNames[index],
          description: `Work item: ${taskNames[index].toLowerCase()}.`,
          organization: org.id,
          project: project.id,
          creator: orgOwner.id,
          assignee: users[index % users.length].id,
          status: statuses[index % statuses.length],
          priority: ['Low', 'Medium', 'High'][index % 3],
          category: ['Frontend', 'Backend', 'Testing'][index % 3],
          dueDate: new Date(Date.now() + (index + 1) * 86400000),
          position: index
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    tasks.push(task);
  }

  const sprint = await Sprint.findOneAndUpdate(
    { project: project.id, name: 'Sprint 1 — Foundations' },
    {
      $setOnInsert: {
        name: 'Sprint 1 — Foundations',
        organization: org.id,
        project: project.id,
        startDate: new Date(),
        endDate: new Date(Date.now() + 14 * 86400000),
        tasks: tasks.slice(0, 6).map(task => task.id),
        createdBy: orgOwner.id
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  await Task.updateMany({ _id: { $in: sprint.tasks } }, { $set: { sprint: sprint.id } });

  if (!await Comment.exists({ task: tasks[0].id, author: users[1].id })) {
    await Comment.create({
      organization: org.id,
      project: project.id,
      task: tasks[0].id,
      author: users[1].id,
      content: `Started the audit, will loop in @${users[0].name} once the token sheet is ready.`,
      mentions: [users[0].id]
    });
  }
  if (!await ActivityLog.exists({ project: project.id })) {
    await ActivityLog.create({
      organization: org.id, project: project.id, actor: orgOwner.id,
      action: 'created', entityType: 'project', entityId: project.id,
      summary: 'created the project'
    });
  }
  if (!await Notification.exists({ recipient: orgOwner.id, type: 'deadline', relatedTask: tasks[7].id })) {
    await Notification.create({
      recipient: orgOwner.id, organization: org.id, type: 'deadline',
      title: 'Upcoming deadline', message: `"${tasks[7].title}" is due soon`,
      relatedProject: project.id, relatedTask: tasks[7].id, actor: users[1].id
    });
  }
  console.log('Development data is ready. Demo account: demo@karyon.app / demo1234');
} finally {
  await disconnectDatabase();
  await mongoose.disconnect();
}
