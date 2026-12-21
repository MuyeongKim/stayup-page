const REPOSITORY = 'MuyeongKim/stayup-page';
const BRANCH = 'master';
const API_ROOT = 'https://api.github.com';
const OAUTH_MESSAGE_ORIGIN = 'https://www.stayup-ai.com';
const SESSION_TOKEN_KEY = 'stayup_activity_manager_github_token';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_EDGE = 1600;
const MAX_PHOTOS = 10;
const WEBP_QUALITY = 0.82;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DATE_PATTERN = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;
const IMAGE_PATTERN = /^\/images\/[^?#]+\.(?:jpe?g|png|webp)$/i;
const BADGE_TONES = new Set(['default', 'muted']);
const SCHEDULE_PATH = 'data/firehawks-schedules.json';

const TEAMS = Object.freeze({
  stayup: {
    label: 'Stay-Up',
    dataPath: 'data/stayup-activities.json',
  },
  firehawks: {
    label: 'FireHawks',
    dataPath: 'data/firehawks-activities.json',
  },
});

const state = {
  token: null,
  user: null,
  headSha: null,
  manifests: {
    stayup: null,
    firehawks: null,
  },
  scheduleManifest: null,
  selectedTeam: 'stayup',
  editingActivity: null,
  activityConflict: null,
  editorInvoker: null,
  editingSchedule: null,
  scheduleConflict: null,
  scheduleEditorInvoker: null,
  // 편집 중인 사진 목록. 첫 번째가 대표 사진이고, blob이 있으면 새로 올릴 사진입니다.
  photos: [],
  imageProcessVersion: 0,
  imageProcessing: false,
  busy: false,
};

const elements = {
  accountDetails: document.querySelector('#account-details'),
  accountName: document.querySelector('#account-name'),
  loginButton: document.querySelector('#login-button'),
  logoutButton: document.querySelector('#logout-button'),
  statusMessage: document.querySelector('#status-message'),
  signedOutPanel: document.querySelector('#signed-out-panel'),
  manager: document.querySelector('#manager'),
  refreshButton: document.querySelector('#refresh-button'),
  addButton: document.querySelector('#add-button'),
  teamButtons: [...document.querySelectorAll('[data-team]')],
  stayupCount: document.querySelector('#stayup-count'),
  firehawksCount: document.querySelector('#firehawks-count'),
  selectedTeamTitle: document.querySelector('#selected-team-title'),
  activitySummary: document.querySelector('#activity-summary'),
  activityList: document.querySelector('#activity-list'),
  scheduleManager: document.querySelector('#schedule-manager'),
  scheduleSummary: document.querySelector('#schedule-summary'),
  scheduleList: document.querySelector('#schedule-list'),
  addScheduleButton: document.querySelector('#add-schedule-button'),
  editorDialog: document.querySelector('#editor-dialog'),
  editorStatus: document.querySelector('#editor-status'),
  activityConflict: document.querySelector('#activity-conflict'),
  activityForm: document.querySelector('#activity-form'),
  editorFields: document.querySelector('#editor-fields'),
  editorTitle: document.querySelector('#editor-title'),
  editorTeamLabel: document.querySelector('#editor-team-label'),
  closeEditorButton: document.querySelector('#close-editor-button'),
  cancelEditorButton: document.querySelector('#cancel-editor-button'),
  saveButton: document.querySelector('#save-button'),
  activityTeam: document.querySelector('#activity-team'),
  activityId: document.querySelector('#activity-id'),
  activityDate: document.querySelector('#activity-date'),
  activityEndDate: document.querySelector('#activity-end-date'),
  activityDisplayDate: document.querySelector('#activity-display-date'),
  activityCategory: document.querySelector('#activity-category'),
  activityTitle: document.querySelector('#activity-title'),
  activityDescription: document.querySelector('#activity-description'),
  activityBadge: document.querySelector('#activity-badge'),
  activityBadgeTone: document.querySelector('#activity-badge-tone'),
  activityImage: document.querySelector('#activity-image'),
  activityImageAlt: document.querySelector('#activity-image-alt'),
  activityPublished: document.querySelector('#activity-published'),
  photoList: document.querySelector('#photo-list'),
  imageHelp: document.querySelector('#image-help'),
  scheduleEditorDialog: document.querySelector('#schedule-editor-dialog'),
  scheduleEditorStatus: document.querySelector('#schedule-editor-status'),
  scheduleConflict: document.querySelector('#schedule-conflict'),
  scheduleForm: document.querySelector('#schedule-form'),
  scheduleEditorFields: document.querySelector('#schedule-editor-fields'),
  scheduleEditorTitle: document.querySelector('#schedule-editor-title'),
  closeScheduleEditorButton: document.querySelector('#close-schedule-editor-button'),
  cancelScheduleEditorButton: document.querySelector('#cancel-schedule-editor-button'),
  saveScheduleButton: document.querySelector('#save-schedule-button'),
  scheduleId: document.querySelector('#schedule-id'),
  scheduleDate: document.querySelector('#schedule-date'),
  scheduleEndDate: document.querySelector('#schedule-end-date'),
  scheduleDisplayDate: document.querySelector('#schedule-display-date'),
  scheduleTitle: document.querySelector('#schedule-title'),
  scheduleLocation: document.querySelector('#schedule-location'),
  scheduleDivision: document.querySelector('#schedule-division'),
  scheduleDescription: document.querySelector('#schedule-description'),
  schedulePublished: document.querySelector('#schedule-published'),
};

const ACTIVITY_EDIT_FIELDS = [
  ['date', '시작일', elements.activityDate],
  ['endDate', '종료일', elements.activityEndDate],
  ['displayDate', '화면 표시 날짜', elements.activityDisplayDate],
  ['category', '분류', elements.activityCategory],
  ['title', '제목', elements.activityTitle],
  ['description', '설명', elements.activityDescription],
  ['badge', '강조 문구', elements.activityBadge],
  ['badgeTone', '강조 문구 스타일', elements.activityBadgeTone],
  ['imageAlt', '사진 설명', elements.activityImageAlt],
  ['published', '사이트에 공개', elements.activityPublished],
  ['image', '활동 사진', elements.activityImage],
];
const SCHEDULE_EDIT_FIELDS = [
  ['date', '시작일', elements.scheduleDate],
  ['endDate', '종료일', elements.scheduleEndDate],
  ['displayDate', '화면 표시 날짜', elements.scheduleDisplayDate],
  ['title', '대회·행사명', elements.scheduleTitle],
  ['location', '장소', elements.scheduleLocation],
  ['division', '출전 부문', elements.scheduleDivision],
  ['description', '안내 문구', elements.scheduleDescription],
  ['published', '사이트에 공개', elements.schedulePublished],
];

function editorConfig(kind) {
  const activity = kind === 'activity';
  return {
    originalKey: activity ? 'editingActivity' : 'editingSchedule',
    conflictKey: activity ? 'activityConflict' : 'scheduleConflict',
    panel: activity ? elements.activityConflict : elements.scheduleConflict,
    fields: activity ? ACTIVITY_EDIT_FIELDS : SCHEDULE_EDIT_FIELDS,
    fieldset: activity ? elements.editorFields : elements.scheduleEditorFields,
    items: activity
      ? state.manifests[state.selectedTeam]?.activities
      : state.scheduleManifest?.schedules,
  };
}

function syncSaveButtons() {
  const activityBusy = state.busy || elements.editorFields.disabled;
  elements.saveButton.disabled = activityBusy || state.imageProcessing || Boolean(state.activityConflict);
  elements.saveButton.textContent = activityBusy
    ? '저장하는 중…'
    : state.imageProcessing
      ? '사진 변환 중…'
      : elements.activityPublished.checked ? '저장하고 공개' : '숨김으로 저장';
  const scheduleBusy = state.busy || elements.scheduleEditorFields.disabled;
  elements.saveScheduleButton.disabled = scheduleBusy || Boolean(state.scheduleConflict);
  elements.saveScheduleButton.textContent = scheduleBusy
    ? '저장하는 중…'
    : elements.schedulePublished.checked ? '저장하고 공개' : '숨김으로 저장';
}

class GitHubApiError extends Error {
  constructor(status, message, responseMessage = '') {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.responseMessage = responseMessage;
  }
}

class ContentConflictError extends Error {
  constructor(message = '다른 변경사항이 먼저 저장되었습니다.') {
    super(message);
    this.name = 'ContentConflictError';
  }
}

function createElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function setStatus(message, tone = 'info') {
  elements.statusMessage.textContent = message;
  elements.statusMessage.dataset.tone = tone;
  elements.statusMessage.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  const openDialogStatus = elements.editorDialog.open
    ? elements.editorStatus
    : elements.scheduleEditorDialog.open
      ? elements.scheduleEditorStatus
      : null;
  if (openDialogStatus) {
    openDialogStatus.hidden = false;
    openDialogStatus.textContent = message;
    openDialogStatus.dataset.tone = tone;
    openDialogStatus.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    if (tone === 'error') {
      window.setTimeout(() => openDialogStatus.focus(), 0);
    }
  }
}

function clearDialogStatus(statusElement) {
  statusElement.hidden = true;
  statusElement.textContent = '';
  delete statusElement.dataset.tone;
  statusElement.setAttribute('role', 'status');
}

function clearEditorStatus() {
  clearDialogStatus(elements.editorStatus);
}

function clearScheduleEditorStatus() {
  clearDialogStatus(elements.scheduleEditorStatus);
}

function friendlyError(error) {
  if (error instanceof ContentConflictError) {
    return '다른 사용자의 변경이 먼저 반영되었습니다. 최신 내용을 확인한 뒤 다시 시도해 주세요.';
  }
  if (error instanceof GitHubApiError) {
    if (error.status === 401) return 'GitHub 로그인이 만료되었습니다. 다시 로그인해 주세요.';
    if (error.status === 403) {
      return 'GitHub 요청 권한이 없거나 잠시 요청 한도에 도달했습니다. 계정 권한을 확인해 주세요.';
    }
    if (error.status === 404) return 'GitHub 저장소 또는 활동 파일을 찾을 수 없습니다.';
    if (error.status === 409 || error.status === 422) {
      return '저장소가 갱신되었거나 브랜치 보호 규칙으로 저장하지 못했습니다. 새로고침 후 다시 시도해 주세요.';
    }
  }
  return error instanceof Error && error.message
    ? error.message
    : '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
}

function setBusy(isBusy) {
  state.busy = isBusy;
  elements.manager.setAttribute('aria-busy', String(isBusy));
  elements.activityList.setAttribute('aria-busy', String(isBusy));
  elements.scheduleManager.setAttribute('aria-busy', String(isBusy));
  elements.scheduleList.setAttribute('aria-busy', String(isBusy));
  elements.addButton.disabled = isBusy;
  elements.addScheduleButton.disabled = isBusy || !state.scheduleManifest;
  elements.refreshButton.disabled = isBusy;
  elements.teamButtons.forEach(button => {
    button.disabled = isBusy;
  });
  elements.activityList.querySelectorAll('button').forEach(button => {
    button.disabled = isBusy;
  });
  elements.scheduleList.querySelectorAll('button').forEach(button => {
    button.disabled = isBusy;
  });
  syncSaveButtons();
}

function setEditorBusy(isBusy) {
  elements.editorFields.disabled = isBusy;
  elements.cancelEditorButton.disabled = isBusy;
  elements.closeEditorButton.disabled = isBusy;
  syncSaveButtons();
}

function setScheduleEditorBusy(isBusy) {
  elements.scheduleEditorFields.disabled = isBusy;
  elements.cancelScheduleEditorButton.disabled = isBusy;
  elements.closeScheduleEditorButton.disabled = isBusy;
  syncSaveButtons();
}

function readSessionToken() {
  try {
    return window.sessionStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeSessionToken(token) {
  try {
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    return true;
  } catch {
    return false;
  }
}

function removeSessionToken() {
  try {
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // The in-memory token is cleared even when storage is unavailable.
  }
}

function resetSession() {
  if (elements.editorDialog.open) {
    setEditorBusy(false);
    closeEditor();
  }
  if (elements.scheduleEditorDialog.open) {
    setScheduleEditorBusy(false);
    closeScheduleEditor();
  }
  state.token = null;
  state.user = null;
  state.headSha = null;
  state.manifests.stayup = null;
  state.manifests.firehawks = null;
  state.scheduleManifest = null;
  removeSessionToken();
  renderAuthenticationState();
}

function renderAuthenticationState() {
  const authenticated = Boolean(state.token && state.user);
  elements.loginButton.hidden = authenticated;
  elements.logoutButton.hidden = !authenticated;
  elements.accountDetails.hidden = !authenticated;
  elements.signedOutPanel.hidden = authenticated;
  elements.manager.hidden = !authenticated;
  elements.accountName.textContent = authenticated ? `@${state.user.login}` : '';
}

async function githubRequest(path, options = {}) {
  if (!state.token) throw new GitHubApiError(401, 'GitHub 로그인이 필요합니다.');

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), options.timeout || 30_000);
  const headers = new Headers(options.headers || {});
  headers.set('Accept', options.accept || 'application/vnd.github+json');
  headers.set('Authorization', `Bearer ${state.token}`);
  headers.set('X-GitHub-Api-Version', '2022-11-28');

  let body = options.body;
  if (body !== undefined && typeof body !== 'string') {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      method: options.method || 'GET',
      headers,
      body,
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('GitHub 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
    }
    throw new Error('GitHub에 연결할 수 없습니다. 네트워크 상태를 확인해 주세요.');
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (!response.ok) {
    let responseMessage = '';
    try {
      const errorBody = await response.json();
      if (typeof errorBody?.message === 'string') responseMessage = errorBody.message;
    } catch {
      // A generic status-based message is safer than exposing an unknown response body.
    }
    throw new GitHubApiError(
      response.status,
      `GitHub 요청이 실패했습니다. (${response.status})`,
      responseMessage,
    );
  }

  if (response.status === 204) return null;
  return options.responseType === 'text' ? response.text() : response.json();
}

async function verifyGitHubAccess(token) {
  state.token = token;
  try {
    const [user, repository] = await Promise.all([
      githubRequest('/user'),
      githubRequest(`/repos/${REPOSITORY}`),
    ]);
    const permissions = repository?.permissions || {};
    if (!(permissions.push || permissions.maintain || permissions.admin)) {
      throw new Error('이 GitHub 계정에는 활동을 게시할 권한이 없습니다.');
    }
    if (!user || typeof user.login !== 'string') {
      throw new Error('GitHub 사용자 정보를 확인할 수 없습니다.');
    }
    state.user = { login: user.login };
    return true;
  } catch (error) {
    state.token = null;
    state.user = null;
    throw error;
  }
}

function beginGitHubLogin() {
  if (state.busy) return;
  const authUrl = new URL('/api/auth', window.location.origin);
  authUrl.search = new URLSearchParams({
    provider: 'github',
    site_id: window.location.origin,
    scope: 'public_repo',
  }).toString();

  const popup = window.open(
    authUrl.toString(),
    'stayup-github-oauth',
    'width=960,height=700,resizable=yes,scrollbars=yes',
  );
  if (!popup) {
    setStatus('로그인 팝업이 차단되었습니다. 팝업을 허용한 뒤 다시 시도해 주세요.', 'error');
    return;
  }

  setStatus('GitHub 로그인 승인을 기다리고 있습니다.', 'info');
  elements.loginButton.disabled = true;
  let finished = false;

  const cleanup = () => {
    if (finished) return;
    finished = true;
    window.removeEventListener('message', onMessage);
    window.clearInterval(closedCheck);
    window.clearTimeout(loginTimeout);
    elements.loginButton.disabled = false;
  };

  const completeLogin = async token => {
    cleanup();
    setStatus('GitHub 계정과 저장소 권한을 확인하고 있습니다.', 'info');
    try {
      await verifyGitHubAccess(token);
      if (!writeSessionToken(token)) {
        throw new Error('브라우저 세션 저장소를 사용할 수 없습니다. 개인정보 보호 설정을 확인해 주세요.');
      }
      renderAuthenticationState();
      await loadManifests();
      setStatus(`${state.user.login} 계정으로 연결되었습니다.`, 'success');
    } catch (error) {
      resetSession();
      setStatus(friendlyError(error), 'error');
    }
  };

  const onMessage = event => {
    if (event.source !== popup || event.origin !== OAUTH_MESSAGE_ORIGIN) return;
    if (event.data === 'authorizing:github') {
      popup.postMessage('authorizing:github', OAUTH_MESSAGE_ORIGIN);
      return;
    }
    if (typeof event.data !== 'string') return;

    const successPrefix = 'authorization:github:success:';
    const errorPrefix = 'authorization:github:error:';
    if (event.data.startsWith(successPrefix)) {
      try {
        const payload = JSON.parse(event.data.slice(successPrefix.length));
        if (
          payload?.provider !== 'github' ||
          typeof payload.token !== 'string' ||
          payload.token.length < 20 ||
          payload.token.length > 512
        ) {
          throw new Error('invalid token payload');
        }
        void completeLogin(payload.token);
      } catch {
        cleanup();
        setStatus('GitHub 인증 응답이 올바르지 않습니다. 다시 로그인해 주세요.', 'error');
      }
      return;
    }

    if (event.data.startsWith(errorPrefix)) {
      cleanup();
      let message = 'GitHub 로그인을 완료하지 못했습니다.';
      try {
        const payload = JSON.parse(event.data.slice(errorPrefix.length));
        if (typeof payload?.message === 'string' && payload.message.length <= 240) {
          message = payload.message;
        }
      } catch {
        // Keep the generic message.
      }
      setStatus(message, 'error');
    }
  };

  window.addEventListener('message', onMessage);
  const closedCheck = window.setInterval(() => {
    if (!finished && popup.closed) {
      cleanup();
      setStatus('GitHub 로그인 창이 닫혔습니다.', 'warning');
    }
  }, 500);
  const loginTimeout = window.setTimeout(() => {
    if (!finished) {
      cleanup();
      try {
        popup.close();
      } catch {
        // Ignore cross-origin close failures.
      }
      setStatus('로그인 시간이 초과되었습니다. 다시 시도해 주세요.', 'warning');
    }
  }, 2 * 60 * 1000);
}

function readString(value, fieldName, maxLength, optional = false) {
  if (value === undefined || value === null || value === '') {
    if (optional) return '';
    throw new Error(`${fieldName} 항목이 비어 있습니다.`);
  }
  if (typeof value !== 'string') throw new Error(`${fieldName} 항목 형식이 올바르지 않습니다.`);
  const normalized = value.trim();
  if (!normalized && !optional) throw new Error(`${fieldName} 항목이 비어 있습니다.`);
  if (normalized.length > maxLength) throw new Error(`${fieldName} 항목이 너무 깁니다.`);
  return normalized;
}

function parseDateBoundary(value, usePeriodEnd = false) {
  const match = DATE_PATTERN.exec(value);
  if (!match) throw new Error('날짜는 YYYY, YYYY-MM 또는 YYYY-MM-DD 형식이어야 합니다.');

  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : usePeriodEnd ? 12 : 1;
  const day = match[3]
    ? Number(match[3])
    : usePeriodEnd
      ? new Date(Date.UTC(year, month, 0)).getUTCDate()
      : 1;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error('유효하지 않은 날짜입니다.');
  }

  const timestamp = Date.UTC(year, month - 1, day);
  const parsed = new Date(timestamp);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error('유효하지 않은 날짜입니다.');
  }
  return timestamp;
}

