import { useState } from 'react';
import {
  getWeakSpotPassage,
  explainWeakSpot,
  generateFollowUp,
  submitFollowUp,
  formatApiError,
} from '../api/client';

export default function AttemptReviewView({ attempt, onBack, onFollowUpCompleted }) {
  const [weakSpotState, setWeakSpotState] = useState({});
  const [followUpSelection, setFollowUpSelection] = useState({});

  if (!attempt) return null;

  function patchQuestionState(questionId, patch) {
    setWeakSpotState((prev) => ({
      ...prev,
      [questionId]: { ...(prev[questionId] || {}), ...patch },
    }));
  }

  async function handleOpenPassage(questionId) {
    patchQuestionState(questionId, { loadingPassage: true, error: '' });
    try {
      const data = await getWeakSpotPassage(attempt._id, questionId);
      patchQuestionState(questionId, { loadingPassage: false, passage: data.passage });
    } catch (err) {
      patchQuestionState(questionId, { loadingPassage: false, error: formatApiError(err) });
    }
  }

  async function handleExplain(questionId) {
    patchQuestionState(questionId, { loadingExplain: true, error: '' });
    try {
      const data = await explainWeakSpot(attempt._id, questionId);
      patchQuestionState(questionId, { loadingExplain: false, simpleExplanation: data.explanation });
    } catch (err) {
      patchQuestionState(questionId, { loadingExplain: false, error: formatApiError(err) });
    }
  }

  async function handleGenerateFollowUp(questionId) {
    patchQuestionState(questionId, { loadingFollowUp: true, error: '', followUpResult: null });
    try {
      const data = await generateFollowUp(attempt._id, questionId);
      patchQuestionState(questionId, { loadingFollowUp: false, followUp: data.followUp });
    } catch (err) {
      patchQuestionState(questionId, { loadingFollowUp: false, error: formatApiError(err) });
    }
  }

  async function handleSubmitFollowUp(questionId, followUpId) {
    const selectedIndex = followUpSelection[followUpId];
    if (selectedIndex === undefined) {
      patchQuestionState(questionId, { error: 'Please select an answer for the follow-up question.' });
      return;
    }

    patchQuestionState(questionId, { submittingFollowUp: true, error: '' });
    try {
      const data = await submitFollowUp(attempt._id, followUpId, selectedIndex);
      patchQuestionState(questionId, {
        submittingFollowUp: false,
        followUpResult: data.attempt,
      });
      if (onFollowUpCompleted) {
        onFollowUpCompleted();
      }
    } catch (err) {
      patchQuestionState(questionId, { submittingFollowUp: false, error: formatApiError(err) });
    }
  }

  const label = attempt.attemptType === 'follow_up' ? 'Follow-up' : 'Original quiz';

  return (
    <div className="stack-lg">
      <section className="card">
        <div className="section-header-row">
          <div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
              ← Back
            </button>
            <h2 className="mt-sm">{attempt.quizTitle}</h2>
            <p className="score-banner">
              {label}: <strong>{attempt.score}/{attempt.total}</strong>
            </p>
          </div>
        </div>
      </section>

      <section className="stack-md">
        {(attempt.review || []).map((item, idx) => {
          const state = weakSpotState[item.questionId] || {};
          const canFixWeakSpot = !item.isCorrect && Boolean(item.sourceChunkId) && attempt.attemptType === 'original';

          return (
            <div
              key={item.questionId}
              className={`card review-card ${item.isCorrect ? 'review-correct' : 'review-missed'}`}
            >
              <div className="item-title-row">
                <strong>
                  {idx + 1}. {item.prompt}
                </strong>
                <span className={`badge ${item.isCorrect ? 'badge-ready' : 'badge-failed'}`}>
                  {item.isCorrect ? 'Correct' : 'Missed'}
                </span>
                {item.concept && <span className="badge">{item.concept}</span>}
              </div>

              <p className="small">
                Your answer: <strong>{item.options[item.selectedIndex]}</strong>
              </p>
              {!item.isCorrect && (
                <p className="small">
                  Correct answer: <strong>{item.options[item.correctIndex]}</strong>
                </p>
              )}
              {item.explanation && <p className="muted small">{item.explanation}</p>}

              {canFixWeakSpot && (
                <div className="weak-spot-panel stack-sm mt-sm">
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleOpenPassage(item.questionId)}
                      disabled={state.loadingPassage}
                    >
                      {state.loadingPassage ? 'Loading Passage...' : 'Open Source Passage'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleExplain(item.questionId)}
                      disabled={state.loadingExplain}
                    >
                      {state.loadingExplain ? 'Explaining...' : 'Simpler Explanation'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleGenerateFollowUp(item.questionId)}
                      disabled={state.loadingFollowUp}
                    >
                      {state.loadingFollowUp ? 'Generating...' : 'Try Fresh Question'}
                    </button>
                  </div>

                  {state.error && (
                    <div className="alert alert-error" role="alert">
                      {state.error}
                    </div>
                  )}

                  {state.passage && (
                    <div className="passage-preview">
                      <div className="small muted">
                        <strong>Source Passage ({state.passage.locationLabel})</strong>
                      </div>
                      <p>{state.passage.text}</p>
                    </div>
                  )}

                  {state.simpleExplanation && (
                    <div className="passage-preview">
                      <div className="small muted">
                        <strong>Simpler Explanation</strong>
                      </div>
                      <p>{state.simpleExplanation}</p>
                    </div>
                  )}

                  {state.followUp && !state.followUpResult && (
                    <div className="question-card stack-sm">
                      <strong>Follow-up Question ({state.followUp.concept}):</strong>
                      <p>{state.followUp.prompt}</p>
                      <div className="options-list">
                        {state.followUp.options.map((opt, optIdx) => (
                          <label key={optIdx} className="option-label">
                            <input
                              type="radio"
                              name={`followup-${state.followUp.followUpId}`}
                              checked={followUpSelection[state.followUp.followUpId] === optIdx}
                              onChange={() =>
                                setFollowUpSelection((prev) => ({
                                  ...prev,
                                  [state.followUp.followUpId]: optIdx,
                                }))
                              }
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                      <div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={state.submittingFollowUp}
                          onClick={() =>
                            handleSubmitFollowUp(item.questionId, state.followUp.followUpId)
                          }
                        >
                          {state.submittingFollowUp ? 'Submitting...' : 'Submit Follow-up'}
                        </button>
                      </div>
                    </div>
                  )}

                  {state.followUpResult && (
                    <div className="alert alert-success">
                      <strong>
                        Follow-up: {state.followUpResult.score}/{state.followUpResult.total}
                      </strong>{' '}
                      — {state.followUpResult.review?.[0]?.explanation || 'Recorded separately in Score History.'}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
