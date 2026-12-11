import { useState } from "react";
import { Link } from "react-router-dom";
import { Input, Button, ErrorBox, SuccessBox } from "../components/UI";
import { authService } from "../services/api";
import { apiErrorMessage } from "../api/client";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setResetToken("");
    setLoading(true);
    try {
      const data = await authService.forgotPassword({ email: email.trim() });
      setMessage(data.message || "If an account with that email exists, a password reset link has been sent.");
      if (data.resetToken) setResetToken(data.resetToken);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not process that request."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <form onSubmit={submit} className="bg-white p-8 rounded shadow w-full max-w-md">
        <h1 className="text-2xl font-bold mb-4">Forgot Password</h1>
        <ErrorBox message={error} />
        <SuccessBox message={message} />
        <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Button className="w-full" disabled={loading}>{loading ? "Sending..." : "Send reset link"}</Button>
        {resetToken && (
          <div className="mt-4 rounded border border-yellow-200 bg-yellow-50 px-3 py-2 text-sm">
            <p className="font-medium">Local development mode</p>
            <p className="break-all">Reset code: <code>{resetToken}</code></p>
            <Link to={`/reset-password?token=${encodeURIComponent(resetToken)}`} className="text-blue-600">
              Use this code to reset your password
            </Link>
          </div>
        )}
        <p className="mt-4 text-sm"><Link to="/login" className="text-blue-600">Back to login</Link></p>
      </form>
    </div>
  );
}
