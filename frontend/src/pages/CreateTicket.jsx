import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ticketService, settingsService, attachmentService, fileToBase64, validateAttachmentFile } from "../services/api";
import { Input, Textarea, Select, Button, Card, ErrorBox, SuccessBox, LoadingState } from "../components/UI";
import { apiErrorMessage } from "../api/client";
import { PRIORITIES, priorityLabel } from "../constants";

export default function CreateTicket() {
  const [form, setForm] = useState({ title: "", description: "", category: "", priority: "MEDIUM" });
  const [categories, setCategories] = useState([]);
  const [priorities, setPriorities] = useState(PRIORITIES);
  const [file, setFile] = useState(null);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [loading, setLoading] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const nav = useNavigate();

  useEffect(() => {
    (async () => {
      try {
        const data = await settingsService.get();
        const settings = data.settings || {};
        setCategories(settings.categories || ["General"]);
        setPriorities(settings.priorities?.length ? settings.priorities : PRIORITIES);
        setForm((f) => ({ ...f, category: (settings.categories || ["General"])[0] }));
      } catch {
        setCategories(["General"]);
      } finally {
        setSettingsLoading(false);
      }
    })();
  }, []);

  const upd = (k, v) => setForm({ ...form, [k]: v });

  const onFile = (e) => {
    const selected = e.target.files?.[0] || null;
    setFile(selected);
    if (selected) {
      const problem = validateAttachmentFile(selected);
      setError(problem || "");
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setWarning("");
    if (file) {
      const problem = validateAttachmentFile(file);
      if (problem) { setError(problem); return; }
    }
    setLoading(true);
    try {
      const ticket = await ticketService.create({
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        priority: form.priority,
      });
      if (file) {
        try {
          const dataBase64 = await fileToBase64(file);
          await attachmentService.upload(ticket.ticketId, {
            fileName: file.name,
            contentType: file.type,
            dataBase64,
          });
        } catch (uploadErr) {
          setWarning(`Your ticket was created, but the attachment failed to upload: ${apiErrorMessage(uploadErr)}`);
          nav(`/tickets/${ticket.ticketId}`);
          return;
        }
      }
      nav(`/tickets/${ticket.ticketId}`);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not create the ticket."));
    } finally {
      setLoading(false);
    }
  };

  if (settingsLoading) return <LoadingState label="Loading ticket form..." />;

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold mb-4">Create Ticket</h1>
      <Card>
        <ErrorBox message={error} />
        <SuccessBox message={warning} />
        <form onSubmit={submit}>
          <Input label="Subject" value={form.title} onChange={(e) => upd("title", e.target.value)} required minLength={3} />
          <Textarea label="Description" rows={5} value={form.description} onChange={(e) => upd("description", e.target.value)} required minLength={10} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select label="Category" value={form.category} onChange={(e) => upd("category", e.target.value)}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
            <Select label="Priority" value={form.priority} onChange={(e) => upd("priority", e.target.value)}>
              {priorities.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}
            </Select>
          </div>
          <div className="mb-4">
            <label className="block text-sm font-medium mb-1">Attachment (optional, max 10MB)</label>
            <input type="file" onChange={onFile} />
            {file && <p className="text-xs text-gray-500 mt-1">{file.name} ({Math.round(file.size / 1024)} KB)</p>}
          </div>
          <Button disabled={loading}>{loading ? "Submitting..." : "Submit"}</Button>
        </form>
      </Card>
    </div>
  );
}
