import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import LandingPage from './pages/LandingPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import { useAuth } from './context/AuthContext.jsx';

function ProtectedRoute({ children }) {
  const { user, restoring } = useAuth();
  const location = useLocation();
  if (restoring) return <div className="dashboard-page"><div className="empty-state">Restoring your workspace…</div></div>;
  if (!user) return <Navigate to="/?auth=required" replace state={{ from: location.pathname }} />;
  return children;
}

// export default function App() {
//   return (
//     <Routes>
//       <Route path="/" element={<LandingPage />} />
//       <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
//       <Route path="/dashboard/projects" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
//       <Route path="/dashboard/projects/:projectId" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
//       <Route path="*" element={<NotFoundPage />} />
//     </Routes>
//   );
}
