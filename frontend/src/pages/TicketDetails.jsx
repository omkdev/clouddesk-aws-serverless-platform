import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ticketService, commentService, attachmentService, activityService, userService, fileToBase64, validateAttachmentFile } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { Card, Badge, Button, SecondaryButton, ErrorBox, SuccessBox, LoadingState, Textarea } from "../components/UI";
import { apiErrorMessage } from "../api/client";
import {
  STATUSES, PRIORITIES, statusLabel, priorityLabel, roleLabel, statusColor, priorityColor,
  formatDateTime, activityLabel,
} from "../constants";

function AttachmentLinks({ attachments }) {
  if (!attachments || attachments.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-2">
      {attachments.map((a) => (
        <a
          key={a.attachmentId}
          href={a.downloadUrl || attachmentService.downloadUrl(a.attachmentId)}
          className="text-xs text-blue-600 border border-blue-200 rounded px-2 py-1 hover:bg-blue-50"
          download={a.fileName}
        >
          {a.fileName} ({Math.round((a.size || 0) / 1024)} KB)
        </a>
      ))}
    </div>
  );
}

export default function TicketDetails() {
  const { id } = useParams();
  const { user } = useAuth();
  const [ticket, setTicket] = useState(null);
  const [comments, setComments] = useState([]);
  const [ticketAttachments, setTicketAttachments] = useState([]);
  const [activities, setActivities] = useState([]);
  const [agents, setAgents] = useState([]);
  const [comment, setComment] = useState("");
  const [isInternal, setIsInternal] = useState(false);
  const [files, setFiles] = useState([]);
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [notFound, setNotFound] = useState(false);

  const load = async () => {
    setError("");
    try {
      const t = await ticketService.get(id);
      setTicket(t);
      setStatus(t.status);
      setPriority(t.priority);
      setAssigneeId(t.assigneeId || "");
      const commentData = await commentService.list(id);
      setComments(commentData.comments || []);
      setTicketAttachments(commentData.ticketAttachments || t.attachments || []);
      try {
        const act = await activityService.list({ ticketId: id, limit: 100 });
        setActivities(act.activities || []);
      } catch {
        setActivities([]);
      }
      setNotFound(false);
    } catch (err) {
      if (err.response && err.response.status === 404) {
        setNotFound(true);
      } else {
        setError(apiErrorMessage(err, "Could not load this ticket."));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [id]);

  useEffect(() => {
    if (user?.role === "MANAGER" || user?.role === "ADMIN") {
      (async () => {
        try {
          const [agentData, managerData] = await Promise.all([
            userService.list({ role: "SUPPORT_AGENT" }),
            userService.list({ role: "MANAGER" }),
          ]);
          setAgents([...(agentData.users || []), ...(managerData.users || [])]);
        } catch { setAgents([]); }
      })();
    }
  }, [user?.role]);

  if (loading) return <LoadingState label="Loading ticket..." />;
  if (notFound) {
    return (
      <Card>
        <h1 className="text-xl font-bold mb-2">Ticket not found</h1>
        <p className="text-gray-600 mb-4">This ticket does not exist or you do not have access to it.</p>
        <Link to="/tickets" className="text-blue-600">Back to tickets</Link>
      </Card>
    );
  }
  if (!ticket) {
    return (
      <>
        <ErrorBox message={error} />
        <Link to="/tickets" className="text-blue-600">Back to tickets</Link>
      </>
    );
  }

  const isCustomer = user?.role === "CUSTOMER";
  const isAgent = user?.role === "SUPPORT_AGENT";
  const isPrivileged = user?.role === "MANAGER" || user?.role === "ADMIN";
  const isAssignee = ticket.assigneeId === user?.userId;
  const canClaim = isAgent && !ticket.assigneeId;
  const canUpdateStaff = isPrivileged || (isAgent && isAssignee);
  const canReopen = isCustomer && ticket.status === "RESOLVED";

  const runAction = async (fn, successMessage) => {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await fn();
      setSuccess(successMessage);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "That action failed."));
    } finally {
      setBusy(false);
    }
  };

  const saveUpdate = () => runAction(async () => {
    const payload = {};
    if (status !== ticket.status) payload.status = status;
    if (priority !== ticket.priority) payload.priority = priority;
    if (isPrivileged && (assigneeId || null) !== (ticket.assigneeId || null)) {
      payload.assigneeId = assigneeId || null;
    }
    if (Object.keys(payload).length === 0) throw new Error("Nothing changed to save.");
    await ticketService.update(id, payload);
  }, "Ticket updated successfully.");

  const claim = () => runAction(() => ticketService.claim(id), "Ticket claimed. It is now assigned to you.");
  const reopen = () => runAction(() => ticketService.reopen(id), "Ticket reopened.");

  const onFiles = (e) => {
    const selected = Array.from(e.target.files || []);
    for (const f of selected) {
      const problem = validateAttachmentFile(f);
      if (problem) { setError(`${f.name}: ${problem}`); return; }
    }
    setFiles(selected);
    setError("");
  };

  const submitComment = async (e) => {
    e.preventDefault();
    if (!comment.trim() && files.length === 0) {
      setError("Write a message or attach a file first.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const attachmentIds = [];
      for (const f of files) {
        const dataBase64 = await fileToBase64(f);
        const att = await attachmentService.upload(id, {
          fileName: f.name,
          contentType: f.type,
          dataBase64,
        });
        attachmentIds.push(att.attachmentId);
      }
      await commentService.create(id, {
        content: comment.trim() || "Attached file(s)",
        isInternal,
        attachmentIds,
      });
      setComment("");
      setFiles([]);
      setIsInternal(false);
      setSuccess(isInternal ? "Internal note added." : "Reply sent.");
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not send your reply."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl">
      <Link to="/tickets" className="text-blue-600 text-sm">← Back to tickets</Link>
      <h1 className="text-2xl font-bold mt-2 mb-2">{ticket.title}</h1>
      <ErrorBox message={error} />
      <SuccessBox message={success} />

      <Card className="mb-4">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2 text-sm">
          <div><span className="text-gray-500">Status:</span> <Badge color={statusColor(ticket.status)}>{statusLabel(ticket.status)}</Badge></div>
          <div><span className="text-gray-500">Priority:</span> <Badge color={priorityColor(ticket.priority)}>{priorityLabel(ticket.priority)}</Badge></div>
          <div><span className="text-gray-500">Category:</span> {ticket.category}</div>
          <div><span className="text-gray-500">Customer:</span> {ticket.customerName || ticket.customerEmail || ticket.customerId}</div>
          <div><span className="text-gray-500">Assignee:</span> {ticket.assigneeName || (ticket.assigneeId ? ticket.assigneeId : <span className="text-amber-600 font-medium">Unassigned</span>)}</div>
          <div><span className="text-gray-500">Created:</span> {formatDateTime(ticket.createdAt)}</div>
          <div><span className="text-gray-500">Last updated:</span> {formatDateTime(ticket.updatedAt)}</div>
          <div className={ticket.isOverdue ? "text-red-600 font-medium" : ""}>
            <span className="text-gray-500">SLA deadline:</span> {formatDateTime(ticket.slaDeadline)}
            {ticket.isOverdue && " (overdue)"}
          </div>
          {ticket.resolvedAt && <div><span className="text-gray-500">Resolved:</span> {formatDateTime(ticket.resolvedAt)}</div>}
        </div>
        <p className="text-sm mt-3 whitespace-pre-wrap">{ticket.description}</p>
        <AttachmentLinks attachments={ticketAttachments} />

        <div className="mt-4 flex flex-wrap gap-2 items-center border-t pt-3">
          {canClaim && <Button onClick={claim} disabled={busy}>Claim Ticket</Button>}
          {canReopen && <Button onClick={reopen} disabled={busy}>Reopen Ticket</Button>}
          {canUpdateStaff && (
            <>
              <select className="border rounded px-2 py-2 bg-white" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
                {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
              </select>
              <select className="border rounded px-2 py-2 bg-white" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
                {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}
              </select>
              {isPrivileged && (
                <select className="border rounded px-2 py-2 bg-white" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} aria-label="Assignee">
                  <option value="">Unassigned</option>
                  {agents.map((a) => (
                    <option key={a.userId} value={a.userId}>{a.name} ({roleLabel(a.role)})</option>
                  ))}
                </select>
              )}
              <Button onClick={saveUpdate} disabled={busy}>{busy ? "Saving..." : "Update"}</Button>
            </>
          )}
          {isAgent && !ticket.assigneeId && !canClaim && null}
          {isAgent && ticket.assigneeId && !isAssignee && (
            <span className="text-sm text-gray-500">This ticket is assigned to another agent. Only managers/admins can reassign it.</span>
          )}
          {isAgent && !ticket.assigneeId && (
            <span className="text-sm text-gray-500">Claim this ticket to update its status and reply.</span>
          )}
        </div>
      </Card>

      <Card className="mb-4">
        <h2 className="font-semibold mb-3">Conversation</h2>
        {comments.length === 0 ? (
          <p className="text-gray-500 text-sm">No comments yet.</p>
        ) : (
          <ul className="space-y-3">
            {comments.map((c) => (
              <li
                key={c.commentId}
                className={`rounded border p-3 text-sm ${c.isInternal ? "bg-yellow-50 border-yellow-200" : "bg-gray-50 border-gray-100"}`}
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="font-medium">{c.authorName || c.authorId}</span>
                  {c.authorRole && <Badge>{roleLabel(c.authorRole)}</Badge>}
                  {c.isInternal && <Badge color="yellow">Internal note</Badge>}
                  <span className="text-xs text-gray-400">{formatDateTime(c.createdAt)}</span>
                </div>
                <div className="whitespace-pre-wrap">{c.content}</div>
                <AttachmentLinks attachments={c.attachments} />
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={submitComment} className="mt-4 border-t pt-3">
          <Textarea
            label={isInternal ? "Internal note (visible to support team only)" : "Add a reply"}
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={isCustomer ? "Write your reply..." : "Write a reply for the customer..."}
          />
          {!isCustomer && (
            <label className="flex items-center gap-2 text-sm mb-3">
              <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
              Internal note (customers cannot see this)
            </label>
          )}
          <div className="mb-3">
            <label className="block text-sm font-medium mb-1">Attachments (optional, max 10MB each)</label>
            <input type="file" multiple onChange={onFiles} />
            {files.length > 0 && (
              <p className="text-xs text-gray-500 mt-1">{files.map((f) => f.name).join(", ")}</p>
            )}
          </div>
          <Button disabled={busy}>{busy ? "Sending..." : isInternal ? "Add internal note" : "Send reply"}</Button>
        </form>
      </Card>

      <Card>
        <h2 className="font-semibold mb-3">Ticket History</h2>
        {activities.length === 0 ? (
          <p className="text-gray-500 text-sm">No history recorded yet.</p>
        ) : (
          <ul className="divide-y text-sm">
            {activities.map((a) => (
              <li key={a.activityId} className="py-2">
                <span className="font-medium">{activityLabel(a.type)}</span>
                <span className="text-gray-500"> · {a.actorName || "System"} · {formatDateTime(a.createdAt)}</span>
                {a.details && Object.keys(a.details).length > 0 && (
                  <span className="block text-xs text-gray-400">
                    {Object.entries(a.details).map(([k, v]) => `${k}: ${String(v)}`).join(" · ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
