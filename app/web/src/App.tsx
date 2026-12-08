import { Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell";
import { homeOf, useAuth, type Role } from "./lib/auth";
import { Login } from "./pages/Login";
import { AlertsPage, AuditPage, ManagementHome, MigrationPage, SettingsPage, UsersPage } from "./pages/Management";
import { FleetPage, LogisticsHome, LogisticsReports, SessionsPage, ShiftsPage, StaffPage } from "./pages/Logistics";
import { ContractsPage, CrmHome, CustomerCard, CustomersPage, LeadsPage, OpportunitiesPage, SurplusPage } from "./pages/Crm";
import { MismatchesPage, OperationsHome, OpsReports } from "./pages/Operations";

function Guard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="boot">در حال باز کردن کاسپین…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function Only({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { user } = useAuth();
  if (!user) return null;
  if (user.role !== "management" && !roles.includes(user.role)) return <Navigate to={homeOf(user.role)} replace />;
  return children;
}

export function App() {
  const { user, loading } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user && !loading ? <Navigate to={homeOf(user.role)} replace /> : <Login />} />
      <Route element={<Guard><Shell /></Guard>}>
        <Route index element={<Navigate to={user ? homeOf(user.role) : "/login"} replace />} />
        <Route path="/management" element={<Only roles={["management"]}><ManagementHome /></Only>} />
        <Route path="/management/alerts" element={<Only roles={["management"]}><AlertsPage /></Only>} />
        <Route path="/management/users" element={<Only roles={["management"]}><UsersPage /></Only>} />
        <Route path="/management/settings" element={<Only roles={["management"]}><SettingsPage /></Only>} />
        <Route path="/management/migration" element={<Only roles={["management"]}><MigrationPage /></Only>} />
        <Route path="/management/audit" element={<Only roles={["management"]}><AuditPage /></Only>} />
        <Route path="/logistics" element={<Only roles={["logistics"]}><LogisticsHome /></Only>} />
        <Route path="/logistics/fleet" element={<Only roles={["logistics"]}><FleetPage /></Only>} />
        <Route path="/logistics/staff" element={<Only roles={["logistics"]}><StaffPage /></Only>} />
        <Route path="/logistics/shifts" element={<Only roles={["logistics"]}><ShiftsPage /></Only>} />
        <Route path="/logistics/sessions" element={<Only roles={["logistics"]}><SessionsPage /></Only>} />
        <Route path="/logistics/reports" element={<Only roles={["logistics"]}><LogisticsReports /></Only>} />
        <Route path="/crm" element={<Only roles={["crm"]}><CrmHome /></Only>} />
        <Route path="/crm/leads" element={<Only roles={["crm"]}><LeadsPage /></Only>} />
        <Route path="/crm/opportunities" element={<Only roles={["crm"]}><OpportunitiesPage /></Only>} />
        <Route path="/crm/customers" element={<Only roles={["crm"]}><CustomersPage /></Only>} />
        <Route path="/crm/customers/:id" element={<Only roles={["crm"]}><CustomerCard /></Only>} />
        <Route path="/crm/contracts" element={<Only roles={["crm"]}><ContractsPage /></Only>} />
        <Route path="/crm/surplus" element={<Only roles={["crm"]}><SurplusPage /></Only>} />
        <Route path="/operations" element={<Only roles={["operations"]}><OperationsHome /></Only>} />
        <Route path="/operations/reconcile" element={<Only roles={["operations"]}><OperationsHome /></Only>} />
        <Route path="/operations/mismatches" element={<Only roles={["operations"]}><MismatchesPage /></Only>} />
        <Route path="/operations/reports" element={<Only roles={["operations"]}><OpsReports /></Only>} />
      </Route>
    </Routes>
  );
}
