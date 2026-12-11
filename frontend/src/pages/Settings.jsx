import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Card, Input, Textarea, Button, ErrorBox, SuccessBox, LoadingState, Badge } from "../components/UI";
import { authService, settingsService } from "../services/api";
import { apiErrorMessage } from "../api/client";
import { roleLabel, PRIORITIES, priorityLabel } from "../constants";

export default function Settings() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  const [settings, setSettings] = useState(null);
  const [adminForm, setAdminForm] = useState({ categoriesText: "", appName: "", priorities: [], slaHours: {} });
  const [settingsError, setSettingsError] = useState("");
  const [settingsSuccess, setSettingsSuccess] = useState("");
  const [settingsBusy, setSettingsBusy] = useState(false);

  useEffect(() => { setName(user?.name || ""); }, [user?.name]);

  useEffect(() => {
    if (user?.role === "ADMIN") {
      settingsService.get()
        .then((d) => {
          const s = d.settings || {};
          setSettings(s);
          setAdminForm({
            categoriesText: (s.categories || []).join("\n"),
            appName: s.appName || "CloudDesk",
            priorities: s.priorities || [...PRIORITIES],
            slaHours: s.slaHours || {},
          });
        })
        .catch(() => setSettings(null));
    }
  }, [user?.role]);

  const saveProfile = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await authService.updateProfile({ name: name.trim() });
      await refreshUser();
      setSuccess("Profile updated successfully.");
    } catch (err) {
      setError(apiErrorMessage(err, "Could not update your profile."));
    } finally { setBusy(false); }
  };

  const savePassword = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await authService.changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess("Password changed successfully.");
    } catch (err) {
      setError(apiErrorMessage(err, "Could not change your password."));
    } finally { setBusy(false); }
  };

  const togglePriority = (p) => {
    setAdminForm((f) => ({
      ...f,
      priorities: f.priorities.includes(p) ? f.priorities.filter((x) => x !== p) : [...f.priorities, p],
    }));
  };

  const saveAdminSettings = async (e) => {
    e.preventDefault();
    setSettingsBusy(true);
    setSettingsError("");
    setSettingsSuccess("");
    try {
      const categories = adminForm.categoriesText.split("\n").map((c) => c.trim()).filter(Boolean);
      const slaHours = {};
      for (const p of PRIORITIES) {
        const v = Number(adminForm.slaHours[p]);
        if (adminForm.slaHours[p] !== undefined && adminForm.slaHours[p] !== "") slaHours[p] = v;
      }
      const data = await settingsService.update({
        categories,
        priorities: adminForm.priorities,
        slaHours,
        appName: adminForm.appName.trim(),
      });
      setSettings(data.settings);
      setAdminForm((f) => ({
        ...f,
        categoriesText: (data.settings.categories || []).join("\n"),
        priorities: data.settings.priorities || f.priorities,
        slaHours: data.settings.slaHours || f.slaHours,
        appName: data.settings.appName || f.appName,
      }));
      setSettingsSuccess("Settings saved. New tickets will use the updated categories and SLA rules.");
    } catch (err) {
      setSettingsError(apiErrorMessage(err, "Could not save settings."));
    } finally { setSettingsBusy(false); }
  };

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold mb-4">Settings</h1>
      <ErrorBox message={error} />
      <SuccessBox message={success} />

      <Card className="mb-4">
        <h2 className="font-semibold mb-3">Profile</h2>
        <form onSubmit={saveProfile}>
          <Input label="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input label="Email" value={user?.email || ""} disabled readOnly />
          <div className="mb-3 flex items-center gap-2">
            <span className="text-sm font-medium">Role:</span>
            <Badge color="blue">{roleLabel(user?.role)}</Badge>
          </div>
          <Button disabled={busy}>{busy ? "Saving..." : "Save profile"}</Button>
        </form>
      </Card>

      <Card className="mb-4">
        <h2 className="font-semibold mb-3">Change Password</h2>
        <form onSubmit={savePassword}>
          <Input label="Current password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required autoComplete="current-password" />
          <Input label="New password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required autoComplete="new-password" />
          <p className="text-xs text-gray-500 -mt-2 mb-3">At least 8 characters, with a letter and a number.</p>
          <Input label="Confirm new password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required autoComplete="new-password" />
          <Button disabled={busy}>{busy ? "Changing..." : "Change password"}</Button>
        </form>
      </Card>

      {user?.role === "ADMIN" && (
        <Card>
          <h2 className="font-semibold mb-1">Application Settings (Admin)</h2>
          <p className="text-sm text-gray-500 mb-3">Changes apply to newly created tickets immediately.</p>
          <ErrorBox message={settingsError} />
          <SuccessBox message={settingsSuccess} />
          {!settings ? (
            <LoadingState label="Loading settings..." />
          ) : (
            <form onSubmit={saveAdminSettings}>
              <Input label="Application name" value={adminForm.appName} onChange={(e) => setAdminForm({ ...adminForm, appName: e.target.value })} required />
              <Textarea
                label="Ticket categories (one per line)"
                rows={4}
                value={adminForm.categoriesText}
                onChange={(e) => setAdminForm({ ...adminForm, categoriesText: e.target.value })}
                required
              />
              <div className="mb-3">
                <span className="block text-sm font-medium mb-1">Enabled priorities</span>
                <div className="flex flex-wrap gap-3">
                  {PRIORITIES.map((p) => (
                    <label key={p} className="flex items-center gap-1 text-sm">
                      <input type="checkbox" checked={adminForm.priorities.includes(p)} onChange={() => togglePriority(p)} />
                      {priorityLabel(p)}
                    </label>
                  ))}
                </div>
              </div>
              <div className="mb-4">
                <span className="block text-sm font-medium mb-1">SLA deadlines (hours per priority)</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {PRIORITIES.map((p) => (
                    <Input
                      key={p}
                      label={priorityLabel(p)}
                      type="number"
                      min="1"
                      step="1"
                      value={adminForm.slaHours[p] ?? ""}
                      onChange={(e) => setAdminForm((f) => ({ ...f, slaHours: { ...f.slaHours, [p]: e.target.value } }))}
                    />
                  ))}
                </div>
              </div>
              <Button disabled={settingsBusy}>{settingsBusy ? "Saving..." : "Save application settings"}</Button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
