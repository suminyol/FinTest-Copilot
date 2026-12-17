import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="py-20 text-center">
      <p className="text-sm font-semibold text-indigo-700">404</p>
      <h1 className="mt-2 text-2xl font-semibold text-slate-900">Page not found</h1>
      <Link
        to="/"
        className="mt-6 inline-block text-sm font-semibold text-indigo-700 hover:underline"
      >
        Go home
      </Link>
    </div>
  );
}
