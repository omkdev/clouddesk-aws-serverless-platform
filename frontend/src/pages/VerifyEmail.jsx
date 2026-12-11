import { Link } from "react-router-dom";
import { Card, Button } from "../components/UI";
import { useAuth } from "../context/AuthContext";

export default function VerifyEmail() {
  const { user } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-md text-center">
        <h1 className="text-2xl font-bold mb-3">Email verification</h1>
        <p className="text-sm text-gray-600 mb-4">
          CloudDesk runs fully locally. Local accounts are verified immediately at registration,
          so there is no verification code to enter. If you can log in, your email is verified.
        </p>
        {user && (
          <p className="text-sm text-green-700 mb-4">
            You are logged in as {user.email} — this account is verified.
          </p>
        )}
        <div className="flex gap-2 justify-center">
          <Link to={user ? "/" : "/login"}><Button>{user ? "Go to dashboard" : "Go to login"}</Button></Link>
          {!user && <Link to="/register" className="px-4 py-2 text-blue-600 text-sm">Create an account</Link>}
        </div>
      </Card>
    </div>
  );
}
