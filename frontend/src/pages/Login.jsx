import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Button, Input, ErrorBox } from "../components/UI";
import { apiErrorMessage } from "../api/client";

const DEMO_ACCOUNTS = [
  ["Admin", "admin@clouddesk.local", "Admin123!"],
  ["Manager", "manager@clouddesk.local", "Manager123!"],
  ["Support Agent", "agent@clouddesk.local", "Agent123!"],
  ["Customer", "customer@clouddesk.local", "Customer123!"],
];

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const nav = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email.trim(), password);
      nav("/", { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err, "Login failed. Check your email and password."));
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (demoEmail, demoPassword) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError("");
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <form onSubmit={submit} className="bg-white p-8 rounded shadow w-full max-w-md">
        <h1 className="text-2xl font-bold mb-1">Welcome back</h1>
        <p className="text-sm text-gray-500 mb-4">Log in to CloudDesk</p>
        <ErrorBox message={error} />
        <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        <Input label="Password" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        <button type="button" onClick={() => setShow(!show)} className="text-sm text-blue-600 mb-3">
          {show ? "Hide" : "Show"} password
        </button>
        <Button className="w-full" disabled={loading}>{loading ? "Logging in..." : "Login"}</Button>
        <div className="mt-4 text-sm flex justify-between">
          <Link to="/forgot-password" className="text-blue-600">Forgot password?</Link>
          <Link to="/register" className="text-blue-600">Register</Link>
        </div>
        <details className="mt-6 text-sm">
          <summary className="text-gray-500 cursor-pointer">Local demo accounts</summary>
          <div className="mt-2 space-y-1">
            {DEMO_ACCOUNTS.map(([label, demoEmail, demoPassword]) => (
              <button
                key={demoEmail}
                type="button"
                onClick={() => fillDemo(demoEmail, demoPassword)}
                className="block w-full text-left rounded border px-3 py-2 hover:bg-gray-50"
              >
                <span className="font-medium">{label}</span> — {demoEmail}
                <span className="block text-xs text-gray-500">Password: {demoPassword} (click to fill)</span>
              </button>
            ))}
          </div>
        </details>
      </form>
    </div>
  );
}
