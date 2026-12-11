export function Button({ children, className = "", ...p }) {
  return (
    <button
      className={`px-4 py-2 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      {...p}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({ children, className = "", ...p }) {
  return (
    <button
      className={`px-4 py-2 rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      {...p}
    >
      {children}
    </button>
  );
}

export function Input({ label, ...p }) {
  return (
    <div className="mb-3">
      {label && <label className="block text-sm font-medium mb-1">{label}</label>}
      <input className="w-full border rounded px-3 py-2" {...p} />
    </div>
  );
}

export function Textarea({ label, ...p }) {
  return (
    <div className="mb-3">
      {label && <label className="block text-sm font-medium mb-1">{label}</label>}
      <textarea className="w-full border rounded px-3 py-2" {...p} />
    </div>
  );
}

export function Select({ label, children, ...p }) {
  return (
    <div className="mb-3">
      {label && <label className="block text-sm font-medium mb-1">{label}</label>}
      <select className="w-full border rounded px-3 py-2 bg-white" {...p}>
        {children}
      </select>
    </div>
  );
}

export function Card({ children, className = "" }) {
  return <div className={`bg-white rounded shadow p-4 ${className}`}>{children}</div>;
}

export function Badge({ children, color = "gray" }) {
  const c = {
    gray: "bg-gray-100 text-gray-700",
    blue: "bg-blue-100 text-blue-700",
    green: "bg-green-100 text-green-700",
    red: "bg-red-100 text-red-700",
    yellow: "bg-yellow-100 text-yellow-800",
  }[color] || "bg-gray-100 text-gray-700";
  return <span className={`px-2 py-1 text-xs rounded whitespace-nowrap ${c}`}>{children}</span>;
}

export function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="mb-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
      {message}
    </div>
  );
}

export function SuccessBox({ message }) {
  if (!message) return null;
  return (
    <div className="mb-4 rounded border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700" role="status">
      {message}
    </div>
  );
}

export function LoadingState({ label = "Loading..." }) {
  return <p className="text-gray-500 py-6 text-center">{label}</p>;
}

export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