function validateImagePath(value) {
  const image = readString(value, '사진 경로', 300);
  let decodedImage;
  try {
    decodedImage = decodeURIComponent(image);
  } catch {
    throw new Error('사진 경로가 올바르지 않습니다.');
  }
  if (
    !IMAGE_PATTERN.test(image) ||
    decodedImage.includes('\\') ||
    decodedImage.split('/').includes('..')
  ) {
    throw new Error('사진 경로가 올바르지 않습니다.');
  }
  return image;
}

function activityPreviewUrl(imagePath) {
  const safePath = validateImagePath(imagePath);
  if (!safePath.startsWith('/images/activity-uploads/')) return safePath;
  if (!state.headSha || !/^[a-f0-9]{40}$/.test(state.headSha)) {
    throw new Error('업로드 사진의 GitHub 버전을 확인할 수 없습니다.');
  }
  const encodedPath = safePath
    .replace(/^\//, '')
    .split('/')
    .map(segment => encodeURIComponent(segment))
    .join('/');
  return `https://raw.githubusercontent.com/${REPOSITORY}/${state.headSha}/${encodedPath}`;
}

function normalizePhotos(rawPhotos) {
  if (rawPhotos === undefined || rawPhotos === null) return [];
  if (!Array.isArray(rawPhotos) || rawPhotos.length > MAX_PHOTOS - 1) {
    throw new Error(`사진은 활동 하나에 ${MAX_PHOTOS}장까지 넣을 수 있습니다.`);
  }
  return rawPhotos.map(rawPhoto => {
    const imageWidth = Number(rawPhoto?.imageWidth);
    const imageHeight = Number(rawPhoto?.imageHeight);
    if (![imageWidth, imageHeight].every(size => Number.isInteger(size) && size > 0 && size <= 10000)) {
      throw new Error('추가 사진 크기 정보가 올바르지 않습니다.');
    }
    const photo = { image: validateImagePath(rawPhoto.image), imageWidth, imageHeight };
    const imageAlt = readString(rawPhoto.imageAlt, '추가 사진 설명', 180, true);
    if (imageAlt) photo.imageAlt = imageAlt;
    return photo;
  });
}

function normalizeActivity(rawActivity) {
  if (!rawActivity || typeof rawActivity !== 'object' || Array.isArray(rawActivity)) {
    throw new Error('활동 데이터 형식이 올바르지 않습니다.');
  }

  const id = readString(rawActivity.id, '고유 ID', 80);
  if (!ID_PATTERN.test(id)) throw new Error('활동 고유 ID 형식이 올바르지 않습니다.');
  const date = readString(rawActivity.date, '시작일', 10);
  parseDateBoundary(date);
  const endDate = readString(rawActivity.endDate, '종료일', 10, true);
  if (endDate) {
    parseDateBoundary(endDate, true);
    if (parseDateBoundary(endDate, true) < parseDateBoundary(date)) {
      throw new Error('종료일은 시작일보다 빠를 수 없습니다.');
    }
  }

  const imageWidth = Number(rawActivity.imageWidth);
  const imageHeight = Number(rawActivity.imageHeight);
  if (
    !Number.isInteger(imageWidth) ||
    imageWidth < 1 ||
    imageWidth > 10000 ||
    !Number.isInteger(imageHeight) ||
    imageHeight < 1 ||
    imageHeight > 10000
  ) {
    throw new Error('사진 크기 정보가 올바르지 않습니다.');
  }

  const order = rawActivity.order === undefined ? 0 : Number(rawActivity.order);
  if (!Number.isInteger(order) || order < 0 || order > 9999) {
    throw new Error('활동 순서 정보가 올바르지 않습니다.');
  }

  if (typeof rawActivity.published !== 'boolean') {
    throw new Error('활동 공개 상태가 올바르지 않습니다.');
  }

  const badgeTone = readString(rawActivity.badgeTone, '강조 스타일', 20, true) || 'default';
  if (!BADGE_TONES.has(badgeTone)) throw new Error('강조 스타일이 올바르지 않습니다.');

  const activity = {
    id,
    date,
    category: readString(rawActivity.category, '분류', 60),
    title: readString(rawActivity.title, '제목', 140),
    description: readString(rawActivity.description, '설명', 600),
    image: validateImagePath(rawActivity.image),
    imageAlt: readString(rawActivity.imageAlt, '사진 설명', 180),
    imageWidth,
    imageHeight,
    order,
    published: rawActivity.published,
  };

  const displayDate = readString(rawActivity.displayDate, '표시 날짜', 40, true);
  const badge = readString(rawActivity.badge, '강조 문구', 50, true);
  if (endDate) activity.endDate = endDate;
  if (displayDate) activity.displayDate = displayDate;
  if (badge) {
    activity.badge = badge;
    activity.badgeTone = badgeTone;
  }
  const photos = normalizePhotos(rawActivity.photos);
  if (photos.length) activity.photos = photos;
  return activity;
}

function normalizeManifest(rawManifest, expectedTeam) {
  if (
    !rawManifest ||
    typeof rawManifest !== 'object' ||
    Array.isArray(rawManifest) ||
    rawManifest.team !== expectedTeam ||
    !Array.isArray(rawManifest.activities)
  ) {
    throw new Error(`${TEAMS[expectedTeam].label} 활동 파일 형식이 올바르지 않습니다.`);
  }

  const ids = new Set();
  const activities = rawManifest.activities.map(rawActivity => {
    const activity = normalizeActivity(rawActivity);
    if (ids.has(activity.id)) throw new Error(`중복된 활동 ID가 있습니다: ${activity.id}`);
    ids.add(activity.id);
    return activity;
  });
  return { team: expectedTeam, activities };
}

function normalizeSchedule(rawSchedule) {
  if (!rawSchedule || typeof rawSchedule !== 'object' || Array.isArray(rawSchedule)) {
    throw new Error('출전 일정 데이터 형식이 올바르지 않습니다.');
  }

  const id = readString(rawSchedule.id, '일정 고유 ID', 80);
  if (!ID_PATTERN.test(id)) throw new Error('일정 고유 ID 형식이 올바르지 않습니다.');
  const date = readString(rawSchedule.date, '시작일', 10);
  parseDateBoundary(date);
  const endDate = readString(rawSchedule.endDate, '종료일', 10, true);
  if (endDate) {
    parseDateBoundary(endDate, true);
    if (parseDateBoundary(endDate, true) < parseDateBoundary(date)) {
      throw new Error('일정 종료일은 시작일보다 빠를 수 없습니다.');
    }
  }

  const order = rawSchedule.order === undefined ? 0 : Number(rawSchedule.order);
  if (!Number.isInteger(order) || order < 0 || order > 9999) {
    throw new Error('일정 순서 정보가 올바르지 않습니다.');
  }
  if (typeof rawSchedule.published !== 'boolean') {
    throw new Error('일정 공개 상태가 올바르지 않습니다.');
  }

  const schedule = {
    id,
    date,
    title: readString(rawSchedule.title, '대회·행사명', 140),
    location: readString(rawSchedule.location, '장소', 120),
    order,
    published: rawSchedule.published,
  };
  const displayDate = readString(rawSchedule.displayDate, '표시 날짜', 40, true);
  const division = readString(rawSchedule.division, '출전 부문', 80, true);
  const description = readString(rawSchedule.description, '안내 문구', 600, true);
  if (endDate) schedule.endDate = endDate;
  if (displayDate) schedule.displayDate = displayDate;
  if (division) schedule.division = division;
  if (description) schedule.description = description;
  return schedule;
}

function normalizeScheduleManifest(rawManifest) {
  if (
    !rawManifest ||
    typeof rawManifest !== 'object' ||
    Array.isArray(rawManifest) ||
    rawManifest.team !== 'firehawks' ||
    !Array.isArray(rawManifest.schedules)
  ) {
    throw new Error('FireHawks 출전 일정 파일 형식이 올바르지 않습니다.');
  }

  const ids = new Set();
  const schedules = rawManifest.schedules.map(rawSchedule => {
    const schedule = normalizeSchedule(rawSchedule);
    if (ids.has(schedule.id)) throw new Error(`중복된 일정 ID가 있습니다: ${schedule.id}`);
    ids.add(schedule.id);
    return schedule;
  });
  return { team: 'firehawks', schedules };
}

async function getBranchHead() {
  const ref = await githubRequest(`/repos/${REPOSITORY}/git/ref/heads/${encodeURIComponent(BRANCH)}`);
  const sha = ref?.object?.sha;
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error('GitHub 브랜치 상태를 확인할 수 없습니다.');
  }
  return sha;
}

