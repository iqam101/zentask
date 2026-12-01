import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Clients from './pages/Clients';
import ClientDetail from './pages/ClientDetail';
import Accounts from './pages/Accounts';
import InvoicePage from './pages/InvoicePage';
import Tasks from './pages/Tasks';
import Team from './pages/Team';
import Company from './pages/Company';
import SettingsPage from './pages/Settings';

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner label="Starting Zen Task…" />;
  if (!user) return <Login />;
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/clients" element={<Clients />} />
        <Route path="/clients/:id" element={<ClientDetail />} />
        <Route path="/accounts" element={<Accounts />} />
        <Route path="/accounts/invoices/:id" element={<InvoicePage />} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/team" element={<Team />} />
        <Route path="/company" element={<Company />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
