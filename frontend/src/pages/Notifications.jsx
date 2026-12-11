import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, SecondaryButton, ErrorBox, LoadingState, Badge } from "../components/UI";
import { notificationService } from "../services/api";
import { apiErrorMessage } from "../api/client";
import { formatDateTime } from "../constants";

export default function Notifications() {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await notificationService.list();
      const all = data.notifications || [];
      setNotifications(unreadOnly ? all.filter((n) => !n.isRead) : all);
      setUnreadCount(data.unreadCount ?? all.filter((n) => !n.isRead).length);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load notifications."));
    } finally {
      setLoading(false);
    }
  }, [unreadOnly]);

  useEffect(() => { load(); }, [load]);

  const markRead = async (id) => {
    setBusy(true);
    try {
      await notificationService.markRead(id);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not mark that notification as read."));
    } finally { setBusy(false); }
  };

  const markAll = async () => {
    setBusy(true);
    try {
      await notificationService.markAllRead();
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not mark notifications as read."));
    } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h1 className="text-2xl font-bold">
          Notifications{" "}
          {unreadCount > 0 && <Badge color="red">{unreadCount} unread</Badge>}
        </h1>
        <div className="flex items-center gap-2">
          <label className="text-sm flex items-center gap-1">
            <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
            Unread only
          </label>
          <SecondaryButton onClick={markAll} disabled={busy || unreadCount === 0}>Mark all as read</SecondaryButton>
        </div>
      </div>
      <ErrorBox message={error} />
      <Card>
        {loading ? (
          <LoadingState label="Loading notifications..." />
        ) : notifications.length === 0 ? (
          <p className="text-gray-500">No notifications{unreadOnly ? " (unread)" : ""} yet.</p>
        ) : (
          <ul className="divide-y">
            {notifications.map((n) => (
              <li key={n.notificationId} className={`py-3 ${n.isRead ? "" : "bg-blue-50 -mx-2 px-2 rounded"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-sm flex items-center gap-2">
                      {n.title}
                      {!n.isRead && <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />}
                    </div>
                    <p className="text-sm text-gray-600">{n.message}</p>
                    <p className="text-xs text-gray-400 mt-1">
                      {formatDateTime(n.createdAt)}
                      {n.ticketId && (
                        <> · <Link to={`/tickets/${n.ticketId}`} className="text-blue-600">View ticket</Link></>
                      )}
                    </p>
                  </div>
                  {!n.isRead && (
                    <SecondaryButton onClick={() => markRead(n.notificationId)} disabled={busy} className="text-xs px-3 py-1">
                      Mark as read
                    </SecondaryButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
