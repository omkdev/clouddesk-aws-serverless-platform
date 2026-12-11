import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, SecondaryButton, ErrorBox, LoadingState } from "../components/UI";
import { activityService } from "../services/api";
import { apiErrorMessage } from "../api/client";
import { activityLabel, formatDateTime } from "../constants";

export default function Activity() {
  const [list, setList] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await activityService.list({ page: pagination.page, limit: 25 });
      setList(data.activities || []);
      setPagination(data.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load activity history."));
    } finally {
      setLoading(false);
    }
  }, [pagination.page]);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">Activity History</h1>
      <ErrorBox message={error} />
      <Card>
        {loading ? (
          <LoadingState label="Loading activity..." />
        ) : list.length === 0 ? (
          <p className="text-gray-500">No activity recorded yet.</p>
        ) : (
          <>
            <ul className="divide-y text-sm">
              {list.map((a) => (
                <li key={a.activityId} className="py-2">
                  <div className="font-medium">{activityLabel(a.type)}</div>
                  <div className="text-gray-500">
                    {a.actorName || "System"} · {formatDateTime(a.createdAt)}
                    {a.ticketId && (
                      <> · <Link to={`/tickets/${a.ticketId}`} className="text-blue-600">View ticket</Link></>
                    )}
                  </div>
                  {a.details && Object.keys(a.details).length > 0 && (
                    <div className="text-xs text-gray-400">
                      {Object.entries(a.details).map(([k, v]) => `${k}: ${String(v)}`).join(" · ")}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between mt-4 text-sm text-gray-600">
              <span>Page {pagination.page} of {pagination.totalPages} · {pagination.total} entries</span>
              <span className="flex gap-2">
                <SecondaryButton onClick={() => setPagination((p) => ({ ...p, page: Math.max(1, p.page - 1) }))} disabled={pagination.page <= 1}>
                  Previous
                </SecondaryButton>
                <SecondaryButton onClick={() => setPagination((p) => ({ ...p, page: Math.min(p.totalPages, p.page + 1) }))} disabled={pagination.page >= pagination.totalPages}>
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
