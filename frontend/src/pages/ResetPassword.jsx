import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Input, Button, ErrorBox, SuccessBox } from "../components/UI";
import { authService } from "../services/api";
import { apiErrorMessage } from "../api/client";

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") || "");
  const [pwd, setPwd] = useState("");
  const [conf, setConf] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (pwd !== conf) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const data = await authService.resetPassword({ token: token.trim(), password: pwd });
      setSuccess(data.message || "Your password has been reset. You can now log in.");
      setPwd("");
      setConf("");
    } catch (err) {
      setError(apiErrorMessage(err, "Could not reset your password."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <form onSubmit={submit} className="bg-white p-8 rounded shadow w-full max-w-md">
        <h1 className="text-2xl font-bold mb-4">Reset Password</h1>
        <ErrorBox message={error} />
        <SuccessBox message={success} />
        <Input label="Reset code" value={token} onChange={(e) => setToken(e.target.value)} required />
        <Input label="New password" type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} required />
        <p className="text-xs text-gray-500 -mt-2 mb-3">At least 8 characters, with a letter and a number.</p>
        <Input label="Confirm password" type="password" value={conf} onChange={(e) => setConf(e.target.value)} required />
        <Button className="w-full" disabled={loading}>{loading ? "Resetting..." : "Reset password"}</Button>
        <p className="mt-4 text-sm"><Link to="/login" className="text-blue-600">Back to login</Link></p>
      </form>
    </div>
  );
}
