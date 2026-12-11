import { useState, useEffect } from 'react';
import {
  fetchNotes,
  createNote,
  updateNote,
  deleteNote,
  retryIndexNote,
  formatApiError,
} from '../api/client';

export default function MyNotesView({ onSelectNote }) {
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Create / upload form state
  const [inputMode, setInputMode] = useState('upload');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Inline edit state
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editContent, setEditContent] = useState('');

  async function loadNotes(filters = { subject: subjectFilter, search: searchQuery }) {
    setLoading(true);
    setError('');
    try {
      const data = await fetchNotes(filters);
      setNotes(data.notes || []);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadNotes({ subject: '', search: '' });
  }, []);

  async function handleFilterSubmit(e) {
    e.preventDefault();
    await loadNotes({ subject: subjectFilter, search: searchQuery });
  }

  async function handleCreateSubmit(e) {
    e.preventDefault();
    setFormError('');

    if (!title.trim() || !subject.trim()) {
      setFormError('Please provide both a title and a subject.');
      return;
    }
    if (inputMode === 'upload' && !file) {
      setFormError('Please choose a text-based PDF or TXT file.');
      return;
    }
    if (inputMode === 'typed' && !content.trim()) {
      setFormError('Please enter your study note text.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createNote({
        title: title.trim(),
        subject: subject.trim(),
        content: inputMode === 'typed' ? content : undefined,
        file: inputMode === 'upload' ? file : undefined,
      });
      setTitle('');
      setSubject('');
      setContent('');
      setFile(null);
      const fileInput = document.getElementById('note-file-input');
      if (fileInput) fileInput.value = '';
      await loadNotes();
      if (res?.note?._id) {
        onSelectNote(res.note._id);
      }
    } catch (err) {
      setFormError(formatApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  function startEdit(note) {
    setEditingId(note._id);
    setEditTitle(note.title);
    setEditSubject(note.subject);
    setEditContent(note.content);
  }

  async function handleSaveEdit(e, id) {
    e.preventDefault();
    setError('');
    try {
      await updateNote(id, {
        title: editTitle,
        subject: editSubject,
        content: editContent,
      });
      setEditingId(null);
      await loadNotes();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function handleDelete(id) {
    setError('');
    try {
      await deleteNote(id);
      await loadNotes();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function handleRetryIndex(id) {
    setError('');
    try {
      await retryIndexNote(id);
      await loadNotes();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  return (
    <div className="stack-lg">
      <section className="card">
        <div className="section-header-row">
          <div>
            <h2>Add My Notes</h2>
            <p className="muted">Upload a text-based PDF or TXT file, or type your study notes.</p>
          </div>
          <div className="demo-notice" role="note" aria-label="Shared demo notice">
            <strong>Shared Demo Workspace:</strong> Notes, quizzes, and scores are shared across all
            visitors. Please use synthetic study notes only.
          </div>
        </div>

        <div className="mode-toggle" role="group" aria-label="Note input mode">
          <button
            type="button"
            className={inputMode === 'upload' ? 'btn btn-primary' : 'btn btn-secondary'}
            onClick={() => setInputMode('upload')}
          >
            Upload PDF / TXT
          </button>
          <button
            type="button"
            className={inputMode === 'typed' ? 'btn btn-primary' : 'btn btn-secondary'}
            onClick={() => setInputMode('typed')}
          >
            Type Note
          </button>
        </div>

        <form onSubmit={handleCreateSubmit} className="form-grid">
          <div className="form-row-2">
            <div className="field">
              <label htmlFor="note-title-input">Title</label>
              <input
                id="note-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Cellular Respiration"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="note-subject-input">Subject</label>
              <input
                id="note-subject-input"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g., Biology"
                required
              />
            </div>
          </div>

          {inputMode === 'upload' ? (
            <div className="field">
              <label htmlFor="note-file-input">Study File (.pdf or .txt, max 5 MB)</label>
              <input
                id="note-file-input"
                type="file"
                accept=".pdf,.txt,application/pdf,text/plain"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </div>
          ) : (
            <div className="field">
              <label htmlFor="note-content-input">Study Note Content</label>
              <textarea
                id="note-content-input"
                rows={6}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Paste or type your study notes here. Separate sections with blank lines."
              />
            </div>
          )}

          {formError && (
            <div className="alert alert-error" role="alert">
              {formError}
            </div>
          )}

          <div>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Uploading & Indexing...' : 'Save Note'}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="section-header-row">
          <h2>My Notes</h2>
          <form onSubmit={handleFilterSubmit} className="filter-bar">
            <label htmlFor="filter-search" className="sr-only">
              Search by title
            </label>
            <input
              id="filter-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title..."
            />
            <label htmlFor="filter-subject" className="sr-only">
              Filter by subject
            </label>
            <input
              id="filter-subject"
              type="text"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              placeholder="Filter subject..."
            />
            <button type="submit" className="btn btn-secondary">
              Filter
            </button>
          </form>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <p className="muted">Loading notes...</p>
        ) : notes.length === 0 ? (
          <p className="empty-state">No notes yet. Upload a PDF/TXT or type your first study note above.</p>
        ) : (
          <ul className="item-list">
            {notes.map((note) => (
              <li key={note._id} className="item-card">
                {editingId === note._id ? (
                  <form onSubmit={(e) => handleSaveEdit(e, note._id)} className="form-grid">
                    <div className="form-row-2">
                      <div className="field">
                        <label htmlFor={`edit-title-${note._id}`}>Title</label>
                        <input
                          id={`edit-title-${note._id}`}
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          required
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`edit-subject-${note._id}`}>Subject</label>
                        <input
                          id={`edit-subject-${note._id}`}
                          value={editSubject}
                          onChange={(e) => setEditSubject(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor={`edit-content-${note._id}`}>Content</label>
                      <textarea
                        id={`edit-content-${note._id}`}
                        rows={4}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        required
                      />
                    </div>
                    <div className="btn-row">
                      <button type="submit" className="btn btn-primary">
                        Save Changes
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="item-row">
                    <div>
                      <div className="item-title-row">
                        <button
                          type="button"
                          className="link-title"
                          onClick={() => onSelectNote(note._id)}
                        >
                          {note.title}
                        </button>
                        <span className="badge">{note.subject}</span>
                        <span className={`badge badge-${note.indexingStatus}`}>
                          {note.indexingStatus}
                        </span>
                      </div>
                      <p className="muted small">
                        Source: {note.sourceType.toUpperCase()} · {note.chunkCount} passages · Version{' '}
                        {note.currentVersion}
                      </p>
                      {note.indexingStatus === 'failed' && note.indexingError && (
                        <p className="error-text small">{note.indexingError}</p>
                      )}
                    </div>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onSelectNote(note._id)}
                      >
                        Open
                      </button>
                      {note.indexingStatus === 'failed' && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => handleRetryIndex(note._id)}
                        >
                          Retry Indexing
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => startEdit(note)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={() => handleDelete(note._id)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
