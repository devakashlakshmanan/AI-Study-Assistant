import { useState, useEffect } from 'react';
import { listAttempts, formatApiError } from '../api/client';

export default function ScoreHistoryView({ onOpenAttempt }) {
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadAttempts() {
    setLoading(true);
    setError('');
    try {
      const data = await listAttempts();
      setAttempts(data.attempts || []);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAttempts();
  }, []);

  return (
    <section className="card stack-md">
      <div className="section-header-row">
        <div>
          <h2>Score History</h2>
          <p className="muted">
            Original quiz attempts and Fix My Weak Spots follow-up scores are tracked separately.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={loadAttempts}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <p className="muted">Loading score history...</p>
      ) : attempts.length === 0 ? (
        <p className="empty-state">No quiz attempts recorded yet.</p>
      ) : (
        <ul className="item-list">
          {attempts.map((attempt) => {
            const isFollowUp = attempt.attemptType === 'follow_up';
            const label = isFollowUp ? 'Follow-up' : 'Original quiz';

            return (
              <li key={attempt._id} className="item-card item-row">
                <div>
                  <div className="item-title-row">
                    <strong>{attempt.quizTitle}</strong>
                    <span className={`badge ${isFollowUp ? 'badge-processing' : 'badge-ready'}`}>
                      {label}: {attempt.score}/{attempt.total}
                    </span>
                  </div>
                  <p className="muted small">
                    {new Date(attempt.createdAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onOpenAttempt(attempt)}
                >
                  Open Review
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
