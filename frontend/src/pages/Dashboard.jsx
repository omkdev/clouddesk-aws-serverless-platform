import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card, Badge, ErrorBox, LoadingState } from "../components/UI";
import { dashboardService } from "../services/api";
import { apiErrorMessage } from "../api/client";
import {
  roleLabel, statusLabel, priorityLabel, statusColor, priorityColor,
  formatDate, activityLabel, formatDateTime,
} from "../constants";

function StatCard({ label, value, accent }) {
  return (
    <Card>
      <div className="text-gray-500 text-sm">{label}</div>
      <div className={`text-2xl font-bold ${accent || ""}`}>{value}</div>
    </Card>
  );
}

function BarRow({ label, count, max, colorClass }) {
  const pct = max > 0 ? Math.round((count / max) * 100) : 0;
  return (
    <div className="flex items-center gap-2 text-sm py-1">
      <span className="w-32 shrink-0 text-gray-600">{label}</span>
      <div className="flex-1 bg-gray-100 rounded h-4 overflow-hidden">
        <div className={`h-4 ${colorClass || "bg-blue-500"}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 text-right font-medium">{count}</span>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        setData(await dashboardService.get());
      } catch (err) {
        setError(apiErrorMessage(err, "Could not load your dashboard."));
      }
    })();
  }, []);

  if (!data) {
    return error ? <ErrorBox message={error} /> : <LoadingState label="Loading dashboard..." />;
  }

  const isAgent = user?.role === "SUPPORT_AGENT";
  const isManager = user?.role === "MANAGER";
  const isAdmin = user?.role === "ADMIN";
  const byStatusMax = Math.max(1, ...Object.values(data.byStatus || {}));
  const byPriorityMax = Math.max(1, ...Object.values(data.byPriority || {}));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        {user?.role === "CUSTOMER" && (
          <Link to="/tickets/new" className="px-4 py-2 bg-blue-600 text-white rounded text-sm">New Ticket</Link>
        )}
      </div>
      <p className="text-gray-600 mb-6">
        Welcome, {user?.name} ({roleLabel(user?.role)})
      </p>
      <ErrorBox message={error} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Total Tickets" value={data.totalTickets} />
        <StatCard label="Open" value={data.openTickets} />
        <StatCard label="In Progress" value={data.inProgressTickets} />
        <StatCard label="Resolved" value={data.resolvedTickets} />
        {(isManager || isAdmin || isAgent) && <StatCard label="Pending" value={data.pendingTickets} />}
        {(isManager || isAdmin) && <StatCard label="Overdue" value={data.overdueTickets} accent={data.overdueTickets > 0 ? "text-red-600" : ""} />}
        {isAgent && <StatCard label="Assigned to Me" value={data.assignedTickets} />}
        {isAgent && <StatCard label="Unassigned (available)" value={data.unassignedTickets} />}
        {isAgent && <StatCard label="My Overdue" value={data.myOverdue} accent={data.myOverdue > 0 ? "text-red-600" : ""} />}
        {isManager && <StatCard label="SLA Compliance" value={`${data.slaCompliancePct}%`} />}
        {isAdmin && <StatCard label="Total Users" value={data.totalUsers} />}
        {isAdmin && <StatCard label="Active Users" value={data.activeUsers} />}
        {isAdmin && <StatCard label="Support Agents" value={data.agentCount} />}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
        <Card>
          <h2 className="font-semibold mb-3">Recent Tickets</h2>
          {data.recentTickets.length === 0 ? (
            <p className="text-gray-500 text-sm">No tickets yet.</p>
          ) : (
            <ul className="divide-y">
              {data.recentTickets.map((t) => (
                <li key={t.ticketId} className="py-2 flex items-center justify-between gap-2">
                  <Link to={`/tickets/${t.ticketId}`} className="text-blue-600 hover:underline truncate">{t.title}</Link>
                  <span className="flex gap-1 shrink-0">
                    <Badge color={statusColor(t.status)}>{statusLabel(t.status)}</Badge>
                    <Badge color={priorityColor(t.priority)}>{priorityLabel(t.priority)}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Link to="/tickets" className="text-blue-600 text-sm inline-block mt-3">View all tickets</Link>
        </Card>

        {(isManager || isAdmin) ? (
          <Card>
            <h2 className="font-semibold mb-2">Tickets by Status</h2>
            {Object.entries(data.byStatus || {}).map(([status, count]) => (
              <BarRow key={status} label={statusLabel(status)} count={count} max={byStatusMax} />
            ))}
            <h2 className="font-semibold mt-4 mb-2">Tickets by Priority</h2>
            {Object.entries(data.byPriority || {}).map(([priority, count]) => (
              <BarRow key={priority} label={priorityLabel(priority)} count={count} max={byPriorityMax} colorClass="bg-orange-500" />
            ))}
          </Card>
        ) : (
          <Card>
            <h2 className="font-semibold mb-2">Tickets by Status</h2>
            {Object.entries(data.byStatus || {}).map(([status, count]) => (
              <BarRow key={status} label={statusLabel(status)} count={count} max={byStatusMax} />
            ))}
            {data.overdueTickets > 0 && (
              <p className="text-sm text-red-600 mt-3">{data.overdueTickets} ticket(s) are past their SLA deadline.</p>
            )}
          </Card>
        )}
      </div>

      {(isManager || isAdmin) && data.agentWorkload && (
        <Card className="mb-6">
          <h2 className="font-semibold mb-3">Agent Workload</h2>
          {data.agentWorkload.length === 0 ? (
            <p className="text-gray-500 text-sm">No support agents yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-gray-500 border-b">
                    <th className="py-2 pr-3">Agent</th><th className="pr-3">Assigned</th><th className="pr-3">Open</th><th className="pr-3">In Progress</th><th className="pr-3">Resolved</th><th>Overdue</th>
                  </tr>
                </thead>
                <tbody>
                  {data.agentWorkload.map((a) => (
                    <tr key={a.agentId} className="border-b last:border-0">
                      <td className="py-2 pr-3 font-medium">{a.agentName}</td>
                      <td className="pr-3">{a.assigned}</td>
                      <td className="pr-3">{a.open}</td>
                      <td className="pr-3">{a.inProgress}</td>
                      <td className="pr-3">{a.resolved}</td>
                      <td className={a.overdue > 0 ? "text-red-600 font-medium" : ""}>{a.overdue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {isAdmin && data.recentActivity && (
        <Card>
          <h2 className="font-semibold mb-3">Recent Platform Activity</h2>
          <ul className="divide-y text-sm">
            {data.recentActivity.map((a) => (
              <li key={a.activityId} className="py-2 flex justify-between gap-2">
                <span><span className="font-medium">{activityLabel(a.type)}</span> <span className="text-gray-500">by {a.actorName || "System"}</span></span>
                <span className="text-gray-400 shrink-0">{formatDateTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
          {data.recentActivity.length === 0 && <p className="text-gray-500 text-sm">No activity yet.</p>}
        </Card>
      )}

      {(isManager || isAdmin) && data.overdueList && data.overdueList.length > 0 && (
        <Card className="mt-6">
          <h2 className="font-semibold mb-3 text-red-700">Overdue Tickets</h2>
          <ul className="divide-y text-sm">
            {data.overdueList.map((t) => (
              <li key={t.ticketId} className="py-2 flex justify-between gap-2">
                <Link to={`/tickets/${t.ticketId}`} className="text-blue-600 hover:underline">{t.title}</Link>
                <span className="text-gray-500">Created {formatDate(t.createdAt)} · {priorityLabel(t.priority)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
