import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { WorkspaceProvider } from './context/WorkspaceContext.jsx';
import './styles/style.css';
import './styles/dashboard.css';

// createRoot(document.getElementById('root')).render(
//   <StrictMode>
//     <BrowserRouter>
//       <AuthProvider>
//         <WorkspaceProvider>
//           <App />
//         </WorkspaceProvider>
//       </AuthProvider>
//     </BrowserRouter>
//   </StrictMode>,
// );
