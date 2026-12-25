import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './components/ui/Toast';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Signup from './pages/Signup';
import Dashboard from './pages/Dashboard';
import Upload from './pages/Upload';
import Profile from './pages/Profile';
import VideoEditor from './pages/VideoEditor';
import NotFound from './pages/errors/NotFound';
import ErrorBoundary from './pages/errors/ErrorBoundary';

// Admin screens load on demand, so regular users never download them.
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const AdminOverview = lazy(() => import('./pages/admin/AdminOverview'));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'));
const AdminUser = lazy(() => import('./pages/admin/AdminUser'));
const AdminEvents = lazy(() => import('./pages/admin/AdminEvents'));
const AdminFeedback = lazy(() => import('./pages/admin/AdminFeedback'));
const lazyPage = (el) => <Suspense fallback={<p className="ad-muted">Loading…</p>}>{el}</Suspense>;

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
      <BrowserRouter>
      <ErrorBoundary>
        <Routes>
          {/* Public */}
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />

          {/* Protected */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/upload" element={<Upload />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/admin" element={lazyPage(<AdminLayout />)}>
              <Route index element={lazyPage(<AdminOverview />)} />
              <Route path="users" element={lazyPage(<AdminUsers />)} />
              <Route path="users/:email" element={lazyPage(<AdminUser />)} />
              <Route path="events" element={lazyPage(<AdminEvents />)} />
              <Route path="feedback" element={lazyPage(<AdminFeedback />)} />
            </Route>
          </Route>

          {/* Editor – full-screen, no sidebar */}
          <Route
            path="/editor/:id"
            element={
              <ProtectedRoute>
                <VideoEditor />
              </ProtectedRoute>
            }
          />

          {/* Home goes to projects; anything unknown is a real 404 */}
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </ErrorBoundary>
      </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}

export default App;
