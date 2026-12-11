import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, Badge, Button, Input, Select, ErrorBox, LoadingState, downloadBlob } from "../components/UI";
import { reportService, settingsService } from "../services/api";
import { apiErrorMessage } from "../api/client";
import {
  STATUSES, PRIORITIES, statusLabel, priorityLabel, formatHours, formatDate, statusColor, priorityColor,
} from "../constants";

function StatCard({ label, value, accent }) {
  return (
    <Card>
      <div className="text-gray-500 text-sm">{label}</div>
      <div className={`text-2xl font-bold ${accent || ""}`}>{value}</div>
    </Card>
  );
}

function Breakdown({ title, entries, labelFor }) {
  const max = Math.max(1, ...entries.map(([, c]) => c));
  return (
    <Card>
      <h2 className="font-semibold mb-2">{title}</h2>
      {entries.length === 0 ? (
        <p className="text-gray-500 text-sm">No data for the selected filters.</p>
      ) : (
        entries.map(([key, count]) => (
          <div key={key} className="flex items-center gap-2 text-sm py-1">
            <span className="w-36 shrink-0 text-gray-600">{labelFor(key)}</span>
            <div className="flex-1 bg-gray-100 rounded h-4 overflow-hidden">
              <div className="h-4 bg-blue-500" style={{ width: `${Math.round((count / max) * 100)}%` }} />
            </div>
            <span className="w-10 text-right font-medium">{count}</span>
          </div>
        ))
      )}
    </Card>
  );
}

export default function Reports() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [categories, setCategories] = useState([]);
  const [filters, setFilters] = useState({
    from: "", to: "", status: "", priority: "", category: "", agentId: "",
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
      setReport(await reportService.get(filters));
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load reports."));
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => { load(); }, [load]);

  const upd = (key, value) => setFilters((f) => ({ ...f, [key]: value }));

  const exportCsv = async () => {
    setExporting(true);
    setError("");
    try {
      const blob = await reportService.exportCsv(filters);
      downloadBlob(blob, "clouddesk-report.csv");
    } catch (err) {
      setError(apiErrorMessage(err, "Could not export the report."));
    } finally {
      setExporting(false);
    }
  };

  const summary = report?.summary || {};
  const overTimeDates = [...new Set([
    ...(report?.createdOverTime || []).map((r) => r.date),
    ...(report?.resolvedOverTime || []).map((r) => r.date),
  ])].sort();
  const createdMap = Object.fromEntries((report?.createdOverTime || []).map((r) => [r.date, r.count]));
  const resolvedMap = Object.fromEntries((report?.resolvedOverTime || []).map((r) => [r.date, r.count]));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h1 className="text-2xl font-bold">Reports &amp; Analytics</h1>
        <Button onClick={exportCsv} disabled={exporting || loading}>
          {exporting ? "Exporting..." : "Export CSV"}
        </Button>
      </div>
      <ErrorBox message={error} />

      <Card className="mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <Input label="From date" type="date" value={filters.from} onChange={(e) => upd("from", e.target.value)} />
          <Input label="To date" type="date" value={filters.to} onChange={(e) => upd("to", e.target.value)} />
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
          <Select label="Agent" value={filters.agentId} onChange={(e) => upd("agentId", e.target.value)}>
            <option value="">All agents</option>
            {(report?.agents || []).map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
          </Select>
        </div>
      </Card>

      {loading ? (
        <LoadingState label="Loading report..." />
      ) : !report ? (
        <p className="text-gray-500">No report data available.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
            <StatCard label="Tickets (filtered)" value={summary.totalTickets ?? 0} />
            <StatCard label="Resolved" value={summary.resolvedCount ?? 0} />
            <StatCard label="Avg Resolution Time" value={formatHours(summary.avgResolutionHours)} />
            <StatCard label="SLA Compliance" value={`${summary.slaCompliancePct ?? 100}%`} />
            <StatCard label="Overdue" value={summary.overdueCount ?? 0} accent={summary.overdueCount > 0 ? "text-red-600" : ""} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
            <Breakdown title="Tickets by Status" entries={Object.entries(report.byStatus || {})} labelFor={statusLabel} />
            <Breakdown title="Tickets by Priority" entries={Object.entries(report.byPriority || {})} labelFor={priorityLabel} />
            <Breakdown title="Tickets by Category" entries={Object.entries(report.byCategory || {})} labelFor={(k) => k} />
          </div>

          <Card className="mb-6">
            <h2 className="font-semibold mb-3">Tickets Over Time</h2>
            {overTimeDates.length === 0 ? (
              <p className="text-gray-500 text-sm">No tickets in this period.</p>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b"><th className="py-2 pr-3">Date</th><th className="pr-3">Created</th><th>Resolved</th></tr>
                  </thead>
                  <tbody>
                    {overTimeDates.map((date) => (
                      <tr key={date} className="border-b last:border-0">
                        <td className="py-1 pr-3">{date}</td>
                        <td className="pr-3">{createdMap[date] || 0}</td>
                        <td>{resolvedMap[date] || 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="mb-6">
            <h2 className="font-semibold mb-3">Agent Performance</h2>
            {(report.agentPerformance || []).length === 0 ? (
              <p className="text-gray-500 text-sm">No agents found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 border-b">
                      <th className="py-2 pr-3">Agent</th><th className="pr-3">Assigned</th><th className="pr-3">Resolved</th><th className="pr-3">Avg Resolution</th><th>Overdue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.agentPerformance.map((a) => (
                      <tr key={a.agentId} className="border-b last:border-0">
                        <td className="py-2 pr-3 font-medium">{a.agentName}</td>
                        <td className="pr-3">{a.assigned}</td>
                        <td className="pr-3">{a.resolved}</td>
                        <td className="pr-3">{formatHours(a.avgResolutionHours)}</td>
                        <td className={a.overdue > 0 ? "text-red-600 font-medium" : ""}>{a.overdue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="font-semibold mb-3">Overdue Tickets ({report.overdueTickets?.length || 0})</h2>
            {(report.overdueTickets || []).length === 0 ? (
              <p className="text-gray-500 text-sm">Nothing is overdue in this period. Nice work.</p>
            ) : (
              <ul className="divide-y text-sm">
                {report.overdueTickets.map((t) => (
                  <li key={t.ticketId} className="py-2 flex flex-wrap justify-between gap-2">
                    <Link to={`/tickets/${t.ticketId}`} className="text-blue-600 hover:underline">{t.title}</Link>
                    <span className="flex items-center gap-2 text-gray-500">
                      <Badge color={statusColor(t.status)}>{statusLabel(t.status)}</Badge>
                      <Badge color={priorityColor(t.priority)}>{priorityLabel(t.priority)}</Badge>
                      <span>Created {formatDate(t.createdAt)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
