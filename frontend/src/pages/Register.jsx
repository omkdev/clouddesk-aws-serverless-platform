import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Input, Button, ErrorBox } from "../components/UI";
import { apiErrorMessage } from "../api/client";

export default function Register() {
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { register } = useAuth();
  const nav = useNavigate();
  const upd = (k, v) => setForm({ ...form, [k]: v });

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (form.password !== form.confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (!terms) {
      setError("Please accept the terms of service to continue.");
      return;
    }
    setLoading(true);
    try {
      await register({ name: form.name.trim(), email: form.email.trim(), password: form.password });
      nav("/", { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err, "Registration failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <form onSubmit={submit} className="bg-white p-8 rounded shadow w-full max-w-md">
        <h1 className="text-2xl font-bold mb-4">Create your account</h1>
        <p className="text-sm text-gray-500 mb-4">New accounts are created as customers. Support roles are assigned by an administrator.</p>
        <ErrorBox message={error} />
        <Input label="Full name" value={form.name} onChange={(e) => upd("name", e.target.value)} required autoComplete="name" />
        <Input label="Email" type="email" value={form.email} onChange={(e) => upd("email", e.target.value)} required autoComplete="email" />
        <Input label="Password" type="password" value={form.password} onChange={(e) => upd("password", e.target.value)} required autoComplete="new-password" />
        <p className="text-xs text-gray-500 -mt-2 mb-3">At least 8 characters, with a letter and a number.</p>
        <Input label="Confirm password" type="password" value={form.confirm} onChange={(e) => upd("confirm", e.target.value)} required autoComplete="new-password" />
        <label className="flex items-center gap-2 text-sm mb-4">
          <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
          I agree to the terms of service
        </label>
        <Button className="w-full" disabled={loading}>{loading ? "Creating account..." : "Register"}</Button>
        <p className="mt-4 text-sm">
          Already have an account? <Link to="/login" className="text-blue-600">Login</Link>
        </p>
      </form>
    </div>
  );
}
