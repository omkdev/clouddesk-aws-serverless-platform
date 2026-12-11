import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { LogOut, Bell } from "lucide-react";
import { notificationService } from "../services/api";
import { roleLabel } from "../constants";

function NavItem({ to, children, badge }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `flex items-center justify-between px-3 py-2 rounded text-sm ${isActive ? "bg-blue-50 text-blue-700 font-medium" : "hover:bg-gray-100 text-gray-700"}`
      }
    >
      <span>{children}</span>
      {badge > 0 && (
        <span className="ml-2 rounded-full bg-red-500 text-white text-xs px-2 py-0.5">{badge}</span>
      )}
    </NavLink>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await notificationService.unreadCount();
        if (!cancelled) setUnread(data.unreadCount || 0);
      } catch { /* ignore */ }
    };
    load();
    const timer = setInterval(load, 30000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [location.pathname]);

  const doLogout = async () => {
    await logout();
    nav("/login", { replace: true });
  };

  const isCustomer = user?.role === "CUSTOMER";
  const isManagerOrAdmin = user?.role === "MANAGER" || user?.role === "ADMIN";

  const links = (
    <>
      <NavItem to="/">Dashboard</NavItem>
      <NavItem to="/tickets">Tickets</NavItem>
      {isCustomer && <NavItem to="/tickets/new">Create Ticket</NavItem>}
      <NavItem to="/notifications" badge={unread}>Notifications</NavItem>
      {isManagerOrAdmin && <NavItem to="/reports">Reports</NavItem>}
      {isManagerOrAdmin && <NavItem to="/users">Users</NavItem>}
      <NavItem to="/activity">Activity</NavItem>
      <NavItem to="/settings">Settings</NavItem>
    </>
  );

  return (
    <div className="flex min-h-screen md:h-screen bg-gray-50">
      <aside className="w-60 bg-white border-r hidden md:flex flex-col shrink-0">
        <div className="p-4 font-bold text-xl text-blue-600">CloudDesk</div>
        <nav className="px-2 space-y-1 flex-1">{links}</nav>
        <div className="border-t p-3">
          <div className="text-sm font-medium">{user?.name}</div>
          <div className="text-xs text-gray-500">{user?.email}</div>
          <div className="mt-1"><span className="text-xs px-2 py-1 bg-blue-100 text-blue-700 rounded">{roleLabel(user?.role)}</span></div>
          <button onClick={doLogout} className="mt-3 px-3 py-2 rounded hover:bg-gray-100 flex items-center gap-2 text-sm w-full">
            <LogOut size={16} /> Logout
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-14 bg-white border-b flex items-center justify-between px-4 py-2 gap-3">
          <div className="flex items-center gap-3">
            <span className="font-semibold md:hidden text-blue-600">CloudDesk</span>
            <span className="font-semibold hidden md:inline">CloudDesk</span>
            <Link to="/notifications" className="relative text-gray-600 hover:text-gray-900" aria-label="Notifications">
              <Bell size={20} />
              {unread > 0 && (
                <span className="absolute -top-2 -right-2 rounded-full bg-red-500 text-white text-[10px] px-1.5 py-0.5">{unread}</span>
              )}
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-gray-600 hidden sm:inline">{user?.name}</span>
            <span className="text-xs px-2 py-1 bg-blue-100 text-blue-700 rounded">{roleLabel(user?.role)}</span>
            <button onClick={doLogout} className="md:hidden text-sm text-gray-600 flex items-center gap-1">
              <LogOut size={16} /> Logout
            </button>
          </div>
        </header>
        <nav className="md:hidden bg-white border-b px-2 py-2 flex gap-1 overflow-x-auto">{links}</nav>
        <main className="flex-1 overflow-auto p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
