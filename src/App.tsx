import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { Layout, PageBody } from './components/Layout';
import { Spinner } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Clients from './pages/Clients';
import ClientDetail from './pages/ClientDetail';
import Accounts from './pages/Accounts';
import InvoicePage from './pages/InvoicePage';
import Tasks from './pages/Tasks';
import PlanBoard from './pages/PlanBoard';
import Ads from './pages/Ads';
import Seo from './pages/Seo';
import Team from './pages/Team';
import Company from './pages/Company';
import DrivePage from './pages/Drive';
import SettingsPage from './pages/Settings';

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner label="Starting Zen Task…" />;
  if (!user) return <Login />;
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/clients" element={<PageBody><Clients /></PageBody>} />
        <Route path="/clients/:id" element={<PageBody><ClientDetail /></PageBody>} />
        <Route path="/accounts" element={<PageBody><Accounts /></PageBody>} />
        <Route path="/accounts/invoices/:id" element={<PageBody><InvoicePage /></PageBody>} />
        <Route path="/tasks" element={<PageBody><Tasks /></PageBody>} />
        <Route path="/plans" element={<PageBody><PlanBoard /></PageBody>} />
        <Route path="/ads" element={<PageBody><Ads /></PageBody>} />
        <Route path="/seo" element={<PageBody><Seo /></PageBody>} />
        <Route path="/team" element={<PageBody><Team /></PageBody>} />
        <Route path="/company" element={<PageBody><Company /></PageBody>} />
        <Route path="/drive" element={<PageBody><DrivePage /></PageBody>} />
        <Route path="/settings" element={<PageBody><SettingsPage /></PageBody>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
