import { useState, useEffect } from 'react';
import {
  listQuizzes,
  getQuiz,
  createManualQuiz,
  deleteQuiz,
  submitQuiz,
  formatApiError,
} from '../api/client';

function emptyQuestion() {
  return {
    concept: '',
    prompt: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    explanation: '',
  };
}

export default function QuizzesView({ initialQuiz = null, onClearInitialQuiz, onAttemptSubmitted }) {
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Taking quiz state
  const [activeQuiz, setActiveQuiz] = useState(initialQuiz);
  const [selections, setSelections] = useState({});
  const [submittingQuiz, setSubmittingQuiz] = useState(false);

  // Manual quiz builder state
  const [showBuilder, setShowBuilder] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualQuestions, setManualQuestions] = useState([emptyQuestion()]);
  const [builderError, setBuilderError] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  useEffect(() => {
    if (initialQuiz) {
      setActiveQuiz(initialQuiz);
      setSelections({});
    }
  }, [initialQuiz]);

  async function loadQuizzes() {
    setLoading(true);
    setError('');
    try {
      const data = await listQuizzes();
      setQuizzes(data.quizzes || []);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadQuizzes();
  }, []);

  async function handleOpenQuiz(id) {
    setError('');
    try {
      const data = await getQuiz(id);
      setActiveQuiz(data.quiz);
      setSelections({});
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function handleDeleteQuiz(id) {
    setError('');
    try {
      await deleteQuiz(id);
      await loadQuizzes();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function handleSubmitQuiz(e) {
    e.preventDefault();
    if (!activeQuiz) return;

    const answers = activeQuiz.questions.map((q) => ({
      questionId: q.questionId,
      selectedIndex: selections[q.questionId],
    }));

    if (answers.some((a) => a.selectedIndex === undefined)) {
      setError('Please answer every question before submitting.');
      return;
    }

    setError('');
    setSubmittingQuiz(true);
    try {
      const data = await submitQuiz(activeQuiz._id, answers);
      setActiveQuiz(null);
      if (onClearInitialQuiz) onClearInitialQuiz();
      onAttemptSubmitted(data.attempt);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setSubmittingQuiz(false);
    }
  }

  function updateManualQuestion(idx, patch) {
    setManualQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  }

  function updateManualOption(qIdx, optIdx, value) {
    setManualQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...q.options];
        nextOpts[optIdx] = value;
        return { ...q, options: nextOpts };
      })
    );
  }

  async function handleCreateManualQuiz(e) {
    e.preventDefault();
    setBuilderError('');
    setSavingManual(true);
    try {
      await createManualQuiz({
        title: manualTitle,
        questions: manualQuestions,
      });
      setManualTitle('');
      setManualQuestions([emptyQuestion()]);
      setShowBuilder(false);
      await loadQuizzes();
    } catch (err) {
      setBuilderError(formatApiError(err));
    } finally {
      setSavingManual(false);
    }
  }

  if (activeQuiz) {
    return (
      <section className="card stack-md">
        <div className="section-header-row">
          <div>
            <h2>{activeQuiz.title}</h2>
            <p className="muted small">
              {activeQuiz.questions.length} questions ·{' '}
              {activeQuiz.generationType === 'ai' ? 'AI-Generated from Notes' : 'Manual Quiz'}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setActiveQuiz(null);
              if (onClearInitialQuiz) onClearInitialQuiz();
            }}
          >
            Cancel
          </button>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmitQuiz} className="stack-md">
          {activeQuiz.questions.map((q, idx) => (
            <fieldset key={q.questionId} className="question-card">
              <legend className="question-prompt">
                {idx + 1}. {q.prompt}
              </legend>
              <div className="options-list">
                {q.options.map((opt, optIdx) => (
                  <label key={optIdx} className="option-label">
                    <input
                      type="radio"
                      name={`q-${q.questionId}`}
                      checked={selections[q.questionId] === optIdx}
                      onChange={() =>
                        setSelections((prev) => ({ ...prev, [q.questionId]: optIdx }))
                      }
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          <div>
            <button type="submit" className="btn btn-primary" disabled={submittingQuiz}>
              {submittingQuiz ? 'Grading...' : 'Submit Quiz'}
            </button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <div className="stack-lg">
      <section className="card">
        <div className="section-header-row">
          <div>
            <h2>Quizzes</h2>
            <p className="muted">Take a generated quiz from a note or create a manual quiz.</p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowBuilder((v) => !v)}
          >
            {showBuilder ? 'Close Manual Builder' : 'Create Manual Quiz'}
          </button>
        </div>

        {showBuilder && (
          <form onSubmit={handleCreateManualQuiz} className="form-grid mt-md builder-box">
            <div className="field">
              <label htmlFor="manual-quiz-title">Quiz Title</label>
              <input
                id="manual-quiz-title"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="e.g., Biology Chapter 1 Review"
                required
              />
            </div>

            {manualQuestions.map((q, qIdx) => (
              <div key={qIdx} className="question-card stack-sm">
                <div className="section-header-row">
                  <strong>Question {qIdx + 1}</strong>
                  {manualQuestions.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() =>
                        setManualQuestions((prev) => prev.filter((_, i) => i !== qIdx))
                      }
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="form-row-2">
                  <div className="field">
                    <label htmlFor={`mq-concept-${qIdx}`}>Concept</label>
                    <input
                      id={`mq-concept-${qIdx}`}
                      value={q.concept}
                      onChange={(e) => updateManualQuestion(qIdx, { concept: e.target.value })}
                      placeholder="e.g., Cell Membrane"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`mq-correct-${qIdx}`}>Correct Option</label>
                    <select
                      id={`mq-correct-${qIdx}`}
                      value={q.correctIndex}
                      onChange={(e) =>
                        updateManualQuestion(qIdx, { correctIndex: Number(e.target.value) })
                      }
                    >
                      <option value={0}>Option 1</option>
                      <option value={1}>Option 2</option>
                      <option value={2}>Option 3</option>
                      <option value={3}>Option 4</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`mq-prompt-${qIdx}`}>Question Prompt</label>
                  <input
                    id={`mq-prompt-${qIdx}`}
                    value={q.prompt}
                    onChange={(e) => updateManualQuestion(qIdx, { prompt: e.target.value })}
                    required
                  />
                </div>
                <div className="form-row-2">
                  {q.options.map((opt, optIdx) => (
                    <div key={optIdx} className="field">
                      <label htmlFor={`mq-${qIdx}-opt-${optIdx}`}>Option {optIdx + 1}</label>
                      <input
                        id={`mq-${qIdx}-opt-${optIdx}`}
                        value={opt}
                        onChange={(e) => updateManualOption(qIdx, optIdx, e.target.value)}
                        required
                      />
                    </div>
                  ))}
                </div>
                <div className="field">
                  <label htmlFor={`mq-exp-${qIdx}`}>Explanation (optional)</label>
                  <input
                    id={`mq-exp-${qIdx}`}
                    value={q.explanation}
                    onChange={(e) => updateManualQuestion(qIdx, { explanation: e.target.value })}
                  />
                </div>
              </div>
            ))}

            {builderError && (
              <div className="alert alert-error" role="alert">
                {builderError}
              </div>
            )}

            <div className="btn-row">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setManualQuestions((prev) => [...prev, emptyQuestion()])}
              >
                + Add Question
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingManual}>
                {savingManual ? 'Saving...' : 'Save Manual Quiz'}
              </button>
            </div>
          </form>
        )}

        {error && (
          <div className="alert alert-error mt-sm" role="alert">
            {error}
          </div>
        )}

        <div className="mt-md">
          {loading ? (
            <p className="muted">Loading quizzes...</p>
          ) : quizzes.length === 0 ? (
            <p className="empty-state">
              No quizzes saved yet. Open a ready note and click “Test Myself”, or create a manual
              quiz above.
            </p>
          ) : (
            <ul className="item-list">
              {quizzes.map((quiz) => (
                <li key={quiz._id} className="item-card item-row">
                  <div>
                    <div className="item-title-row">
                      <strong>{quiz.title}</strong>
                      <span className="badge">{quiz.generationType.toUpperCase()}</span>
                    </div>
                    <p className="muted small">{quiz.questionCount} questions</p>
                  </div>
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleOpenQuiz(quiz._id)}
                    >
                      Take Quiz
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleDeleteQuiz(quiz._id)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
