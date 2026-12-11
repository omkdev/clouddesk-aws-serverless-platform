import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Layout from "./components/Layout.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import { LoadingState } from "./components/UI";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import VerifyEmail from "./pages/VerifyEmail.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Tickets from "./pages/Tickets.jsx";
import CreateTicket from "./pages/CreateTicket.jsx";
import TicketDetails from "./pages/TicketDetails.jsx";
import Activity from "./pages/Activity.jsx";
import Notifications from "./pages/Notifications.jsx";
import Reports from "./pages/Reports.jsx";
import Users from "./pages/Users.jsx";
import Settings from "./pages/Settings.jsx";

function Authed({ children }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return <LoadingState label="Restoring your session..." />;
  return isAuthenticated ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route element={<Authed><Layout /></Authed>}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/tickets" element={<Tickets />} />
            <Route path="/tickets/new" element={<ProtectedRoute roles={["CUSTOMER"]}><CreateTicket /></ProtectedRoute>} />
            <Route path="/tickets/:id" element={<TicketDetails />} />
            <Route path="/activity" element={<Activity />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/reports" element={<ProtectedRoute roles={["MANAGER", "ADMIN"]}><Reports /></ProtectedRoute>} />
            <Route path="/users" element={<ProtectedRoute roles={["MANAGER", "ADMIN"]}><Users /></ProtectedRoute>} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<div className="p-6"><h1 className="text-2xl font-bold">404 - Page not found</h1></div>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