async function loadManifest(team, commitSha) {
  const path = TEAMS[team].dataPath;
  const raw = await githubRequest(
    `/repos/${REPOSITORY}/contents/${path}?ref=${encodeURIComponent(commitSha)}`,
    {
      accept: 'application/vnd.github.raw+json',
      responseType: 'text',
    },
  );
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${TEAMS[team].label} 활동 파일이 올바른 JSON이 아닙니다.`);
  }
  return normalizeManifest(parsed, team);
}

async function loadScheduleManifest(commitSha) {
  const raw = await githubRequest(
    `/repos/${REPOSITORY}/contents/${SCHEDULE_PATH}?ref=${encodeURIComponent(commitSha)}`,
    {
      accept: 'application/vnd.github.raw+json',
      responseType: 'text',
    },
  );
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('FireHawks 출전 일정 파일이 올바른 JSON이 아닙니다.');
  }
  return normalizeScheduleManifest(parsed);
}

async function loadManifests({ quiet = false } = {}) {
  if (!state.token) return;
  setBusy(true);
  if (!quiet) setStatus('GitHub에서 최신 활동을 불러오고 있습니다.', 'info');
  try {
    const headSha = await getBranchHead();
    const scheduleResultPromise = loadScheduleManifest(headSha).then(
      value => ({ value, error: null }),
      error => ({ value: null, error }),
    );
    const [stayup, firehawks, scheduleResult] = await Promise.all([
      loadManifest('stayup', headSha),
      loadManifest('firehawks', headSha),
      scheduleResultPromise,
    ]);
    const scheduleManifest = scheduleResult.value;
    const scheduleLoadError = scheduleResult.error;
    if (scheduleLoadError instanceof GitHubApiError && scheduleLoadError.status === 401) {
      throw scheduleLoadError;
    }
    if (scheduleLoadError) {
      console.error(
        '[관리 화면] FireHawks 출전 일정을 불러오지 못했습니다.',
        scheduleLoadError,
      );
    }
    state.headSha = headSha;
    state.manifests.stayup = stayup;
    state.manifests.firehawks = firehawks;
    state.scheduleManifest = scheduleManifest;
    renderManager();
    if (scheduleLoadError && !quiet) {
      setStatus(
        '활동 기록은 불러왔지만 FireHawks 출전 일정 파일을 불러오지 못했습니다. 일정 관리만 잠시 사용할 수 없습니다.',
        'warning',
      );
    } else if (!quiet) {
      setStatus('최신 활동과 출전 일정을 불러왔습니다.', 'success');
    }
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 401) resetSession();
    if (!quiet) setStatus(friendlyError(error), 'error');
    throw error;
  } finally {
    setBusy(false);
  }
}

function formatDate(date) {
  const match = DATE_PATTERN.exec(date);
  if (!match) return date;
  if (!match[2]) return match[1];
  if (!match[3]) return `${match[1]}. ${match[2]}`;
  return `${match[1]}. ${match[2]}. ${match[3]}`;
}

function activityDateLabel(activity) {
  if (activity.displayDate) return activity.displayDate;
  if (!activity.endDate) return formatDate(activity.date);
  return `${formatDate(activity.date)} — ${formatDate(activity.endDate)}`;
}

function sortActivities(activities) {
  return [...activities].sort((left, right) => {
    const dateDifference =
      parseDateBoundary(right.endDate || right.date, true) -
      parseDateBoundary(left.endDate || left.date, true);
    if (dateDifference !== 0) return dateDifference;
    if (right.order !== left.order) return right.order - left.order;
    return left.id.localeCompare(right.id, 'ko');
  });
}

function seoulTodayBoundary() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
}

function scheduleTemporalState(schedule) {
  const today = seoulTodayBoundary();
  const start = parseDateBoundary(schedule.date);
  const end = parseDateBoundary(schedule.endDate || schedule.date, true);
  if (end < today) return 'ended';
  if (start <= today) return 'ongoing';
  return 'upcoming';
}

function scheduleStateLabel(schedule) {
  if (!schedule.published) return { key: 'hidden', label: '사이트에서 숨김' };
  const temporalState = scheduleTemporalState(schedule);
  if (temporalState === 'ended') return { key: 'ended', label: '종료됨' };
  if (temporalState === 'ongoing') return { key: 'ongoing', label: '진행 중' };
  return { key: 'upcoming', label: '예정' };
}

function sortSchedules(schedules) {
  const stateOrder = { ongoing: 0, upcoming: 1, ended: 2 };
  return [...schedules].sort((left, right) => {
    const leftState = scheduleTemporalState(left);
    const rightState = scheduleTemporalState(right);
    if (stateOrder[leftState] !== stateOrder[rightState]) {
      return stateOrder[leftState] - stateOrder[rightState];
    }
    const leftStart = parseDateBoundary(left.date);
    const rightStart = parseDateBoundary(right.date);
    if (leftState === 'ended' && rightState === 'ended') {
      const leftEnd = parseDateBoundary(left.endDate || left.date, true);
      const rightEnd = parseDateBoundary(right.endDate || right.date, true);
      if (leftEnd !== rightEnd) return rightEnd - leftEnd;
    } else if (leftStart !== rightStart) {
      return leftStart - rightStart;
    }
    if (right.order !== left.order) return right.order - left.order;
    return left.id.localeCompare(right.id, 'ko');
  });
}

function renderManager() {
  const stayupCount = state.manifests.stayup?.activities.length || 0;
  const firehawksCount = state.manifests.firehawks?.activities.length || 0;
  elements.stayupCount.textContent = `${stayupCount}개`;
  elements.firehawksCount.textContent = `${firehawksCount}개`;

  elements.teamButtons.forEach(button => {
    const selected = button.dataset.team === state.selectedTeam;
    button.classList.toggle('is-active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });

  const team = TEAMS[state.selectedTeam];
  const manifest = state.manifests[state.selectedTeam];
  elements.selectedTeamTitle.textContent = `${team.label} 활동 목록`;
  renderActivityList(manifest?.activities || []);

  const showScheduleManager = state.selectedTeam === 'firehawks';
  elements.scheduleManager.hidden = !showScheduleManager;
  if (showScheduleManager) {
    if (state.scheduleManifest) {
      renderScheduleList(state.scheduleManifest.schedules);
    } else {
      elements.scheduleSummary.textContent = '출전 일정을 불러오지 못했습니다.';
      elements.scheduleList.replaceChildren();
      const unavailable = createElement('div', 'empty-state');
      unavailable.append(
        createElement('strong', '', '출전 일정 관리만 잠시 사용할 수 없습니다.'),
        createElement('span', '', '새로고침 후에도 계속되면 일정 데이터 파일을 확인해 주세요.'),
      );
      elements.scheduleList.append(unavailable);
      elements.addScheduleButton.disabled = true;
    }
  }
}

function renderActivityList(activities) {
  elements.activityList.replaceChildren();
  const publishedCount = activities.filter(activity => activity.published).length;
  const hiddenCount = activities.length - publishedCount;
  elements.activitySummary.textContent = `공개 ${publishedCount}개 · 숨김 ${hiddenCount}개 · 총 ${activities.length}개`;

  if (activities.length === 0) {
    const empty = createElement('div', 'empty-state');
    empty.append(
      createElement('strong', '', '등록된 활동이 없습니다.'),
      createElement('span', '', '새 활동 등록 버튼으로 첫 기록을 추가하세요.'),
    );
    elements.activityList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  sortActivities(activities).forEach(activity => {
    const card = createElement('article', 'activity-card');
    if (!activity.published) card.classList.add('is-hidden');

    const imageContainer = createElement('div', 'activity-card__image');
    const image = document.createElement('img');
    image.src = activityPreviewUrl(activity.image);
    image.alt = activity.imageAlt;
    image.width = activity.imageWidth;
    image.height = activity.imageHeight;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener(
      'error',
      () => {
        image.remove();
        imageContainer.append(createElement('span', 'visibility-label', '사진 확인 필요'));
      },
      { once: true },
    );
    imageContainer.append(image);
    if (!activity.published) {
      imageContainer.append(createElement('span', 'visibility-label', '사이트에서 숨김'));
    }

    const body = createElement('div', 'activity-card__body');
    const meta = createElement('div', 'activity-meta');
    meta.append(
      createElement('span', 'category-label', activity.category),
      createElement('span', '', activityDateLabel(activity)),
    );
    if (activity.badge) meta.append(createElement('span', '', activity.badge));
    if (activity.photos) meta.append(createElement('span', '', `사진 ${activity.photos.length + 1}장`));
    const title = createElement('h4', '', activity.title);
    const description = createElement('p', 'activity-card__description', activity.description);
    body.append(meta, title, description);

    const actions = createElement('div', 'activity-card__actions');
    const editButton = createElement('button', 'card-button', '수정');
    editButton.type = 'button';
    editButton.addEventListener('click', () => openEditor(activity));
    const visibilityButton = createElement(
      'button',
      `card-button${activity.published ? ' card-button--hide' : ''}`,
      activity.published ? '숨기기' : '다시 공개',
    );
    visibilityButton.type = 'button';
    visibilityButton.addEventListener('click', () => {
      void toggleActivityVisibility(activity);
    });
    actions.append(editButton, visibilityButton);

    card.append(imageContainer, body, actions);
    fragment.append(card);
  });
  elements.activityList.append(fragment);
}

function renderScheduleList(schedules) {
  elements.scheduleList.replaceChildren();
  const activeCount = schedules.filter(
    schedule => schedule.published && scheduleTemporalState(schedule) !== 'ended',
  ).length;
  const endedCount = schedules.filter(
    schedule => schedule.published && scheduleTemporalState(schedule) === 'ended',
  ).length;
  const hiddenCount = schedules.filter(schedule => !schedule.published).length;
  elements.scheduleSummary.textContent =
    `공개 예정·진행 ${activeCount}개 · 공개 종료 ${endedCount}개 · 숨김 ${hiddenCount}개 · 총 ${schedules.length}개`;

  if (schedules.length === 0) {
    const empty = createElement('div', 'empty-state');
    empty.append(
      createElement('strong', '', '등록된 출전 일정이 없습니다.'),
      createElement('span', '', '새 일정 등록 버튼으로 다음 출전 일정을 추가하세요.'),
    );
    elements.scheduleList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  sortSchedules(schedules).forEach(schedule => {
    const temporalState = scheduleTemporalState(schedule);
    const visibleState = scheduleStateLabel(schedule);
    const card = createElement('article', 'schedule-admin-card');
    if (!schedule.published) card.classList.add('is-hidden');
    if (temporalState === 'ended') card.classList.add('is-ended');

    const body = createElement('div', 'schedule-admin-card__body');
    const meta = createElement('div', 'schedule-admin-card__meta');
    meta.append(
      createElement(
        'span',
        `schedule-state schedule-state--${visibleState.key}`,
        visibleState.label,
      ),
      createElement('span', '', activityDateLabel(schedule)),
    );

    const title = createElement('h4', '', schedule.title);
    const facts = createElement('p', 'schedule-admin-card__facts');
    facts.append(createElement('span', '', `장소 · ${schedule.location}`));
    if (schedule.division) {
      facts.append(createElement('span', '', `출전 부문 · ${schedule.division}`));
    }
    body.append(meta, title, facts);
    if (schedule.description) {
      body.append(createElement('p', 'schedule-admin-card__description', schedule.description));
    }

    const actions = createElement('div', 'schedule-admin-card__actions');
    const editButton = createElement('button', 'card-button', '수정');
    editButton.type = 'button';
    editButton.addEventListener('click', () => openScheduleEditor(schedule));
    const visibilityButton = createElement(
      'button',
      `card-button${schedule.published ? ' card-button--hide' : ''}`,
      schedule.published ? '숨기기' : '다시 공개',
    );
    visibilityButton.type = 'button';
    visibilityButton.addEventListener('click', () => {
      void toggleScheduleVisibility(schedule);
    });
    actions.append(editButton, visibilityButton);

    card.append(body, actions);
    fragment.append(card);
  });
  elements.scheduleList.append(fragment);
}

function photosFromActivity(activity) {
  if (!activity) return [];
  return [activity, ...(activity.photos || [])].map(({ image, imageAlt, imageWidth, imageHeight }) => ({
    image, imageAlt: imageAlt || '', imageWidth, imageHeight,
  }));
}

function releasePhoto(photo) {
  if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
}

// 편집창의 사진을 바꾸고, 진행 중이던 사진 변환은 취소합니다.
function resetPhotos(activity = null) {
  state.imageProcessVersion += 1;
  state.imageProcessing = false;
  state.photos.forEach(releasePhoto);
  state.photos = photosFromActivity(activity);
  elements.activityImage.value = '';
  renderPhotos();
  syncSaveButtons();
}

// '대표 사진 설명' 입력란은 항상 첫 번째 사진의 설명을 보여줍니다.
function rearrangePhotos(change) {
  if (state.photos[0]) state.photos[0].imageAlt = elements.activityImageAlt.value.trim();
  const previousCover = state.photos[0];
  change(state.photos);
  if (!previousCover) {
    // 사진보다 설명을 먼저 적었다면 그대로 둡니다.
    if (state.photos[0]) state.photos[0].imageAlt = elements.activityImageAlt.value.trim();
  } else if (state.photos[0] !== previousCover) {
    elements.activityImageAlt.value = state.photos[0]?.imageAlt || '';
    if (state.photos[0] && !state.photos[0].imageAlt) {
      setStatus('대표 사진이 바뀌었습니다. 아래 대표 사진 설명을 새로 적어 주세요.', 'warning');
    }
  }
  renderPhotos();
}

function renderPhotos() {
  const total = state.photos.length;
  elements.photoList.replaceChildren(...state.photos.map((photo, index) => {
    const item = createElement('li', 'photo-item');
    const preview = createElement('img');
    preview.src = photo.previewUrl || activityPreviewUrl(photo.image);
    preview.alt = photo.imageAlt || `${index + 1}번째 사진`;
    const body = createElement('div', 'photo-item__body');
    body.append(
      createElement('strong', '', index === 0 ? '대표 사진' : `${index + 1}번째 사진`),
      createElement('p', '', photo.blob
        ? `새 사진 · ${photo.imageWidth} × ${photo.imageHeight}px · ${Math.max(1, Math.round(photo.blob.size / 1024)).toLocaleString('ko-KR')}KB · 위치정보 제거됨`
        : `저장된 사진 · ${photo.imageWidth} × ${photo.imageHeight}px`),
    );
    const actions = createElement('div', 'photo-item__actions');
    const addAction = (label, description, disabled, change) => {
      const button = createElement('button', 'card-button', label);
      button.type = 'button';
      button.disabled = disabled;
      button.setAttribute('aria-label', `${index + 1}번째 사진 ${description}`);
      button.addEventListener('click', () => {
        rearrangePhotos(change);
        elements.photoList.focus();
      });
      actions.append(button);
    };
    const move = target => photos => photos.splice(target, 0, ...photos.splice(index, 1));
    if (index > 0) addAction('대표로', '대표 사진으로 지정', false, move(0));
    addAction('↑', '앞으로 옮기기', index === 0, move(index - 1));
    addAction('↓', '뒤로 옮기기', index === total - 1, move(index + 1));
    addAction('빼기', '빼기', false, photos => photos.splice(index, 1).forEach(releasePhoto));
    body.append(actions);
    item.append(preview, body);
    return item;
  }));
  elements.photoList.hidden = total === 0;
  elements.imageHelp.textContent = total === 0
    ? '사진이 한 장 이상 필요합니다.'
    : `사진 ${total}장 · 최대 ${MAX_PHOTOS}장. 목록에는 대표 사진이 보이고, 누르면 이 순서대로 넘겨 봅니다.`;
}

function openEditor(activity = null) {
  if (state.busy || !state.manifests[state.selectedTeam]) return;
  state.editorInvoker = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
  clearEditorConflict('activity');
  clearEditorStatus();
  elements.activityForm.reset();
  resetPhotos(activity);
  elements.editorFields.scrollTop = 0;
  state.editingActivity = activity ? { ...activity } : null;

  const team = state.selectedTeam;
  elements.activityTeam.value = team;
  elements.activityId.value = activity?.id || '';
  elements.editorTeamLabel.textContent = TEAMS[team].label.toUpperCase();
  elements.editorTitle.textContent = activity ? '활동 수정' : '새 활동 등록';
  elements.activityDate.value = activity?.date || '';
  elements.activityEndDate.value = activity?.endDate || '';
  elements.activityDisplayDate.value = activity?.displayDate || '';
  elements.activityCategory.value = activity?.category || '';
  elements.activityTitle.value = activity?.title || '';
  elements.activityDescription.value = activity?.description || '';
  elements.activityBadge.value = activity?.badge || '';
  elements.activityBadgeTone.value = activity?.badgeTone || 'default';
  elements.activityImageAlt.value = activity?.imageAlt || '';
  elements.activityPublished.checked = activity ? activity.published : true;
  setEditorBusy(false);

  if (typeof elements.editorDialog.showModal === 'function') {
    elements.editorDialog.showModal();
  } else {
    elements.editorDialog.setAttribute('open', '');
  }
  const avoidOpeningKeyboard = window.matchMedia('(pointer: coarse)').matches
    || window.innerWidth <= 820;
  window.setTimeout(() => {
    elements.editorFields.scrollTop = 0;
    (avoidOpeningKeyboard ? elements.closeEditorButton : elements.activityDate).focus();
  }, 0);
}

function closeEditor() {
  if (elements.editorFields.disabled) return;
  const invoker = state.editorInvoker;
  state.editorInvoker = null;
  if (elements.editorDialog.open && typeof elements.editorDialog.close === 'function') {
    elements.editorDialog.close();
  } else {
    elements.editorDialog.removeAttribute('open');
  }
  state.editingActivity = null;
  clearEditorConflict('activity');
  resetPhotos();
  clearEditorStatus();
  window.setTimeout(() => {
    if (invoker?.isConnected) {
      invoker.focus();
    } else if (!elements.manager.hidden) {
      elements.addButton.focus();
    }
  }, 0);
}

function openScheduleEditor(schedule = null) {
  if (
    state.busy ||
    state.selectedTeam !== 'firehawks' ||
    !state.scheduleManifest
  ) {
    return;
  }
  state.scheduleEditorInvoker = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
  clearEditorConflict('schedule');
  clearScheduleEditorStatus();
  elements.scheduleForm.reset();
  elements.scheduleEditorFields.scrollTop = 0;
  state.editingSchedule = schedule ? { ...schedule } : null;

  elements.scheduleId.value = schedule?.id || '';
  elements.scheduleEditorTitle.textContent = schedule ? '출전 일정 수정' : '새 출전 일정 등록';
  elements.scheduleDate.value = schedule?.date || '';
  elements.scheduleEndDate.value = schedule?.endDate || '';
  elements.scheduleDisplayDate.value = schedule?.displayDate || '';
  elements.scheduleTitle.value = schedule?.title || '';
  elements.scheduleLocation.value = schedule?.location || '';
  elements.scheduleDivision.value = schedule?.division || '';
  elements.scheduleDescription.value = schedule?.description || '';
  elements.schedulePublished.checked = schedule ? schedule.published : true;
  setScheduleEditorBusy(false);

  if (typeof elements.scheduleEditorDialog.showModal === 'function') {
    elements.scheduleEditorDialog.showModal();
  } else {
    elements.scheduleEditorDialog.setAttribute('open', '');
  }
  const avoidOpeningKeyboard = window.matchMedia('(pointer: coarse)').matches
    || window.innerWidth <= 820;
  window.setTimeout(() => {
    elements.scheduleEditorFields.scrollTop = 0;
    (avoidOpeningKeyboard ? elements.closeScheduleEditorButton : elements.scheduleDate).focus();
  }, 0);
}

function closeScheduleEditor() {
  if (elements.scheduleEditorFields.disabled) return;
  const invoker = state.scheduleEditorInvoker;
  state.scheduleEditorInvoker = null;
  if (
    elements.scheduleEditorDialog.open &&
    typeof elements.scheduleEditorDialog.close === 'function'
  ) {
    elements.scheduleEditorDialog.close();
  } else {
    elements.scheduleEditorDialog.removeAttribute('open');
  }
  state.editingSchedule = null;
  clearEditorConflict('schedule');
  clearScheduleEditorStatus();
  window.setTimeout(() => {
    if (invoker?.isConnected) {
      invoker.focus();
    } else if (!elements.scheduleManager.hidden) {
      elements.addScheduleButton.focus();
    }
  }, 0);
}

async function decodeImage(file) {
  if ('createImageBitmap' in window) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall back to an HTMLImageElement. Modern browsers apply EXIF orientation while decoding.
    }
  }

  const sourceUrl = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = 'async';
  image.src = sourceUrl;
  try {
    await image.decode();
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      cleanup: () => URL.revokeObjectURL(sourceUrl),
    };
  } catch {
    URL.revokeObjectURL(sourceUrl);
    throw new Error('사진을 읽을 수 없습니다. 다른 파일을 선택해 주세요.');
  }
}

function canvasToWebp(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (!blob || blob.type !== 'image/webp') {
          reject(new Error('이 브라우저에서 WebP 사진을 만들 수 없습니다. 최신 브라우저를 사용해 주세요.'));
          return;
        }
        resolve(blob);
      },
      'image/webp',
      WEBP_QUALITY,
    );
  });
}

async function processSelectedImage(file, processVersion) {
  if (processVersion !== state.imageProcessVersion) return;
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('JPEG, PNG 또는 WebP 사진만 선택할 수 있습니다.');
  }
  if (file.size < 1 || file.size > MAX_IMAGE_BYTES) {
    throw new Error('사진은 15MB 이하여야 합니다.');
  }

  state.imageProcessing = true;
  syncSaveButtons();
  setStatus('사진 방향을 보정하고 위치정보를 제거하는 중입니다.', 'info');

  let decoded;
  try {
    decoded = await decodeImage(file);
    if (processVersion !== state.imageProcessVersion) return;
    if (
      !Number.isInteger(decoded.width) ||
      !Number.isInteger(decoded.height) ||
      decoded.width < 1 ||
      decoded.height < 1 ||
      decoded.width > 30000 ||
      decoded.height > 30000
    ) {
      throw new Error('사진 크기를 확인할 수 없습니다.');
    }

    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('사진 변환을 시작할 수 없습니다.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(decoded.source, 0, 0, width, height);
    const blob = await canvasToWebp(canvas);

    if (processVersion !== state.imageProcessVersion) return;
    rearrangePhotos(photos => photos.push({
      blob, previewUrl: URL.createObjectURL(blob), imageAlt: '', imageWidth: width, imageHeight: height,
    }));
  } finally {
    decoded?.cleanup();
    if (processVersion === state.imageProcessVersion) {
      state.imageProcessing = false;
      syncSaveButtons();
    }
  }
}

// 여러 장을 고르면 한 장씩 변환합니다. 한 장이 실패해도 나머지는 계속합니다.
async function addSelectedPhotos(files) {
  if (state.imageProcessing) {
    setStatus('앞서 고른 사진을 변환하고 있습니다. 끝난 뒤 다시 선택해 주세요.', 'warning');
    return;
  }
  const room = MAX_PHOTOS - state.photos.length;
  if (room < 1) {
    setStatus(`사진은 활동 하나에 ${MAX_PHOTOS}장까지 넣을 수 있습니다.`, 'warning');
    return;
  }
  const accepted = files.slice(0, room);
  const version = ++state.imageProcessVersion;
  const problems = [];
  let added = 0;
  for (const file of accepted) {
    try {
      await processSelectedImage(file, version);
      added += 1;
    } catch (error) {
      problems.push(`${file.name}: ${friendlyError(error)}`);
    }
    if (version !== state.imageProcessVersion) return;
  }
  if (files.length > room) problems.push(`최대 ${MAX_PHOTOS}장이라 ${files.length - room}장은 넣지 않았습니다.`);
  if (problems.length) setStatus(`${added ? `${added}장을 추가했습니다. ` : ''}${problems.join(' ')}`, added ? 'warning' : 'error');
  else setStatus(`사진 ${added}장을 추가했습니다. 원본과 위치정보는 저장되지 않습니다.`, 'success');
}

function generateActivityId(team, date, activities) {
  const compactDate = date.replaceAll('-', '');
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const random = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).padStart(6, '0');
    const id = `${team}-${compactDate}-${random}`.slice(0, 80);
    if (!activities.some(activity => activity.id === id)) return id;
  }
  throw new Error('활동 고유 ID를 만들 수 없습니다. 다시 시도해 주세요.');
}

function nextOrderForDate(activities, date, ignoredId = '') {
  const sameDateOrders = activities
    .filter(activity => activity.id !== ignoredId && activity.date === date)
    .map(activity => activity.order || 0);
  const nextOrder = (sameDateOrders.length ? Math.max(...sameDateOrders) : -1) + 1;
  if (nextOrder > 9999) throw new Error('같은 날짜에 등록된 활동 순서가 너무 많습니다.');
  return nextOrder;
}

function optionalField(activity, key, value) {
  if (value) activity[key] = value;
}

function buildActivityFromForm() {
  const manifest = state.manifests[state.selectedTeam];
  if (!manifest) throw new Error('활동 목록을 먼저 불러와 주세요.');

  const original = state.editingActivity;
  const date = elements.activityDate.value.trim();
  parseDateBoundary(date);
  const endDate = elements.activityEndDate.value.trim();
  if (endDate) {
    parseDateBoundary(endDate, true);
    if (parseDateBoundary(endDate, true) < parseDateBoundary(date)) {
      throw new Error('종료일은 시작일보다 빠를 수 없습니다.');
    }
  }

  if (!state.photos.length) throw new Error('활동 사진을 한 장 이상 선택해 주세요.');
  const id = original?.id || generateActivityId(state.selectedTeam, date, manifest.activities);
  const stamp = Date.now().toString(36);
  state.photos.forEach((photo, index) => {
    if (photo.blob) photo.image = `/images/activity-uploads/${id}-${stamp}${index ? `-${index + 1}` : ''}.webp`;
  });
  const [cover, ...extras] = state.photos;
  const order =
    original && original.date === date
      ? original.order
      : nextOrderForDate(manifest.activities, date, original?.id);

  const activity = {
    id,
    date,
    category: elements.activityCategory.value.trim(),
    title: elements.activityTitle.value.trim(),
    description: elements.activityDescription.value.trim(),
    image: cover.image,
    imageAlt: elements.activityImageAlt.value.trim(),
    imageWidth: cover.imageWidth,
    imageHeight: cover.imageHeight,
    photos: extras,
    order,
    published: elements.activityPublished.checked,
  };
  optionalField(activity, 'endDate', endDate);
  optionalField(activity, 'displayDate', elements.activityDisplayDate.value.trim());
  const badge = elements.activityBadge.value.trim();
  optionalField(activity, 'badge', badge);
  if (badge) activity.badgeTone = elements.activityBadgeTone.value;
  return normalizeActivity(activity);
}

function generateScheduleId(date, schedules) {
  const compactDate = date.replaceAll('-', '');
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const random = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).padStart(6, '0');
    const id = `firehawks-schedule-${compactDate}-${random}`.slice(0, 80);
    if (!schedules.some(schedule => schedule.id === id)) return id;
  }
  throw new Error('일정 고유 ID를 만들 수 없습니다. 다시 시도해 주세요.');
}

function nextScheduleOrderForDate(schedules, date, ignoredId = '') {
  const sameDateOrders = schedules
    .filter(schedule => schedule.id !== ignoredId && schedule.date === date)
    .map(schedule => schedule.order || 0);
  const nextOrder = (sameDateOrders.length ? Math.max(...sameDateOrders) : -1) + 1;
  if (nextOrder > 9999) throw new Error('같은 날짜에 등록된 일정 순서가 너무 많습니다.');
  return nextOrder;
}

function buildScheduleFromForm() {
  const manifest = state.scheduleManifest;
  if (!manifest) throw new Error('출전 일정 목록을 먼저 불러와 주세요.');

  const original = state.editingSchedule;
  const date = elements.scheduleDate.value.trim();
  parseDateBoundary(date);
  const endDate = elements.scheduleEndDate.value.trim();
  if (endDate) {
    parseDateBoundary(endDate, true);
    if (parseDateBoundary(endDate, true) < parseDateBoundary(date)) {
      throw new Error('일정 종료일은 시작일보다 빠를 수 없습니다.');
    }
  }

  const id = original?.id || generateScheduleId(date, manifest.schedules);
  const order =
    original && original.date === date
      ? original.order
      : nextScheduleOrderForDate(manifest.schedules, date, original?.id);
  const schedule = {
    id,
    date,
    title: elements.scheduleTitle.value.trim(),
    location: elements.scheduleLocation.value.trim(),
    order,
    published: elements.schedulePublished.checked,
  };
  optionalField(schedule, 'endDate', endDate);
  optionalField(schedule, 'displayDate', elements.scheduleDisplayDate.value.trim());
  optionalField(schedule, 'division', elements.scheduleDivision.value.trim());
  optionalField(schedule, 'description', elements.scheduleDescription.value.trim());
  return normalizeSchedule(schedule);
}

function editorFieldKeys(key) {
  return key === 'image' ? ['image', 'imageWidth', 'imageHeight', 'photos'] : [key];
}

function sameEditorField(key, left, right) {
  return editorFieldKeys(key).every(name => (
    JSON.stringify(left?.[name] ?? '') === JSON.stringify(right?.[name] ?? '')
  ));
}

function copyEditorField(key, source, target) {
  editorFieldKeys(key).forEach(name => {
    if (source[name] === undefined) delete target[name];
    else target[name] = source[name];
  });
}

function mergeEditorChanges(kind, original, draft, latest) {
  const merged = { ...latest };
  const conflicts = [];
  editorConfig(kind).fields.forEach(([key, label]) => {
    if (sameEditorField(key, original, draft)) return;
    if (!sameEditorField(key, original, latest) && !sameEditorField(key, draft, latest)) {
      conflicts.push({ key, label });
    } else {
      copyEditorField(key, draft, merged);
    }
  });
  return { latest, draft, merged, conflicts };
}

function clearEditorConflict(kind) {
  const config = editorConfig(kind);
  state[config.conflictKey] = null;
  config.panel.hidden = true;
  config.panel.replaceChildren();
  config.fields.forEach(([, , input]) => { input.disabled = false; });
  if (kind === 'activity') elements.photoList.inert = false;
  syncSaveButtons();
}

function applyEditorMerge(kind, review) {
  const config = editorConfig(kind);
  state[config.originalKey] = { ...review.latest };
  config.fields.forEach(([key, , input]) => {
    if (key === 'image') return;
    if (key === 'published') input.checked = review.merged.published;
    else input.value = review.merged[key] || (key === 'badgeTone' ? 'default' : '');
  });
  if (kind === 'activity' && !sameEditorField('image', review.merged, review.draft)) {
    resetPhotos(review.merged);
  }
  clearEditorConflict(kind);
  setStatus('최신 변경과 작성 내용을 합쳤습니다. 내용을 확인한 뒤 저장 버튼을 다시 눌러 주세요.', 'warning');
}

function conflictValue(key, item) {
  if (key === 'published') return item.published ? '공개' : '숨김';
  if (key === 'badgeTone') return item.badgeTone === 'muted' ? '차분하게' : '기본';
  return item[key] || '(비어 있음)';
}

function showEditorConflict(kind, review) {
  const config = editorConfig(kind);
  state[config.conflictKey] = review;
  config.panel.replaceChildren();
  config.panel.hidden = false;
  config.fields.forEach(([, , input]) => { input.disabled = true; });
  if (kind === 'activity') elements.photoList.inert = true;
  config.panel.append(createElement('h3', '', review.retry ? '최신 내용 확인이 필요합니다' : '다른 관리자의 변경을 확인하세요'));

  if (review.retry) {
    config.panel.append(createElement('p', '', '작성 내용은 그대로 유지했습니다. 연결이 복구되면 최신 내용을 다시 확인해 주세요.'));
    const retry = createElement('button', 'button button--quiet', '최신 내용 다시 확인');
    retry.type = 'button';
    retry.addEventListener('click', () => {
      if (!state.busy) void recoverEditorConflict(kind, review.draft);
    });
    config.panel.append(retry);
  } else if (!review.latest) {
    config.panel.append(createElement('p', '', '이 기록이 삭제되어 기존 기록에 저장할 수 없습니다. 작성 내용은 유지했습니다. 새 기록으로 이어서 작성할 수 있습니다.'));
    const recreate = createElement('button', 'button button--quiet', '새 기록으로 이어서 작성');
    recreate.type = 'button';
    recreate.addEventListener('click', () => {
      state[config.originalKey] = null;
      clearEditorConflict(kind);
      if (kind === 'activity') {
        elements.activityId.value = '';
        elements.editorTitle.textContent = '새 활동 등록';
        // 삭제된 기록의 사진은 남아 있다고 볼 수 없어 새로 고른 사진만 옮깁니다.
        rearrangePhotos(photos => photos.splice(0, photos.length, ...photos.filter(photo => photo.blob)));
      } else {
        elements.scheduleId.value = '';
        elements.scheduleEditorTitle.textContent = '새 출전 일정 등록';
      }
      setStatus(kind === 'activity' && !state.photos.length
        ? '입력 내용을 새 활동으로 옮겼습니다. 사진을 선택한 뒤 저장해 주세요.'
        : '입력 내용을 새 기록으로 옮겼습니다. 확인한 뒤 저장해 주세요.', 'warning');
    });
    config.panel.append(recreate);
  } else {
    config.panel.append(createElement('p', '', '같은 항목을 서로 다르게 수정했습니다. 아래에서 사용할 내용을 선택하세요. 나머지 작성 내용과 최신 변경은 함께 보존됩니다.'));
    const choices = [];
    review.conflicts.forEach(({ key, label }) => {
      const row = createElement('div', 'editor-conflict__row');
      row.append(createElement('strong', '', label));
      const comparison = createElement('div', 'editor-conflict__comparison');
      [['내 입력', review.draft], ['최신 내용', review.latest]].forEach(([title, item]) => {
        const value = createElement('div', 'editor-conflict__value');
        value.append(createElement('strong', '', title));
        if (key === 'image') {
          const pending = item === review.draft ? state.photos : [];
          const strip = createElement('div', 'editor-conflict__photos');
          photosFromActivity(item).forEach((photo, index) => {
            const preview = createElement('img');
            preview.src = pending[index]?.previewUrl || activityPreviewUrl(photo.image);
            preview.alt = `${title} ${index + 1}번째 사진`;
            strip.append(preview);
          });
          value.append(strip);
        } else {
          value.append(createElement('p', '', conflictValue(key, item)));
        }
        comparison.append(value);
      });
      const choice = createElement('select');
      choice.setAttribute('aria-label', `${label}: 사용할 내용`);
      [['', '사용할 내용 선택'], ['latest', '최신 내용 사용'], ['draft', '내 입력 사용']].forEach(([value, text]) => {
        const option = createElement('option', '', text);
        option.value = value;
        choice.append(option);
      });
      row.append(comparison, choice);
      config.panel.append(row);
      choices.push({ key, choice });
    });
    const apply = createElement('button', 'button button--primary', '선택한 내용으로 계속 편집');
    apply.type = 'button';
    apply.addEventListener('click', () => {
      const missing = choices.find(({ choice }) => !choice.value);
      if (missing) {
        setStatus('각 항목에서 사용할 내용을 선택해 주세요.', 'warning');
        missing.choice.focus();
        return;
      }
      choices.forEach(({ key, choice }) => copyEditorField(key, review[choice.value], review.merged));
      applyEditorMerge(kind, review);
    });
    config.panel.append(apply);
  }
  syncSaveButtons();
  config.fieldset.scrollTop = 0;
  window.setTimeout(() => config.panel.focus(), 0);
}

function reviewLatestEditorItem(kind, draft) {
  const config = editorConfig(kind);
  const original = state[config.originalKey];
  if (!config.items) throw new Error('최신 목록을 불러오지 못했습니다. 다시 확인해 주세요.');
  if (!original) {
    clearEditorConflict(kind);
    setStatus('최신 목록을 확인했습니다. 입력 내용은 유지되어 있으니 저장 버튼을 다시 눌러 주세요.', 'warning');
    return;
  }
  const latest = config.items.find(item => item.id === original.id);
  const review = latest ? mergeEditorChanges(kind, original, draft, latest) : { latest: null, draft };
  if (latest && review.conflicts.length === 0) {
    applyEditorMerge(kind, review);
  } else {
    showEditorConflict(kind, review);
    setStatus('작성 내용이 보존되어 있습니다. 편집창의 변경 확인을 완료한 뒤 저장해 주세요.', 'warning');
  }
}

async function recoverEditorConflict(kind, draft) {
  try {
    await loadManifests({ quiet: true });
    reviewLatestEditorItem(kind, draft);
  } catch (error) {
    if (state.token) showEditorConflict(kind, { retry: true, draft });
    setStatus(friendlyError(error), 'error');
  }
}

function editorVersionIsCurrent(kind, draft) {
  const config = editorConfig(kind);
  const original = state[config.originalKey];
  if (state[config.conflictKey]) {
    setStatus('편집창에서 다른 관리자의 변경을 먼저 확인해 주세요.', 'warning');
    config.panel.focus();
    return false;
  }
  if (!original) return true;
  const latest = config.items?.find(item => item.id === original.id);
  if (latest && original.order === latest.order &&
      config.fields.every(([key]) => sameEditorField(key, original, latest))) return true;
  reviewLatestEditorItem(kind, draft);
  return false;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('error', () => reject(new Error('변환된 사진을 읽을 수 없습니다.')));
    reader.addEventListener('load', () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('변환된 사진을 읽을 수 없습니다.'));
        return;
      }
      const separator = reader.result.indexOf(',');
      if (separator === -1) {
        reject(new Error('변환된 사진 형식이 올바르지 않습니다.'));
        return;
      }
      resolve(reader.result.slice(separator + 1));
    });
    reader.readAsDataURL(blob);
  });
}

async function createBlob(content, encoding) {
  const result = await githubRequest(`/repos/${REPOSITORY}/git/blobs`, {
    method: 'POST',
    body: { content, encoding },
  });
  if (typeof result?.sha !== 'string') throw new Error('GitHub 파일 객체를 만들지 못했습니다.');
  return result.sha;
}

async function commitData({ dataPath, payload, images = [], message }) {
  const expectedHead = state.headSha;
  if (!expectedHead) throw new Error('저장소 기준 버전을 확인할 수 없습니다. 새로고침해 주세요.');
  const currentHead = await getBranchHead();
  if (currentHead !== expectedHead) throw new ContentConflictError();

  const baseCommit = await githubRequest(`/repos/${REPOSITORY}/git/commits/${currentHead}`);
  const baseTreeSha = baseCommit?.tree?.sha;
  if (typeof baseTreeSha !== 'string') throw new Error('GitHub 기준 파일 트리를 확인할 수 없습니다.');

  const jsonContent = `${JSON.stringify(payload, null, 2)}\n`;
  const jsonBlobSha = await createBlob(jsonContent, 'utf-8');
  const imageEntries = [];
  for (const { image, blob } of images) {
    imageEntries.push({
      path: image.replace(/^\//, ''),
      mode: '100644',
      type: 'blob',
      sha: await createBlob(await blobToBase64(blob), 'base64'),
    });
  }

  const treeEntries = [
    {
      path: dataPath,
      mode: '100644',
      type: 'blob',
      sha: jsonBlobSha,
    },
    ...imageEntries,
  ];

  const tree = await githubRequest(`/repos/${REPOSITORY}/git/trees`, {
    method: 'POST',
    body: { base_tree: baseTreeSha, tree: treeEntries },
  });
  if (typeof tree?.sha !== 'string') throw new Error('GitHub 변경 파일 트리를 만들지 못했습니다.');

  const commit = await githubRequest(`/repos/${REPOSITORY}/git/commits`, {
    method: 'POST',
    body: {
      message,
      tree: tree.sha,
      parents: [currentHead],
    },
  });
  if (typeof commit?.sha !== 'string') throw new Error('GitHub 커밋을 만들지 못했습니다.');

  try {
    await githubRequest(`/repos/${REPOSITORY}/git/refs/heads/${encodeURIComponent(BRANCH)}`, {
      method: 'PATCH',
      body: { sha: commit.sha, force: false },
    });
  } catch (error) {
    if (error instanceof GitHubApiError && (error.status === 409 || error.status === 422)) {
      try {
        const latestHead = await getBranchHead();
        if (latestHead !== currentHead) throw new ContentConflictError();
      } catch (headError) {
        if (headError instanceof ContentConflictError) throw headError;
      }
    }
    throw error;
  }
  return commit.sha;
}

function buildCommitMessage(action, title) {
  const cleanTitle = title.replace(/\s+/g, ' ').trim().slice(0, 80);
  return `cms: ${TEAMS[state.selectedTeam].label} 활동 ${action} - ${cleanTitle}`;
}

async function saveActivity(event) {
  event.preventDefault();
  if (state.busy || state.imageProcessing) {
    setStatus('사진 변환 또는 다른 저장 작업이 끝날 때까지 기다려 주세요.', 'warning');
    return;
  }
  if (!elements.activityForm.reportValidity()) return;

  let activity;
  try {
    activity = buildActivityFromForm();
    if (!editorVersionIsCurrent('activity', activity)) return;
  } catch (error) {
    setStatus(friendlyError(error), 'error');
    return;
  }

  const original = state.editingActivity;
  if (original?.published && !activity.published) {
    const confirmed = window.confirm(
      '이 활동을 사이트에서 숨길까요? 기록과 사진은 삭제되지 않으며 나중에 다시 공개할 수 있습니다.',
    );
    if (!confirmed) return;
  }

  const manifest = state.manifests[state.selectedTeam];
  const activities = original
    ? manifest.activities.map(item => (item.id === original.id ? activity : item))
    : [...manifest.activities, activity];
  const nextManifest = { team: state.selectedTeam, activities };
  const images = state.photos.filter(photo => photo.blob);
  const action = original ? '수정' : '추가';

  setEditorBusy(true);
  setBusy(true);
  setStatus('사진과 활동 내용을 하나의 안전한 커밋으로 저장하고 있습니다.', 'info');
  try {
    const commitSha = await commitData({
      dataPath: TEAMS[state.selectedTeam].dataPath,
      payload: nextManifest,
      images,
      message: buildCommitMessage(action, activity.title),
    });
    state.manifests[state.selectedTeam] = nextManifest;
    state.headSha = commitSha;
    setEditorBusy(false);
    closeEditor();
    renderManager();
    setStatus('저장이 완료되었습니다. Vercel 배포 후 사이트에 자동 반영됩니다.', 'success');
  } catch (error) {
    if (error instanceof ContentConflictError) {
      await recoverEditorConflict('activity', activity);
    } else {
      if (error instanceof GitHubApiError && error.status === 401) resetSession();
      setStatus(friendlyError(error), 'error');
    }
  } finally {
    setEditorBusy(false);
    setBusy(false);
  }
}

async function toggleActivityVisibility(activity) {
  if (state.busy) return;
  if (activity.published) {
    const confirmed = window.confirm(
      '이 활동을 사이트에서 숨길까요? 기록과 사진은 삭제되지 않으며 언제든 다시 공개할 수 있습니다.',
    );
    if (!confirmed) return;
  }

  const manifest = state.manifests[state.selectedTeam];
  const nextActivity = { ...activity, published: !activity.published };
  const nextManifest = {
    team: state.selectedTeam,
    activities: manifest.activities.map(item =>
      item.id === activity.id ? nextActivity : item,
    ),
  };
  const action = nextActivity.published ? '공개' : '숨김';

  setBusy(true);
  setStatus(`활동을 ${action} 처리하고 있습니다.`, 'info');
  try {
    const commitSha = await commitData({
      dataPath: TEAMS[state.selectedTeam].dataPath,
      payload: nextManifest,
      message: buildCommitMessage(action, activity.title),
    });
    state.manifests[state.selectedTeam] = nextManifest;
    state.headSha = commitSha;
    renderManager();
    setStatus(
      nextActivity.published
        ? '활동을 다시 공개했습니다. 배포 후 사이트에 표시됩니다.'
        : '활동을 숨겼습니다. 기록과 사진은 안전하게 보존됩니다.',
      'success',
    );
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 401) resetSession();
    setStatus(friendlyError(error), error instanceof ContentConflictError ? 'warning' : 'error');
    if (error instanceof ContentConflictError) {
      try {
        await loadManifests();
      } catch {
        // loadManifests already reports the failure.
      }
    }
  } finally {
    setBusy(false);
  }
}

function buildScheduleCommitMessage(action, title) {
  const cleanTitle = title.replace(/\s+/g, ' ').trim().slice(0, 80);
  return `cms: FireHawks 출전 일정 ${action} - ${cleanTitle}`;
}

async function saveSchedule(event) {
  event.preventDefault();
  if (state.busy) {
    setStatus('다른 저장 작업이 끝날 때까지 기다려 주세요.', 'warning');
    return;
  }
  if (!elements.scheduleForm.reportValidity()) return;

  let schedule;
  try {
    schedule = buildScheduleFromForm();
    if (!editorVersionIsCurrent('schedule', schedule)) return;
  } catch (error) {
    setStatus(friendlyError(error), 'error');
    return;
  }

  const original = state.editingSchedule;
  if (original?.published && !schedule.published) {
    const confirmed = window.confirm(
      '이 출전 일정을 사이트에서 숨길까요? 일정은 삭제되지 않으며 나중에 다시 공개할 수 있습니다.',
    );
    if (!confirmed) return;
  }

  const manifest = state.scheduleManifest;
  const schedules = original
    ? manifest.schedules.map(item => (item.id === original.id ? schedule : item))
    : [...manifest.schedules, schedule];
  const nextManifest = { team: 'firehawks', schedules };
  const action = original ? '수정' : '추가';

  setScheduleEditorBusy(true);
  setBusy(true);
  setStatus('출전 일정을 안전한 GitHub 커밋으로 저장하고 있습니다.', 'info');
  try {
    const commitSha = await commitData({
      dataPath: SCHEDULE_PATH,
      payload: nextManifest,
      message: buildScheduleCommitMessage(action, schedule.title),
    });
    state.scheduleManifest = nextManifest;
    state.headSha = commitSha;
    setScheduleEditorBusy(false);
    closeScheduleEditor();
    renderManager();
    setStatus('출전 일정 저장이 완료되었습니다. Vercel 배포 후 사이트에 자동 반영됩니다.', 'success');
  } catch (error) {
    if (error instanceof ContentConflictError) {
      await recoverEditorConflict('schedule', schedule);
    } else {
      if (error instanceof GitHubApiError && error.status === 401) resetSession();
      setStatus(friendlyError(error), 'error');
    }
  } finally {
    setScheduleEditorBusy(false);
    setBusy(false);
  }
}

async function toggleScheduleVisibility(schedule) {
  if (state.busy || !state.scheduleManifest) return;
  if (schedule.published) {
    const confirmed = window.confirm(
      '이 출전 일정을 사이트에서 숨길까요? 일정은 삭제되지 않으며 언제든 다시 공개할 수 있습니다.',
    );
    if (!confirmed) return;
  }

  const nextSchedule = { ...schedule, published: !schedule.published };
  const nextManifest = {
    team: 'firehawks',
    schedules: state.scheduleManifest.schedules.map(item =>
      item.id === schedule.id ? nextSchedule : item,
    ),
  };
  const action = nextSchedule.published ? '공개' : '숨김';

  setBusy(true);
  setStatus(`출전 일정을 ${action} 처리하고 있습니다.`, 'info');
  try {
    const commitSha = await commitData({
      dataPath: SCHEDULE_PATH,
      payload: nextManifest,
      message: buildScheduleCommitMessage(action, schedule.title),
    });
    state.scheduleManifest = nextManifest;
    state.headSha = commitSha;
    renderManager();
    setStatus(
      nextSchedule.published
        ? '출전 일정을 다시 공개했습니다. 배포 후 사이트에 표시됩니다.'
        : '출전 일정을 숨겼습니다. 일정은 안전하게 보존됩니다.',
      'success',
    );
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 401) resetSession();
    setStatus(friendlyError(error), error instanceof ContentConflictError ? 'warning' : 'error');
    if (error instanceof ContentConflictError) {
      try {
        await loadManifests();
      } catch {
        // loadManifests already reports the failure.
      }
    }
  } finally {
    setBusy(false);
  }
}

function selectTeam(team) {
  if (!TEAMS[team] || state.busy) return;
  state.selectedTeam = team;
  renderManager();
}

async function restoreSession() {
  const token = readSessionToken();
  if (!token) {
    resetSession();
    setStatus('GitHub에 로그인하면 활동 기록을 관리할 수 있습니다.', 'info');
    return;
  }

  setStatus('기존 GitHub 로그인을 확인하고 있습니다.', 'info');
  elements.loginButton.disabled = true;
  try {
    await verifyGitHubAccess(token);
    renderAuthenticationState();
    await loadManifests();
    setStatus(`${state.user.login} 계정으로 연결되었습니다.`, 'success');
  } catch (error) {
    resetSession();
    setStatus(friendlyError(error), 'warning');
  } finally {
    elements.loginButton.disabled = false;
  }
}

elements.loginButton.addEventListener('click', beginGitHubLogin);
elements.logoutButton.addEventListener('click', () => {
  if (state.busy) return;
  resetSession();
  setStatus('로그아웃했습니다. 이 탭에 저장된 GitHub 토큰을 삭제했습니다.', 'success');
});
elements.refreshButton.addEventListener('click', () => {
  void loadManifests().catch(() => {});
});
elements.addButton.addEventListener('click', () => openEditor());
elements.addScheduleButton.addEventListener('click', () => openScheduleEditor());
elements.teamButtons.forEach(button => {
  button.addEventListener('click', () => selectTeam(button.dataset.team));
});
elements.closeEditorButton.addEventListener('click', closeEditor);
elements.cancelEditorButton.addEventListener('click', closeEditor);
elements.editorDialog.addEventListener('cancel', event => {
  event.preventDefault();
  if (elements.editorFields.disabled) {
    return;
  }
  closeEditor();
});
elements.closeScheduleEditorButton.addEventListener('click', closeScheduleEditor);
elements.cancelScheduleEditorButton.addEventListener('click', closeScheduleEditor);
elements.scheduleEditorDialog.addEventListener('cancel', event => {
  event.preventDefault();
  if (elements.scheduleEditorFields.disabled) return;
  closeScheduleEditor();
});
elements.activityImage.addEventListener('change', () => {
  const files = [...(elements.activityImage.files || [])];
  elements.activityImage.value = '';
  if (files.length) void addSelectedPhotos(files);
});
elements.activityForm.addEventListener('submit', event => {
  void saveActivity(event);
});
elements.scheduleForm.addEventListener('submit', event => {
  void saveSchedule(event);
});
elements.activityPublished.addEventListener('change', syncSaveButtons);
elements.schedulePublished.addEventListener('change', syncSaveButtons);

void restoreSession();
