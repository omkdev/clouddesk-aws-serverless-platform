import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card, Badge, Input, Select, SecondaryButton, ErrorBox, LoadingState } from "../components/UI";
import { ticketService, settingsService } from "../services/api";
import { apiErrorMessage } from "../api/client";
import {
  STATUSES, PRIORITIES, statusLabel, priorityLabel, statusColor, priorityColor, formatDate,
} from "../constants";

export default function Tickets() {
  const { user } = useAuth();
  const [tickets, setTickets] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [categories, setCategories] = useState([]);
  const [filters, setFilters] = useState({
    search: "", status: "", priority: "", category: "",
    from: "", to: "", sort: "createdAt", order: "desc", scope: "all",
  });

  useEffect(() => {
    settingsService.get()
      .then((d) => setCategories(d.settings?.categories || []))
      .catch(() => setCategories([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = { ...filters, page: pagination.page, limit: 20 };
      const data = await ticketService.list(params);
      setTickets(data.tickets || []);
      setPagination(data.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load tickets."));
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }, [filters, pagination.page]);

  useEffect(() => { load(); }, [load]);

  const upd = (key, value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPagination((p) => ({ ...p, page: 1 }));
  };

  const isAgent = user?.role === "SUPPORT_AGENT";

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold">Tickets</h1>
        {user?.role === "CUSTOMER" && (
          <Link to="/tickets/new" className="px-4 py-2 bg-blue-600 text-white rounded text-sm">New Ticket</Link>
        )}
      </div>
      <ErrorBox message={error} />

      <Card className="mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input label="Search" placeholder="Search title or description" value={filters.search} onChange={(e) => upd("search", e.target.value)} />
          <Select label="Status" value={filters.status} onChange={(e) => upd("status", e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </Select>
          <Select label="Priority" value={filters.priority} onChange={(e) => upd("priority", e.target.value)}>
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}
          </Select>
          <Select label="Category" value={filters.category} onChange={(e) => upd("category", e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Input label="Created from" type="date" value={filters.from} onChange={(e) => upd("from", e.target.value)} />
          <Input label="Created to" type="date" value={filters.to} onChange={(e) => upd("to", e.target.value)} />
          <Select label="Sort by" value={`${filters.sort}:${filters.order}`} onChange={(e) => {
            const [sort, order] = e.target.value.split(":");
            setFilters((f) => ({ ...f, sort, order }));
            setPagination((p) => ({ ...p, page: 1 }));
          }}>
            <option value="createdAt:desc">Newest first</option>
            <option value="createdAt:asc">Oldest first</option>
            <option value="updatedAt:desc">Recently updated</option>
            <option value="slaDeadline:asc">SLA deadline (soonest)</option>
            <option value="priority:asc">Priority (highest first)</option>
          </Select>
          {isAgent && (
            <Select label="Show" value={filters.scope} onChange={(e) => upd("scope", e.target.value)}>
              <option value="all">Mine + unassigned</option>
              <option value="mine">Assigned to me</option>
              <option value="unassigned">Unassigned (claimable)</option>
            </Select>
          )}
        </div>
      </Card>

      <Card>
        {loading ? (
          <LoadingState label="Loading tickets..." />
        ) : tickets.length === 0 ? (
          <p className="text-gray-500">No tickets match your filters.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[720px]">
                <thead>
                  <tr className="text-left text-gray-500 border-b">
                    <th className="py-2 pr-3">Title</th>
                    <th className="pr-3">Category</th>
                    <th className="pr-3">Status</th>
                    <th className="pr-3">Priority</th>
                    <th className="pr-3">Assignee</th>
                    <th className="pr-3">SLA Deadline</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((t) => (
                    <tr key={t.ticketId} className="border-b last:border-0">
                      <td className="py-2 pr-3">
                        <Link to={`/tickets/${t.ticketId}`} className="text-blue-600 hover:underline">{t.title}</Link>
                        {t.isOverdue && <span className="ml-2"><Badge color="red">Overdue</Badge></span>}
                      </td>
                      <td className="pr-3">{t.category}</td>
                      <td className="pr-3"><Badge color={statusColor(t.status)}>{statusLabel(t.status)}</Badge></td>
                      <td className="pr-3"><Badge color={priorityColor(t.priority)}>{priorityLabel(t.priority)}</Badge></td>
                      <td className="pr-3">{t.assigneeName || <span className="text-gray-400">Unassigned</span>}</td>
                      <td className="pr-3">{formatDate(t.slaDeadline)}</td>
                      <td>{formatDate(t.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between mt-4 text-sm text-gray-600">
              <span>Page {pagination.page} of {pagination.totalPages} · {pagination.total} ticket(s)</span>
              <span className="flex gap-2">
                <SecondaryButton
                  onClick={() => setPagination((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}
                  disabled={pagination.page <= 1 || loading}
                >
                  Previous
                </SecondaryButton>
                <SecondaryButton
                  onClick={() => setPagination((p) => ({ ...p, page: Math.min(p.totalPages, p.page + 1) }))}
                  disabled={pagination.page >= pagination.totalPages || loading}
                >
                  Next
                </SecondaryButton>
              </span>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
