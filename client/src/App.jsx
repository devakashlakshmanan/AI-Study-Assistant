import { useState } from 'react';
import './App.css';
import MyNotesView from './components/MyNotesView';
import NoteDetailView from './components/NoteDetailView';
import QuizzesView from './components/QuizzesView';
import AttemptReviewView from './components/AttemptReviewView';
import ScoreHistoryView from './components/ScoreHistoryView';

export default function App() {
  const [activeTab, setActiveTab] = useState('notes');
  const [selectedNoteId, setSelectedNoteId] = useState(null);
  const [pendingQuiz, setPendingQuiz] = useState(null);
  const [activeAttempt, setActiveAttempt] = useState(null);

  function goToTab(tab) {
    setActiveTab(tab);
    setSelectedNoteId(null);
    setActiveAttempt(null);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="container header-inner">
          <div>
            <h1 className="app-title">AI Study Assistant</h1>
            <p className="app-subtitle">Shared Demo Workspace · Grounded Q&A, Quizzes & Weak-Spot Practice</p>
          </div>
          <nav className="nav-tabs" aria-label="Main navigation">
            <button
              type="button"
              className={activeTab === 'notes' ? 'nav-tab active' : 'nav-tab'}
              onClick={() => goToTab('notes')}
            >
              My Notes
            </button>
            <button
              type="button"
              className={activeTab === 'quizzes' ? 'nav-tab active' : 'nav-tab'}
              onClick={() => goToTab('quizzes')}
            >
              Quizzes
            </button>
            <button
              type="button"
              className={activeTab === 'history' ? 'nav-tab active' : 'nav-tab'}
              onClick={() => goToTab('history')}
            >
              Score History
            </button>
          </nav>
        </div>
      </header>

      <main className="container main-content">
        {activeAttempt ? (
          <AttemptReviewView
            attempt={activeAttempt}
            onBack={() => setActiveAttempt(null)}
            onFollowUpCompleted={() => {}}
          />
        ) : activeTab === 'notes' ? (
          selectedNoteId ? (
            <NoteDetailView
              noteId={selectedNoteId}
              onBack={() => setSelectedNoteId(null)}
              onQuizGenerated={(quiz) => {
                setPendingQuiz(quiz);
                setActiveTab('quizzes');
              }}
            />
          ) : (
            <MyNotesView onSelectNote={(id) => setSelectedNoteId(id)} />
          )
        ) : activeTab === 'quizzes' ? (
          <QuizzesView
            initialQuiz={pendingQuiz}
            onClearInitialQuiz={() => setPendingQuiz(null)}
            onAttemptSubmitted={(attempt) => {
              setActiveAttempt(attempt);
              setActiveTab('history');
            }}
          />
        ) : (
          <ScoreHistoryView onOpenAttempt={(attempt) => setActiveAttempt(attempt)} />
        )}
      </main>
    </div>
  );
}
