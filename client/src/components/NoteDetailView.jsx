import { useState, useEffect } from 'react';
import {
  getNote,
  askNote,
  generateQuiz,
  retryIndexNote,
  formatApiError,
} from '../api/client';

export default function NoteDetailView({ noteId, onBack, onQuizGenerated }) {
  const [note, setNote] = useState(null);
  const [chunks, setChunks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Ask My Notes state
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [askResult, setAskResult] = useState(null);
  const [activeChunkId, setActiveChunkId] = useState(null);

  // Test Myself state
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [quizError, setQuizError] = useState('');

  async function loadNote() {
    setLoading(true);
    setError('');
    try {
      const data = await getNote(noteId);
      setNote(data.note);
      setChunks(data.chunks || []);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadNote();
  }, [noteId]);

  async function handleAsk(e) {
    e.preventDefault();
    setAskError('');
    setAskResult(null);
    setActiveChunkId(null);

    if (!question.trim()) {
      setAskError('Please enter a question about this note.');
      return;
    }

    setAsking(true);
    try {
      const result = await askNote(noteId, question.trim());
      setAskResult(result);
      if (result.citations && result.citations.length > 0) {
        setActiveChunkId(result.citations[0].chunkId);
      }
    } catch (err) {
      setAskError(formatApiError(err));
    } finally {
      setAsking(false);
    }
  }

  async function handleGenerateQuiz() {
    setQuizError('');
    setGeneratingQuiz(true);
    try {
      const data = await generateQuiz(noteId);
      if (data?.quiz) {
        onQuizGenerated(data.quiz);
      }
    } catch (err) {
      setQuizError(formatApiError(err));
    } finally {
      setGeneratingQuiz(false);
    }
  }

  async function handleRetryIndex() {
    setError('');
    try {
      await retryIndexNote(noteId);
      await loadNote();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  if (loading) {
    return (
      <div className="card">
        <p className="muted">Loading note...</p>
      </div>
    );
  }

  if (error || !note) {
    return (
      <div className="card stack-md">
        <div className="alert alert-error" role="alert">
          {error || 'Note not found.'}
        </div>
        <div>
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            Back to My Notes
          </button>
        </div>
      </div>
    );
  }

  const selectedCitation =
    askResult?.citations?.find((c) => c.chunkId === activeChunkId) || null;

  return (
    <div className="stack-lg">
      <div className="card">
        <div className="section-header-row">
          <div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
              ← Back to My Notes
            </button>
            <h2 className="mt-sm">{note.title}</h2>
            <p className="muted small">
              Subject: {note.subject} · Source: {note.sourceType.toUpperCase()} · Version{' '}
              {note.currentVersion} · Status:{' '}
              <span className={`badge badge-${note.indexingStatus}`}>{note.indexingStatus}</span>
            </p>
          </div>
          <div className="btn-row">
            {note.indexingStatus === 'failed' && (
              <button type="button" className="btn btn-secondary" onClick={handleRetryIndex}>
                Retry Indexing
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={note.indexingStatus !== 'ready' || generatingQuiz}
              onClick={handleGenerateQuiz}
            >
              {generatingQuiz ? 'Generating 5 MCQs...' : 'Test Myself (5 MCQs)'}
            </button>
          </div>
        </div>

        {quizError && (
          <div className="alert alert-error mt-sm" role="alert">
            {quizError}
          </div>
        )}
      </div>

      <section className="card stack-md">
        <h3>Ask My Notes</h3>
        <form onSubmit={handleAsk} className="form-inline">
          <label htmlFor="ask-question-input" className="sr-only">
            Ask a question grounded in this note
          </label>
          <input
            id="ask-question-input"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question answered by this note..."
            disabled={note.indexingStatus !== 'ready' || asking}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={note.indexingStatus !== 'ready' || asking}
          >
            {asking ? 'Searching...' : 'Ask'}
          </button>
        </form>

        {note.indexingStatus !== 'ready' && (
          <p className="muted small">
            Note must have indexing status <strong>ready</strong> before asking questions or
            generating quizzes.
          </p>
        )}

        {askError && (
          <div className="alert alert-error" role="alert">
            {askError}
          </div>
        )}

        {askResult && (
          <div className="answer-box" aria-live="polite">
            {askResult.status === 'insufficient_evidence' ? (
              <div className="alert alert-warning">
                <strong>Insufficient evidence in this note:</strong> {askResult.answer}
              </div>
            ) : (
              <>
                <p className="answer-text">{askResult.answer}</p>
                {askResult.citations && askResult.citations.length > 0 && (
                  <div className="citations-block">
                    <span className="small muted">Supporting passages:</span>
                    <div className="citation-chips">
                      {askResult.citations.map((cit) => (
                        <button
                          key={cit.chunkId}
                          type="button"
                          className={
                            activeChunkId === cit.chunkId
                              ? 'citation-chip active'
                              : 'citation-chip'
                          }
                          onClick={() => setActiveChunkId(cit.chunkId)}
                        >
                          {cit.locationLabel}
                        </button>
                      ))}
                    </div>

                    {selectedCitation && (
                      <div className="passage-preview">
                        <div className="small muted">
                          <strong>{selectedCitation.locationLabel}</strong> ({selectedCitation.chunkId})
                        </div>
                        <p>{selectedCitation.text}</p>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      <section className="card">
        <h3>Extracted Passages ({chunks.length})</h3>
        <div className="passages-list">
          {chunks.map((chunk) => (
            <div
              key={chunk.chunkId}
              className={
                activeChunkId === chunk.chunkId ? 'passage-item highlighted' : 'passage-item'
              }
            >
              <div className="small muted">
                <strong>{chunk.locationLabel}</strong>
              </div>
              <p>{chunk.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
