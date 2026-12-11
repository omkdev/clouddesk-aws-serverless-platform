import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Card, Badge, Button, SecondaryButton, Input, Select, ErrorBox, SuccessBox, LoadingState } from "../components/UI";
import { userService } from "../services/api";
import { apiErrorMessage } from "../api/client";
import { ROLE_LABELS, roleLabel, formatDate } from "../constants";

export default function Users() {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  const [createForm, setCreateForm] = useState({ name: "", email: "", password: "", role: "CUSTOMER" });
  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({ name: "", role: "CUSTOMER", isActive: true });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (roleFilter) params.role = roleFilter;
      const data = await userService.list(params);
      setList(data.users || []);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load users."));
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter]);

  useEffect(() => { load(); }, [load]);

  const createUser = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await userService.create({
        name: createForm.name.trim(),
        email: createForm.email.trim(),
        password: createForm.password,
        role: createForm.role,
      });
      setSuccess("User created successfully.");
      setCreateForm({ name: "", email: "", password: "", role: "CUSTOMER" });
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not create the user."));
    } finally { setBusy(false); }
  };

  const startEdit = (target) => {
    setEditingId(target.userId);
    setEditForm({ name: target.name, role: target.role, isActive: target.isActive });
    setError("");
    setSuccess("");
  };

  const saveEdit = async (targetId) => {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const payload = { name: editForm.name.trim() };
      if (isAdmin) {
        payload.role = editForm.role;
        payload.isActive = editForm.isActive;
      }
      await userService.update(targetId, payload);
      setSuccess("User updated successfully.");
      setEditingId(null);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not update the user."));
    } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h1 className="text-2xl font-bold">Users</h1>
        {isAdmin && (
          <Button onClick={() => setShowCreate(!showCreate)}>{showCreate ? "Cancel" : "Create User"}</Button>
        )}
      </div>
      {!isAdmin && (
        <p className="text-sm text-gray-500 mb-3">You can view users and agent workloads. Only administrators can create or edit accounts.</p>
      )}
      <ErrorBox message={error} />
      <SuccessBox message={success} />

      {isAdmin && showCreate && (
        <Card className="mb-4">
          <h2 className="font-semibold mb-3">Create a new user</h2>
          <form onSubmit={createUser}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Full name" value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} required />
              <Input label="Email" type="email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} required />
              <Input label="Password" type="password" value={createForm.password} onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} required />
              <Select label="Role" value={createForm.role} onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}>
                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </div>
            <Button disabled={busy}>{busy ? "Creating..." : "Create User"}</Button>
          </form>
        </Card>
      )}

      <Card className="mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Search by name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select label="Role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="">All roles</option>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Select>
        </div>
      </Card>

      <Card>
        {loading ? (
          <LoadingState label="Loading users..." />
        ) : list.length === 0 ? (
          <p className="text-gray-500">No users found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="py-2 pr-3">Name</th><th className="pr-3">Email</th><th className="pr-3">Role</th><th className="pr-3">Status</th><th className="pr-3">Created</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.userId} className="border-b last:border-0 align-top">
                    <td className="py-2 pr-3 font-medium">{u.name}{u.userId === user.userId && <span className="text-gray-400 text-xs"> (you)</span>}</td>
                    <td className="pr-3">{u.email}</td>
                    <td className="pr-3"><Badge color={u.role === "ADMIN" ? "red" : u.role === "MANAGER" ? "blue" : "gray"}>{roleLabel(u.role)}</Badge></td>
                    <td className="pr-3">{u.isActive ? <Badge color="green">Active</Badge> : <Badge color="gray">Inactive</Badge>}</td>
                    <td className="pr-3">{formatDate(u.createdAt)}</td>
                    <td>
                      {isAdmin ? (
                        editingId === u.userId ? (
                          <span className="flex gap-1">
                            <SecondaryButton onClick={() => saveEdit(u.userId)} disabled={busy} className="text-xs px-3 py-1">Save</SecondaryButton>
                            <SecondaryButton onClick={() => setEditingId(null)} disabled={busy} className="text-xs px-3 py-1">Cancel</SecondaryButton>
                          </span>
                        ) : (
                          <SecondaryButton onClick={() => startEdit(u)} className="text-xs px-3 py-1">Edit</SecondaryButton>
                        )
                      ) : (
                        <span className="text-gray-400 text-xs">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {isAdmin && list.filter((u) => editingId === u.userId).map((u) => (
          <div key={`edit-${u.userId}`} className="mt-4 border rounded p-4 bg-gray-50">
            <h3 className="font-medium mb-2">Editing {u.name} ({u.email})</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input label="Name" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
              <Select label="Role" value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}>
                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
              <Select label="Account status" value={editForm.isActive ? "active" : "inactive"} onChange={(e) => setEditForm({ ...editForm, isActive: e.target.value === "active" })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </div>
            <p className="text-xs text-gray-500">
              The last active administrator cannot be deactivated or demoted. Role changes take effect immediately.
            </p>
          </div>
        ))}
      </Card>
    </div>
  );
}
