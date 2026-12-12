import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <main className="dashboard-page">
      <div className="empty-state" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <div>
          <h1>404</h1>
          <p>That Kāryon route does not exist.</p>
          <Link className="btn btn-accent" to="/">Return to Kāryon</Link>
        </div>
      </div>
    </main>
  );
}
