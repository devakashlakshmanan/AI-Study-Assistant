const RAW_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';
const API_BASE_URL = RAW_BASE_URL.replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryable = Boolean(extra.retryable);
    this.retryAfterSeconds = extra.retryAfterSeconds ?? null;
    this.details = extra.details ?? null;
  }
}

async function apiRequest(path, options = {}) {
  const url = `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  const isFormData = options.body instanceof FormData;

  const headers = isFormData
    ? { ...(options.headers || {}) }
    : { 'Content-Type': 'application/json', ...(options.headers || {}) };

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const errObj = data?.error || {};
    const retryAfterHeader = response.headers.get('Retry-After');
    const retryAfterSeconds =
      errObj.retryAfterSeconds ?? (retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : null);

    throw new ApiError(
      response.status,
      errObj.code || 'REQUEST_FAILED',
      errObj.message || `Request failed with status ${response.status}`,
      {
        retryable: errObj.retryable,
        retryAfterSeconds,
        details: errObj.details,
      }
    );
  }

  return data;
}

export function fetchNotes({ subject = '', search = '' } = {}) {
  const params = new URLSearchParams();
  if (subject.trim()) params.set('subject', subject.trim());
  if (search.trim()) params.set('search', search.trim());
  const qs = params.toString();
  return apiRequest(`/notes${qs ? `?${qs}` : ''}`);
}

export function createNote({ title, subject, content, file }) {
  if (file) {
    const form = new FormData();
    form.append('title', title);
    form.append('subject', subject);
    form.append('file', file);
    return apiRequest('/notes', { method: 'POST', body: form });
  }
  return apiRequest('/notes', {
    method: 'POST',
    body: JSON.stringify({ title, subject, content }),
  });
}

export function getNote(id) {
  return apiRequest(`/notes/${id}`);
}

export function updateNote(id, { title, subject, content, file }) {
  if (file) {
    const form = new FormData();
    if (title !== undefined) form.append('title', title);
    if (subject !== undefined) form.append('subject', subject);
    form.append('file', file);
    return apiRequest(`/notes/${id}`, { method: 'PATCH', body: form });
  }
  return apiRequest(`/notes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title, subject, content }),
  });
}

export function deleteNote(id) {
  return apiRequest(`/notes/${id}`, { method: 'DELETE' });
}

export function retryIndexNote(id) {
  return apiRequest(`/notes/${id}/retry-index`, { method: 'POST' });
}

export function askNote(id, question) {
  return apiRequest(`/notes/${id}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export function listQuizzes() {
  return apiRequest('/quizzes');
}

export function getQuiz(id) {
  return apiRequest(`/quizzes/${id}`);
}

export function createManualQuiz(payload) {
  return apiRequest('/quizzes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function generateQuiz(noteId, title = '') {
  return apiRequest('/quizzes/generate', {
    method: 'POST',
    body: JSON.stringify({ noteId, title }),
  });
}

export function deleteQuiz(id) {
  return apiRequest(`/quizzes/${id}`, { method: 'DELETE' });
}

export function submitQuiz(quizId, answers) {
  return apiRequest(`/quizzes/${quizId}/submit`, {
    method: 'POST',
    body: JSON.stringify({ answers }),
  });
}

export function listAttempts() {
  return apiRequest('/attempts');
}

export function getAttempt(id) {
  return apiRequest(`/attempts/${id}`);
}

export function getWeakSpotPassage(attemptId, questionId) {
  return apiRequest(`/attempts/${attemptId}/weak-spots/${questionId}/passage`);
}

export function explainWeakSpot(attemptId, questionId) {
  return apiRequest(`/attempts/${attemptId}/weak-spots/${questionId}/explain`, {
    method: 'POST',
  });
}

export function generateFollowUp(attemptId, questionId) {
  return apiRequest(`/attempts/${attemptId}/weak-spots/${questionId}/follow-up`, {
    method: 'POST',
  });
}

export function submitFollowUp(attemptId, followUpId, selectedIndex) {
  return apiRequest(`/attempts/${attemptId}/follow-up/${followUpId}/submit`, {
    method: 'POST',
    body: JSON.stringify({ selectedIndex }),
  });
}

export function formatApiError(err) {
  if (err instanceof ApiError) {
    if (err.status === 429 && err.retryAfterSeconds) {
      return `${err.message} (Retry in ${err.retryAfterSeconds}s)`;
    }
    return err.message;
  }
  return err?.message || 'An unexpected error occurred.';
}
