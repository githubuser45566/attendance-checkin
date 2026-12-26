// Smart Attendance Native App Controller v1.1.3 (Stitch Waste Water-Drop Brand Icon)

const APP_VERSION = '1.1.4';
const APP_WEB_VERSION = '1.1.4.17';
const NATIVE_VERSION_CODE = 15;
const LOCAL_RETENTION_DAYS = 61;
const DURABLE_KEYS = [
  'app_auth_session',
  'app_active_shift',
  'app_pending_events',
  'app_pending_punches',
  'app_pending_task_updates',
  'app_local_shift_history',
  'app_appearance'
];
const PRIMARY_API = 'https://attendance.stitchwaste.in';
const LOCAL_API = 'http://192.168.1.45:5055';
const FALLBACK_API = LOCAL_API;
const ADMIN_PHONES = ['9334057028', '9958360040'];

// Default Workplace Sites Registry (dynamically synced from GET /api/config/sites)
let SITES = {
  SW_Office: { id: 'SW_Office', name: 'SW Office, Chander Vihar', shortName: 'SW Office', lat: 28.6341896, lng: 77.2984507, radiusMeters: 120 },
  Devasya: { id: 'Devasya', name: 'Devasya City Centre, Shahdara', shortName: 'Devasya City Centre', lat: 28.6552641, lng: 77.3000944, radiusMeters: 150 },
  NPCL_KP4: { id: 'NPCL_KP4', name: 'NPCL KP-4, Greater Noida', shortName: 'NPCL KP-4', lat: 28.4875107, lng: 77.5333647, radiusMeters: 250 },
  NPCL_KP1: { id: 'NPCL_KP1', name: 'NPCL KP-1, Greater Noida', shortName: 'NPCL KP-1', lat: 28.4683085, lng: 77.5050581, radiusMeters: 250 },
  NPCL_KP2: { id: 'NPCL_KP2', name: 'NPCL KP-2, Greater Noida', shortName: 'NPCL KP-2', lat: 28.4601248, lng: 77.4924289, radiusMeters: 250 },
  NPCL_KP3: { id: 'NPCL_KP3', name: 'NPCL KP-3, Greater Noida', shortName: 'NPCL KP-3', lat: 28.4775046, lng: 77.4858642, radiusMeters: 250 },
  NPCL_Sigma4: { id: 'NPCL_Sigma4', name: 'NPCL Sigma-4, Greater Noida', shortName: 'NPCL Sigma-4', lat: 28.4525252, lng: 77.5600518, radiusMeters: 250 },
  NPCL_Surajpur: { id: 'NPCL_Surajpur', name: 'NPCL Surajpur Substation', shortName: 'NPCL Surajpur', lat: 28.504950, lng: 77.461210, radiusMeters: 250 }
};

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

class AttendanceApp {
  constructor() {
    this.apiBase = PRIMARY_API;
    this.currentEmployee = null;
    this.sessionToken = null;
    this.deviceId = null;
    this.userCoords = null;
    this.activeSite = null;
    this.isInsideGeofence = false;
    this.activeShift = null;
    this.dutyTimerInterval = null;
    this.taskPollInterval = null;
    this.secretTapCount = 0;
    this.lastSecretTap = 0;

    this.cachedRoster = [];
    this.adminTab = 'roster';
    this.adminTaskStatusFilter = 'all';
    this.cachedAdminTasks = [];
    this.cachedAdminTemplates = [];
    this.activeDetailTaskId = null;

    this.empTab = 'attendance';
    this.empTaskFilter = 'active';
    this.cachedMyTasks = [];
    this.activeEmpTaskId = null;
    this.tasksOfflineMode = false;

    // v1.0.7 state: silent diagnostics, break tracking, task photo proof, custom date selection & OTA
    this.deviceInfo = {};
    this.activeBreak = null;
    this.pendingTaskPhotoBase64 = null;
    this.pendingTaskPhotoMeta = null;
    this._camStream = null;
    this._camHudTimer = null;
    this._camGpsWatchId = null;
    this._camTorchOn = false;
    this._camTaskContext = null;
    this._camFrameMode = 'auto';
    this._camSensorUiDeg = 0;
    this._camGravity = null;
    this._pendingWaShare = null;
    this.totalBreakMinutes = 0;
    this.shiftTiming = null;
    this.todaySchedule = null;
    this.pendingPreviousShift = null;
    this.selectedBreakType = 'lunch';
    this.pendingTaskPhotoBase64 = null;
    this.cachedDeviceMap = {};
    this.activeClientLogPhone = null;
    this._flushingDiagLogs = false;
    this._activeDetailImgUrl = null;
    this.selectedAdminShiftDates = [];
    this._otaChecking = false;
    this._punchInFlight = false;
    this.fcmToken = null;
    this._pushListenersAttached = false;
    this._pushToastTimer = null;
    this._lastToastData = null;
    this.tallyRatesSubtab = 'history';
    this._tallyCompareCache = [];
    this._tallySearchTimer = null;
    this._billViewer = { sourceRef: '', pdfDoc: null, zoom: 1.0, imgBlobUrl: null, pageCount: 0, rendering: false };
    this._pdfJsLoadingPromise = null;
    this._pdfWorkerBlobUrl = null;
  }

  escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  getISTParts(date = new Date()) {
    const shifted = new Date(date.getTime() + 5.5 * 3600 * 1000);
    const iso = shifted.toISOString();
    const dateStr = iso.slice(0, 10);
    const timeStr = iso.slice(11, 19);
    return {
      dateStr,
      timeStr,
      hmStr: timeStr.slice(0, 5),
      timestampStr: `${dateStr} ${timeStr}`
    };
  }

  async hydrateDurableStorage() {
    const prefs = window.Capacitor?.Plugins?.Preferences;
    if (!prefs || typeof prefs.get !== 'function') return;
    for (const key of DURABLE_KEYS) {
      try {
        const lsVal = localStorage.getItem(key);
        const res = await prefs.get({ key });
        const prefVal = res?.value ?? null;
        if (lsVal === null && prefVal !== null) {
          localStorage.setItem(key, prefVal);
        } else if (lsVal !== null && prefVal === null) {
          await prefs.set({ key, value: lsVal });
        }
      } catch {}
    }
  }

  writeDurableKey(key, rawOrObj) {
    const val = typeof rawOrObj === 'string' ? rawOrObj : JSON.stringify(rawOrObj);
    try { localStorage.setItem(key, val); } catch {}
    try {
      const prefs = window.Capacitor?.Plugins?.Preferences;
      if (prefs && typeof prefs.set === 'function') {
        prefs.set({ key, value: val }).catch(() => {});
      }
    } catch {}
  }

  removeDurableKey(key) {
    try { localStorage.removeItem(key); } catch {}
    try {
      const prefs = window.Capacitor?.Plugins?.Preferences;
      if (prefs && typeof prefs.remove === 'function') {
        prefs.remove({ key }).catch(() => {});
      }
    } catch {}
  }

  getAuthHeaders(extra = {}) {
    const h = { ...extra };
    if (this.sessionToken) h.Authorization = `Bearer ${this.sessionToken}`;
    return h;
  }

  async init() {
    this.installGlobalErrorHandlers();
    await this.hydrateDurableStorage();
    this.migrateLegacyPendingPunches();
    await this.loadDeviceIdentity();
    this.logDiag('info', 'BOOT', `App v${APP_VERSION} started`, {
      model: this.deviceInfo?.model || '',
      osVersion: this.deviceInfo?.osVersion || ''
    });
    this.initClock();
    this.renderOnboardingBranding();
    await this.resolveApiServer();
    await this.loadSiteRegistry();

    const savedSession = localStorage.getItem('app_auth_session');
    if (savedSession) {
      try {
        const parsed = JSON.parse(savedSession);
        if (parsed && parsed.token) {
          this.currentEmployee = parsed;
          this.sessionToken = parsed.token;
          const isAdmin = this.isCurrentUserAdmin();
          if (isAdmin) {
            this.syncNativeBrand('sw');
            this.showAdminDashboard();
          } else {
            this.applyTheme(this.currentEmployee.company || 'sw');
            this.syncNativeBrand();
            this.renderDashboardHeader();
            this.showDashboard();
          }
        } else {
          localStorage.removeItem('app_auth_session');
          this.syncNativeBrand('default');
          this.openOnboarding();
        }
      } catch {
        this.syncNativeBrand('default');
        this.openOnboarding();
      }
    } else {
      this.syncNativeBrand('default');
      this.openOnboarding();
    }

    this.initAppearance();
    this.restoreActiveShift();
    if (this.currentEmployee && this.sessionToken) {
      this.restoreCachedTasks();
      this.updateSyncBanner();
      this.syncOfflineAndServerState();
      this.loadMyTasks();
      this.syncNativeSiteCheckState();
      this.initPushNotifications();
      this.refreshNotificationCount();
    } else {
      this.syncNativeSiteCheckState();
    }

    this.refreshLocation();
    this.showPendingOtaChangelog();
    this.checkForUpdates();
    this.registerAppLifecycleHooks();
    this.startTaskPolling();
    window.addEventListener('online', async () => {
      await this.resolveApiServer();
      await this.syncOfflineAndServerState();
      this.flushDiagLogs();
      this.checkOtaWebUpdate();
    });
    if (this.currentEmployee && this.sessionToken) {
      setTimeout(() => this.flushDiagLogs(), 1500);
    }
  }

  installGlobalErrorHandlers() {
    window.addEventListener('error', ev => {
      this.logDiag('error', 'JS_ERROR', ev?.message || 'Uncaught window error', {
        source: ev?.filename ? String(ev.filename).split('/').pop() : '',
        line: ev?.lineno || 0
      });
    });
    window.addEventListener('unhandledrejection', ev => {
      const reason = ev?.reason?.message || String(ev?.reason || 'Unhandled rejection');
      this.logDiag('error', 'PROMISE', reason);
    });
  }

  logDiag(level = 'info', tag = 'APP', message = '', meta = null) {
    try {
      let buf = [];
      try { buf = JSON.parse(localStorage.getItem('app_diag_logs') || '[]'); } catch {}
      if (!Array.isArray(buf)) buf = [];
      buf.push({
        ts: new Date().toISOString(),
        level: ['info', 'warn', 'error'].includes(level) ? level : 'info',
        tag: String(tag || 'APP').slice(0, 32),
        message: String(message || '').slice(0, 450),
        meta: meta && typeof meta === 'object' ? meta : undefined,
        appVersion: APP_VERSION
      });
      if (buf.length > 150) buf = buf.slice(-150);
      localStorage.setItem('app_diag_logs', JSON.stringify(buf));
    } catch {}
  }

  async flushDiagLogs() {
    if (this._flushingDiagLogs || !this.sessionToken || !this.currentEmployee) return;
    let buf = [];
    try { buf = JSON.parse(localStorage.getItem('app_diag_logs') || '[]'); } catch {}
    if (!Array.isArray(buf) || buf.length === 0) return;

    this._flushingDiagLogs = true;
    const batch = buf.slice(0, 100);
    try {
      const controller = new AbortController();
      const tId = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${this.apiBase}/api/telemetry/client-logs`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          appVersion: APP_VERSION,
          deviceId: this.deviceId,
          deviceInfo: this.deviceInfo || {},
          entries: batch
        }),
        signal: controller.signal
      });
      clearTimeout(tId);
      if (res.ok) {
        let latestBuf = [];
        try { latestBuf = JSON.parse(localStorage.getItem('app_diag_logs') || '[]'); } catch {}
        const remaining = Array.isArray(latestBuf) ? latestBuf.slice(batch.length) : [];
        localStorage.setItem('app_diag_logs', JSON.stringify(remaining));
      }
    } catch {} finally {
      this._flushingDiagLogs = false;
    }
  }

  isCurrentUserAdmin() {
    return Boolean(
      this.currentEmployee &&
      (this.currentEmployee.role === 'admin' || ADMIN_PHONES.includes(this.currentEmployee.phone))
    );
  }

  registerAppLifecycleHooks() {
    try {
      const capApp = window.Capacitor?.Plugins?.App;
      if (capApp && typeof capApp.addListener === 'function') {
        capApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive && this.currentEmployee && this.sessionToken) {
            this.refreshLocation();
            this.syncOfflineAndServerState();
            this.syncNativeSiteCheckState();
            this.flushDiagLogs();
            this.checkOtaWebUpdate();
            this.refreshNotificationCount();
            if (this.isCurrentUserAdmin() && document.getElementById('screen-admin-dashboard').style.display !== 'none') {
              this.refreshAdminData();
            } else {
              this.loadMyTasks();
            }
          }
        });
        capApp.addListener('backButton', () => this.handleHardwareBack(capApp));
      }
    } catch {}
  }

  handleHardwareBack(capApp) {
    const modalClosers = [
      ['modal-camera-capture', () => this.closeTaskCameraModal()],
      ['modal-tally-bill-viewer', () => this.closeTallyBillViewer()],
      ['modal-wa-share-prompt', () => this.closeWaSharePrompt()],
      ['modal-add-tally-quote', () => this.closeAddTallyQuoteModal()],
      ['modal-action-confirm', () => this.closeConfirmModal()],
      ['modal-work-sites', () => this.closeWorkSitesModal()],
      ['modal-notifications', () => this.closeNotificationsModal()],
      ['modal-admin-close-shift', () => this.closeAdminShiftModal()],
      ['modal-warning', () => this.closeModal()],
      ['modal-break', () => this.closeBreakModal()],
      ['modal-emp-task-update', () => this.closeEmployeeTaskModal()],
      ['modal-task-detail', () => this.closeTaskDetailModal()],
      ['modal-assign-task', () => this.closeAssignTaskModal()],
      ['modal-add-employee', () => this.closeAddEmployeeModal()],
      ['modal-change-pin', () => this.closeChangePinModal()],
      ['modal-client-logs', () => this.closeClientLogsModal()],
      ['modal-settings', () => this.closeSettings()],
      ['modal-update', () => this.closeUpdateModal()]
    ];
    for (const [id, closeFn] of modalClosers) {
      const el = document.getElementById(id);
      if (el && el.style.display !== 'none' && el.style.display !== '') {
        closeFn();
        return;
      }
    }
    const dash = document.getElementById('screen-dashboard');
    if (dash && dash.style.display !== 'none' && this.empTab !== 'attendance') {
      this.switchEmployeeTab('attendance');
      return;
    }
    const adminDash = document.getElementById('screen-admin-dashboard');
    if (adminDash && adminDash.style.display !== 'none' && this.adminTab !== 'roster') {
      this.switchAdminTab('roster');
      return;
    }
    if (capApp && typeof capApp.minimizeApp === 'function') {
      capApp.minimizeApp();
    }
  }

  startTaskPolling() {
    if (this.taskPollInterval) clearInterval(this.taskPollInterval);
    this.taskPollInterval = setInterval(() => {
      if (!this.currentEmployee || !this.sessionToken) return;
      this.syncOfflineAndServerState();
      this.flushDiagLogs();
      const adminVisible = document.getElementById('screen-admin-dashboard').style.display !== 'none';
      if (adminVisible && this.isCurrentUserAdmin()) {
        this.loadAdminTasks();
        if (this.adminTab === 'muster') this.loadAdminMuster();
      } else if (document.getElementById('screen-dashboard').style.display !== 'none') {
        this.loadMyTasks();
      }
    }, 30000);
  }

  formatRelativeAge(isoStr) {
    if (!isoStr) return 'just now';
    const ms = Date.parse(isoStr);
    if (isNaN(ms)) return 'just now';
    const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.round(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    const remMin = diffMin % 60;
    return `${diffHr}h ${remMin}m ago`;
  }

  async syncNativeSiteCheckState() {
    try {
      const plugin = window.Capacitor?.Plugins?.AttendanceSiteCheck;
      if (!plugin || typeof plugin.setState !== 'function') return;
      const isAdmin = Boolean(this.isCurrentUserAdmin() || !this.sessionToken);
      if (isAdmin) {
        await plugin.setState({
          isAdmin: true,
          onDuty: false,
          apiBase: this.apiBase || PRIMARY_API,
          fallbackApiBase: FALLBACK_API,
          sessionToken: '',
          siteName: ''
        });
      } else {
        await plugin.setState({
          isAdmin: false,
          onDuty: Boolean(this.activeShift),
          apiBase: this.apiBase || PRIMARY_API,
          fallbackApiBase: FALLBACK_API,
          sessionToken: this.sessionToken || '',
          siteName: this.activeShift?.siteName || this.currentEmployee?.assignedSite || 'Workplace'
        });
      }
    } catch {}
  }

  async initPushNotifications() {
    if (!this.currentEmployee || !this.sessionToken) return;
    const push = window.Capacitor?.Plugins?.PushNotifications;
    if (!push) return;

    try {
      if (typeof push.createChannel === 'function') {
        await push.createChannel({
          id: 'attendance_tasks',
          name: 'Tasks & Follow-ups',
          description: 'Assigned tasks, follow-up pings, and task review alerts',
          importance: 5,
          visibility: 1,
          vibration: true
        }).catch(() => {});
        await push.createChannel({
          id: 'attendance_admin',
          name: 'Admin Alerts',
          description: 'Website quote enquiries and off-site employee alerts',
          importance: 5,
          visibility: 1,
          vibration: true
        }).catch(() => {});
      }

      if (!this._pushListenersAttached && typeof push.addListener === 'function') {
        this._pushListenersAttached = true;

        push.addListener('registration', (token) => {
          const val = token?.value || '';
          if (val) {
            this.fcmToken = val;
            this.registerFcmTokenWithServer(val);
          }
        });

        push.addListener('registrationError', (err) => {
          this.logDiag('warn', 'FCM_REG', err?.error || 'FCM registration error');
        });

        push.addListener('pushNotificationReceived', (notification) => {
          const title = notification?.title || 'Smart Attendance';
          const body = notification?.body || '';
          const data = notification?.data || {};
          this.showPushToast(title, body, data);
          this.refreshNotificationCount();
          if (this.isCurrentUserAdmin()) {
            if (this.adminTab === 'muster') this.loadAdminMuster();
            this.loadAdminTasks();
          } else {
            this.loadMyTasks();
          }
        });

        push.addListener('pushNotificationActionPerformed', (action) => {
          const data = action?.notification?.data || {};
          this.refreshNotificationCount();
          this.handlePushNotificationAction(data);
        });
      }

      let perm = await push.checkPermissions();
      if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
        perm = await push.requestPermissions();
      }
      if (perm.receive === 'granted') {
        await push.register();
      }
    } catch (err) {
      this.logDiag('warn', 'FCM_INIT', err?.message || 'Push setup failed');
    }
  }

  async registerFcmTokenWithServer(token) {
    if (!this.sessionToken || !token) return;
    try {
      await fetch(`${this.apiBase}/api/push/register`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          fcmToken: token,
          deviceId: this.deviceId,
          platform: 'android'
        })
      });
    } catch {}
  }

  showPushToast(title, body, data = null) {
    const el = document.getElementById('push-toast');
    const titleEl = document.getElementById('push-toast-title');
    const bodyEl = document.getElementById('push-toast-body');
    if (!el || !titleEl || !bodyEl) return;

    this._lastToastData = data;
    titleEl.innerText = title || 'Notification';
    bodyEl.innerText = body || '';
    el.style.display = 'block';
    if (this._pushToastTimer) clearTimeout(this._pushToastTimer);
    this._pushToastTimer = setTimeout(() => this.hidePushToast(), 7000);
  }

  hidePushToast() {
    const el = document.getElementById('push-toast');
    if (el) el.style.display = 'none';
    if (this._pushToastTimer) {
      clearTimeout(this._pushToastTimer);
      this._pushToastTimer = null;
    }
  }

  onPushToastTap() {
    const data = this._lastToastData;
    this.hidePushToast();
    if (data) this.handlePushNotificationAction(data);
  }

  updateNotificationBadges(count) {
    const n = Math.max(0, Number(count) || 0);
    for (const id of ['badge-admin-notifications', 'badge-emp-notifications']) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (n > 0) {
        el.innerText = n > 99 ? '99+' : String(n);
        el.style.display = 'inline-block';
      } else {
        el.style.display = 'none';
      }
    }
  }

  async refreshNotificationCount() {
    if (!this.sessionToken) return;
    try {
      const res = await fetch(`${this.apiBase}/api/notifications?limit=30`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();
      this._cachedNotifications = Array.isArray(data.notifications) ? data.notifications : [];
      this.updateNotificationBadges(data.unreadCount || 0);
    } catch {}
  }

  async openNotificationsModal() {
    const modal = document.getElementById('modal-notifications');
    if (modal) modal.style.display = 'flex';
    // Clear Android launcher icon badge & tray notifications once opened (Option 2B)
    try {
      const push = window.Capacitor?.Plugins?.PushNotifications;
      if (push && typeof push.removeAllDeliveredNotifications === 'function') {
        await push.removeAllDeliveredNotifications();
      }
    } catch {}
    await this.refreshNotificationFeed(true);
  }

  closeNotificationsModal() {
    const modal = document.getElementById('modal-notifications');
    if (modal) modal.style.display = 'none';
  }

  async refreshNotificationFeed(markRead = false) {
    const listEl = document.getElementById('notifications-list');
    if (!this.sessionToken) return;
    try {
      const res = await fetch(`${this.apiBase}/api/notifications?limit=40`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const items = Array.isArray(data.notifications) ? data.notifications : [];
      this._cachedNotifications = items;
      this.renderNotificationsList(items);

      if (markRead && (data.unreadCount || 0) > 0) {
        fetch(`${this.apiBase}/api/notifications/read`, {
          method: 'POST',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({})
        }).catch(() => {});
        this.updateNotificationBadges(0);
      } else {
        this.updateNotificationBadges(markRead ? 0 : (data.unreadCount || 0));
      }
    } catch {
      if (Array.isArray(this._cachedNotifications) && this._cachedNotifications.length) {
        this.renderNotificationsList(this._cachedNotifications);
      } else if (listEl) {
        listEl.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 16px 0;">Unable to load alerts offline.</p>';
      }
    }
  }

  renderNotificationsList(items) {
    const listEl = document.getElementById('notifications-list');
    if (!listEl) return;
    if (!items || !items.length) {
      listEl.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 20px 0;">No notifications yet.</p>';
      return;
    }
    this._alertItems = items;
    listEl.innerHTML = items.map((n, idx) => {
      const ageText = n.createdAt ? this.formatRelativeAge(n.createdAt) : '';
      const cls = n.read ? 'notif-read' : 'notif-unread';
      return `
        <div class="timeline-item ${cls}" onclick="app.onNotificationItemTap(${idx})" style="cursor: pointer;">
          <div class="timeline-head">
            <strong>${this.escHtml(n.title || 'Notification')}</strong>
            <span style="font-size: 11px; color: var(--text-muted);">${this.escHtml(ageText)}</span>
          </div>
          <div style="font-size: 12px; color: var(--text-muted); margin-top: 3px; line-height: 1.4;">${this.escHtml(n.body || '')}</div>
        </div>
      `;
    }).join('');
  }

  onNotificationItemTap(idx) {
    const item = (this._alertItems || [])[idx];
    this.closeNotificationsModal();
    if (item?.data) this.handlePushNotificationAction(item.data);
  }

  async handlePushNotificationAction(data = {}) {
    if (!this.currentEmployee || !this.sessionToken) return;
    const type = String(data.type || '');
    const screen = String(data.screen || '');

    if (screen === 'admin_muster' || ['NEW_ENQUIRY', 'EMPLOYEE_OFFSITE'].includes(type)) {
      if (this.isCurrentUserAdmin()) {
        this.showAdminDashboard();
        this.switchAdminTab('muster');
      }
      return;
    }

    if (screen === 'emp_tasks' || type.startsWith('TASK_')) {
      this.showDashboard();
      this.switchEmployeeTab('tasks');
      await this.loadMyTasks();
      if (data.taskId) {
        const task = (this.cachedMyTasks || []).find(t => t.id === data.taskId);
        if (task && ['pending', 'in_progress', 'followup_needed'].includes(task.status)) {
          this.openEmployeeTaskModal(task.id, task.status === 'pending' ? 'in_progress' : task.status);
        }
      }
    }
  }

  async pingEmployeeSite(phone, btnEl) {
    if (!phone || !this.isCurrentUserAdmin()) return;
    const prevText = btnEl ? btnEl.innerText : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerText = '⏳ Pinging...';
    }
    try {
      const res = await fetch(`${this.apiBase}/api/admin/site-check`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ phone })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(`❌ ${data.error || 'Could not trigger live site check.'}`);
      } else if (data.sentCount > 0) {
        this.showPushToast('📡 Live Site Check Sent', 'Waiting 4–5 seconds for employee GPS response...');
        setTimeout(() => this.loadAdminMuster(), 4500);
      } else {
        alert('⚠️ Employee phone has not registered for push alerts yet (needs v1.1.0 update and notification permission).');
      }
    } catch {
      alert('⚠️ Server error while triggering live site check.');
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerText = prevText || '📍 Check Live Site';
      }
    }
  }

  async pingAllActiveSites(btnEl) {
    if (!this.isCurrentUserAdmin()) return;
    const prevText = btnEl ? btnEl.innerText : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerText = '⏳ Pinging...';
    }
    try {
      const res = await fetch(`${this.apiBase}/api/admin/site-check`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ allActive: true })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(`❌ ${data.error || 'Failed to ping active employees.'}`);
      } else {
        const note = data.missingTokenPhones?.length
          ? ` (${data.missingTokenPhones.length} device(s) not registered for push yet)`
          : '';
        this.showPushToast(
          '📡 Site Check Broadcast Sent',
          `Pinged ${data.sentCount || 0} active employee device(s)${note}. Refreshing shortly...`
        );
        setTimeout(() => this.loadAdminMuster(), 5000);
      }
    } catch {
      alert('⚠️ Server error while pinging active employees.');
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerText = prevText || '📍 Check All';
      }
    }
  }

  // --- API SERVER RESOLUTION ---
  async resolveApiServer() {
    for (const [label, baseUrl, timeoutMs] of [
      ['Cloudflare Edge API', PRIMARY_API, 2500],
      ['Office LAN API', LOCAL_API, 1500]
    ]) {
      try {
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), timeoutMs);
        const res = await fetch(`${baseUrl}/api/app/version`, {
          signal: controller.signal
        });
        clearTimeout(id);
        if (res.ok) {
          this.apiBase = baseUrl;
          console.log(`Connected to ${label}:`, this.apiBase);
          return;
        }
      } catch {}
    }
  }

  async loadSiteRegistry() {
    try {
      const res = await fetch(`${this.apiBase}/api/config/sites`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.sites) && data.sites.length > 0) {
          const map = {};
          for (const s of data.sites) map[s.id] = s;
          SITES = map;
        }
      }
    } catch {}
    this.populateSiteDropdowns();
  }

  populateSiteDropdowns() {
    const siteList = Object.values(SITES);
    const statSites = document.getElementById('stat-total-sites');
    if (statSites) statSites.innerText = String(siteList.length);

    const optionsHtml = siteList
      .map(s => `<option value="${this.escHtml(s.id)}">${this.escHtml(s.name)}</option>`)
      .join('');

    const addSel = document.getElementById('add-emp-site');
    if (addSel) {
      const prev = addSel.value;
      addSel.innerHTML = optionsHtml;
      if (prev && SITES[prev]) addSel.value = prev;
    }

    const taskSel = document.getElementById('task-site');
    if (taskSel) {
      const prev = taskSel.value;
      taskSel.innerHTML = `<option value="EMP_ASSIGNED">Employee's Assigned Site</option>${optionsHtml}`;
      if (prev) taskSel.value = prev;
    }

    const adminShiftSite = document.getElementById('admin-shift-site');
    if (adminShiftSite) {
      const prev = adminShiftSite.value || 'Devasya';
      adminShiftSite.innerHTML = `${optionsHtml}<option value="ALL">All Sites</option>`;
      adminShiftSite.value = prev;
    }
  }

  // --- HARDWARE DEVICE IDENTITY ---
  async loadDeviceIdentity() {
    let id = localStorage.getItem('app_device_id');
    const capDev = window.Capacitor?.Plugins?.Device;
    if (!id) {
      try {
        if (capDev && typeof capDev.getId === 'function') {
          const info = await capDev.getId();
          if (info && info.identifier) id = `CAP_${String(info.identifier).slice(0, 16).toUpperCase()}`;
        }
      } catch {}
    }
    try {
      if (capDev && typeof capDev.getInfo === 'function') {
        const dInfo = await capDev.getInfo();
        if (dInfo && typeof dInfo === 'object') {
          this.deviceInfo = {
            manufacturer: dInfo.manufacturer || '',
            model: dInfo.model || '',
            platform: dInfo.platform || 'android',
            operatingSystem: dInfo.operatingSystem || 'android',
            osVersion: dInfo.osVersion || '',
            androidSDKVersion: dInfo.androidSDKVersion ?? null,
            webViewVersion: dInfo.webViewVersion || '',
            isVirtual: Boolean(dInfo.isVirtual)
          };
        }
      }
    } catch {}
    if (!id) {
      id = 'DEV_' + Math.random().toString(36).substring(2, 10).toUpperCase() + Date.now().toString(36).toUpperCase();
    }
    localStorage.setItem('app_device_id', id);
    this.deviceId = id;
    const devEl = document.getElementById('dash-device-id');
    if (devEl) devEl.innerText = `Device: ${this.deviceId.slice(0, 12)}`;
    const verText = APP_WEB_VERSION === `${APP_VERSION}.0` ? `v${APP_VERSION}` : `v${APP_WEB_VERSION}`;
    const verEl = document.getElementById('dash-app-version');
    if (verEl) verEl.innerText = verText;
    const adminVerEl = document.getElementById('admin-app-version');
    if (adminVerEl) adminVerEl.innerText = `${verText} (Admin Console)`;
    const settingsVerEl = document.getElementById('settings-version');
    if (settingsVerEl) settingsVerEl.innerText = verText;
  }

  // --- BRANDING & LOGO ---
  resolveTargetBrand() {
    if (!this.currentEmployee || !this.sessionToken) return 'default';
    if (this.isCurrentUserAdmin()) return 'sw';
    return this.currentEmployee.company === 'sic' ? 'sic' : 'sw';
  }

  async syncNativeBrand(brandOverride = null) {
    const brand = brandOverride || this.resolveTargetBrand();
    try {
      const plugin = window.Capacitor?.Plugins?.AppBranding;
      if (plugin && typeof plugin.setBrand === 'function') {
        const res = await plugin.setBrand({ company: brand });
        if (res && res.changed) {
          this.logDiag('info', 'BRANDING', `Launcher brand switched to ${brand}`);
        }
      }
    } catch {}
  }

  renderOnboardingBranding() {
    const lastComp = localStorage.getItem('app_last_company');
    const emojiEl = document.getElementById('onboarding-logo-emoji');
    const imgEl = document.getElementById('onboarding-logo-img');
    if (!emojiEl || !imgEl) return;
    if (lastComp === 'sw') {
      imgEl.src = 'assets/stitchwaste.webp';
      imgEl.alt = 'Stitch Waste';
      emojiEl.style.display = 'none';
      imgEl.style.display = 'block';
    } else if (lastComp === 'sic') {
      imgEl.src = 'assets/sictechnology.webp';
      imgEl.alt = 'SIC Technology';
      emojiEl.style.display = 'none';
      imgEl.style.display = 'block';
    } else {
      emojiEl.style.display = 'inline';
      imgEl.style.display = 'none';
    }
  }

  applyTheme(orgKey) {
    document.body.className = orgKey === 'sic' ? 'theme-sic' : 'theme-sw';
    if (orgKey) localStorage.setItem('app_last_company', orgKey);
  }

  renderDashboardHeader() {
    if (!this.currentEmployee) return;
    const orgBadge = document.getElementById('dash-org-badge');
    const orgLogo = document.getElementById('dash-org-logo');
    const empName = document.getElementById('dash-emp-name');
    const shiftWin = document.getElementById('dash-shift-window');

    const comp = this.currentEmployee.company || 'sw';
    const isSic = comp === 'sic';

    if (orgLogo) {
      orgLogo.src = isSic ? 'assets/sictechnology.webp' : 'assets/stitchwaste.webp';
      orgLogo.alt = isSic ? 'SIC Technology' : 'Stitch Waste';
      orgLogo.style.display = 'block';
    }
    if (orgBadge) {
      orgBadge.innerText = isSic ? 'SIC Technology' : (comp === 'all' ? 'All Organizations' : 'Stitch Waste');
      orgBadge.className = isSic ? 'org-indicator badge-sic' : 'org-indicator badge-sw';
    }

    if (empName) empName.innerText = this.currentEmployee.name || 'Staff Member';
    const sched = this.todaySchedule && !this.todaySchedule.isRotationalUnassigned
      ? (this.todaySchedule.isOff
          ? (this.todaySchedule.offKind === 'approved_off' ? 'Approved Off' : 'OFF (Weekly Off)')
          : `${this.todaySchedule.shiftStart} – ${this.todaySchedule.shiftEnd}`)
      : null;
    const shiftStart = this.currentEmployee.shiftStart || '09:00';
    const shiftEnd = this.currentEmployee.shiftEnd || '18:00';
    const displayShift = sched || `${shiftStart} – ${shiftEnd}`;
    if (shiftWin) shiftWin.innerText = `Shift: ${displayShift}`;

    const sOrg = document.getElementById('settings-current-org');
    if (sOrg) sOrg.innerText = isSic ? 'SIC Technology' : (comp === 'all' ? 'All Organizations' : 'Stitch Waste');
    const sEmp = document.getElementById('settings-current-emp');
    if (sEmp) sEmp.innerText = this.currentEmployee.name;
    const sPhone = document.getElementById('settings-current-phone');
    if (sPhone) sPhone.innerText = `+91 ${this.currentEmployee.phone}`;
    const sShift = document.getElementById('settings-current-shift');
    if (sShift) sShift.innerText = displayShift;
  }

  // --- SCREEN & TAB ROUTING ---
  showDashboard() {
    document.getElementById('screen-onboarding').style.display = 'none';
    document.getElementById('screen-admin-dashboard').style.display = 'none';
    document.getElementById('screen-dashboard').style.display = 'flex';

    const isAdmin = this.isCurrentUserAdmin();
    const banner = document.getElementById('admin-punch-banner');
    if (banner) banner.style.display = isAdmin ? 'flex' : 'none';
    const settingsAdminOpt = document.getElementById('settings-admin-option');
    if (settingsAdminOpt) settingsAdminOpt.style.display = isAdmin ? 'block' : 'none';

    this.switchEmployeeTab(this.empTab || 'attendance');
  }

  showAdminDashboard() {
    document.getElementById('screen-onboarding').style.display = 'none';
    document.getElementById('screen-dashboard').style.display = 'none';
    document.getElementById('screen-admin-dashboard').style.display = 'flex';

    if (this.currentEmployee) {
      const headerTitle = document.getElementById('admin-header-title');
      if (headerTitle) headerTitle.innerText = this.currentEmployee.name || 'Admin Console';
      const headerPhone = document.getElementById('admin-header-phone');
      if (headerPhone) headerPhone.innerText = `+91 ${this.currentEmployee.phone}`;
    }

    this.refreshAdminData();
  }

  refreshAdminData() {
    this.loadAdminDashboardRoster();
    this.loadAdminTasks();
    if (this.adminTab === 'muster') this.loadAdminMuster();
    if (this.adminTab === 'rates') this.loadTallyRatesView();
  }

  switchAdminTab(tab) {
    this.adminTab = tab;
    for (const key of ['roster', 'shifts', 'tasks', 'schedules', 'muster', 'rates']) {
      const panel = document.getElementById(`admin-tab-${key}`);
      const btn = document.getElementById(`admin-tab-btn-${key}`);
      if (panel) panel.style.display = key === tab ? 'flex' : 'none';
      if (btn) btn.classList.toggle('active', key === tab);
    }
    if (tab === 'shifts') {
      this.initAdminCustomDatePicker();
      this.populateSiteDropdowns();
      this.populateEmployeeSelects();
      this.loadAdminShiftBoard();
    } else if (tab === 'tasks' || tab === 'schedules') {
      this.loadAdminTasks();
    } else if (tab === 'muster') {
      this.loadAdminMuster();
    } else if (tab === 'rates') {
      this.loadTallyRatesView();
    }
  }

  fmtInr(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return '₹0.00';
    return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  switchTallyRatesSubtab(sub) {
    this.tallyRatesSubtab = sub === 'compare' ? 'compare' : 'history';
    const histPanel = document.getElementById('tally-rates-history-panel');
    const cmpPanel = document.getElementById('tally-rates-compare-panel');
    const histBtn = document.getElementById('tally-sub-btn-history');
    const cmpBtn = document.getElementById('tally-sub-btn-compare');
    if (histPanel) histPanel.style.display = this.tallyRatesSubtab === 'history' ? 'flex' : 'none';
    if (cmpPanel) cmpPanel.style.display = this.tallyRatesSubtab === 'compare' ? 'flex' : 'none';
    if (histBtn) histBtn.classList.toggle('active', this.tallyRatesSubtab === 'history');
    if (cmpBtn) cmpBtn.classList.toggle('active', this.tallyRatesSubtab === 'compare');
    this.loadTallyRatesView();
  }

  onTallySearchInput() {
    if (this._tallySearchTimer) clearTimeout(this._tallySearchTimer);
    this._tallySearchTimer = setTimeout(() => {
      this.loadTallyRatesView();
    }, 300);
  }

  clearTallySearch() {
    const inp = document.getElementById('tally-rate-search');
    if (inp) inp.value = '';
    this.loadTallyRatesView();
  }

  compareItemRates(itemName) {
    const inp = document.getElementById('tally-rate-search');
    if (inp) inp.value = itemName || '';
    this.switchTallyRatesSubtab('compare');
  }

  async loadTallyRatesView() {
    if (!this.isCurrentUserAdmin()) return;
    const errEl = document.getElementById('tally-rates-error');
    if (errEl) errEl.style.display = 'none';
    const q = (document.getElementById('tally-rate-search')?.value || '').trim();

    if (this.tallyRatesSubtab === 'compare') {
      const listEl = document.getElementById('tally-compare-list');
      if (listEl) listEl.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 14px 0;">Loading L1/L2/L3 comparison...</p>';
      try {
        const res = await fetch(`${this.apiBase}/api/admin/tally/rate-compare?q=${encodeURIComponent(q)}`, {
          headers: this.getAuthHeaders()
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        this._tallyCompareCache = Array.isArray(data.comparisons) ? data.comparisons : [];
        this.renderTallyCompareList();
      } catch (e) {
        if (errEl) {
          errEl.innerText = `⚠️ Could not load vendor comparison: ${e?.message || 'Server error'}`;
          errEl.style.display = 'block';
        }
        if (listEl) listEl.innerHTML = '';
      }
      return;
    }

    const sumEl = document.getElementById('tally-history-summary');
    const histEl = document.getElementById('tally-history-list');
    if (histEl) histEl.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 14px 0;">Loading previous purchase rates...</p>';
    try {
      const res = await fetch(`${this.apiBase}/api/admin/tally/rate-history?q=${encodeURIComponent(q)}&limit=80`, {
        headers: this.getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      this.renderTallyHistory(data);
    } catch (e) {
      if (errEl) {
        errEl.innerText = `⚠️ Could not load rate history: ${e?.message || 'Server error'}`;
        errEl.style.display = 'block';
      }
      if (sumEl) sumEl.innerHTML = '';
      if (histEl) histEl.innerHTML = '';
    }
  }

  renderTallyHistory(data) {
    const sumEl = document.getElementById('tally-history-summary');
    const histEl = document.getElementById('tally-history-list');
    const s = data?.summary;
    const records = Array.isArray(data?.records) ? data.records : [];

    if (sumEl) {
      if (s) {
        sumEl.innerHTML = `
          <div class="tally-kpi-grid">
            <div class="tally-kpi-box">
              <div class="tally-kpi-label">Last Purchase Rate</div>
              <div class="tally-kpi-val">${this.fmtInr(s.last_rate)}</div>
              <div class="tally-kpi-sub">${this.escHtml(s.last_vendor)} (${this.escHtml(s.last_date)})</div>
            </div>
            <div class="tally-kpi-box">
              <div class="tally-kpi-label">Lowest Rate Seen</div>
              <div class="tally-kpi-val" style="color: #059669;">${this.fmtInr(s.min_rate)}</div>
              <div class="tally-kpi-sub">${this.escHtml(s.min_vendor)}</div>
            </div>
            <div class="tally-kpi-box">
              <div class="tally-kpi-label">Average / Highest</div>
              <div class="tally-kpi-val">${this.fmtInr(s.avg_rate)}</div>
              <div class="tally-kpi-sub">Max: ${this.fmtInr(s.max_rate)}</div>
            </div>
            <div class="tally-kpi-box">
              <div class="tally-kpi-label">Matched Lines</div>
              <div class="tally-kpi-val">${Number(s.count || records.length)}</div>
              <div class="tally-kpi-sub">Past Tally / Bill entries</div>
            </div>
          </div>
        `;
      } else {
        sumEl.innerHTML = '';
      }
    }

    if (!histEl) return;
    if (!records.length) {
      histEl.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 16px 0;">No purchase bill rates matched your search.</p>';
      return;
    }

    histEl.innerHTML = records.map(r => `
      <div class="tally-rate-card">
        <div class="tally-rate-head">
          <div style="min-width: 0; flex: 1;">
            <div style="font-size: 14px; font-weight: 800; color: var(--text);">${this.escHtml(r.canonical_name)}</div>
            ${r.raw_description && r.raw_description !== r.canonical_name ? `<div style="font-size: 11px; color: var(--text-muted); margin-top: 1px;">${this.escHtml(r.raw_description)}</div>` : ''}
          </div>
          <div style="text-align: right;">
            <div class="tally-rate-price">${this.fmtInr(r.net_rate)} <span style="font-size: 11px; font-weight: 600; color: var(--text-muted);">/ ${this.escHtml(r.unit || 'PCS')}</span></div>
            <div style="font-size: 11px; color: var(--text-muted);">Incl. GST (${r.gst_pct}%): <strong>${this.fmtInr(r.rate_incl_gst)}</strong></div>
          </div>
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 6px; font-size: 11.5px; color: var(--text-muted);">
          <span>🏢 <strong>${this.escHtml(r.vendor_name)}</strong></span>
          <span>• 📅 ${this.escHtml(r.voucher_date)}</span>
          ${r.invoice_no ? `<span>• 🧾 ${this.escHtml(r.invoice_no)}</span>` : ''}
          <span>• 📦 Qty: ${Number(r.qty || 0)} ${this.escHtml(r.unit || '')}</span>
          ${r.hsn ? `<span>• HSN: ${this.escHtml(r.hsn)}</span>` : ''}
          ${r.disc_pct ? `<span>• Disc: ${r.disc_pct}%</span>` : ''}
        </div>
        <div class="admin-card-actions" style="margin-top: 2px;">
          <button type="button" class="btn-admin-action" data-item="${this.escHtml(r.canonical_name || '')}" onclick="app.compareItemRates(this.getAttribute('data-item'))">⚖️ Compare Vendors</button>
          <button type="button" class="btn-admin-action" data-item="${this.escHtml(r.canonical_name || '')}" onclick="app.openAddTallyQuoteModal(this.getAttribute('data-item'))">+ Quote</button>
          ${r.source_ref ? `<button type="button" class="btn-admin-action" data-pdf="${this.escHtml(r.source_ref)}" onclick="app.openTallySourcePdf(this.getAttribute('data-pdf'), this)">📄 Bill PDF</button>` : ''}
        </div>
      </div>
    `).join('');
  }

  renderTallyCompareList() {
    const listEl = document.getElementById('tally-compare-list');
    const countEl = document.getElementById('tally-compare-count');
    const multiOnly = Boolean(document.getElementById('tally-compare-multi-only')?.checked);
    let comps = Array.isArray(this._tallyCompareCache) ? this._tallyCompareCache : [];
    if (multiOnly) comps = comps.filter(c => c.vendor_count > 1);
    if (countEl) countEl.innerText = `${comps.length} item(s)`;
    if (!listEl) return;

    if (!comps.length) {
      listEl.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 16px 0;">No comparison items matched. Try clearing filters or adding a quote.</p>';
      return;
    }

    listEl.innerHTML = comps.slice(0, 60).map(c => `
      <div class="tally-rate-card">
        <div class="tally-rate-head">
          <div>
            <div style="font-size: 14px; font-weight: 800;">${this.escHtml(c.item_name)}</div>
            <div class="task-chips" style="margin-top: 4px;">
              <span class="chip sched">${Number(c.vendor_count)} offer(s)</span>
              <span class="chip status-completed">L1: ${this.fmtInr(c.l1_rate)}</span>
              ${c.spread_pct > 0 ? `<span class="chip req">Spread: +${c.spread_pct}%</span>` : ''}
            </div>
          </div>
          <button type="button" class="btn-admin-action" data-item="${this.escHtml(c.item_name || '')}" onclick="app.openAddTallyQuoteModal(this.getAttribute('data-item'))">+ Quote</button>
        </div>
        ${(c.offers || []).map(o => `
          <div class="tally-offer-row">
            <div style="min-width: 0; flex: 1;">
              <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                <span class="rank-pill ${o.rank === 'L1' ? 'l1' : 'l2'}">${this.escHtml(o.rank)}</span>
                <strong style="font-size: 12.5px;">${this.escHtml(o.vendor_name)}</strong>
              </div>
              <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">
                ${this.escHtml(o.source)} • ${this.escHtml(o.ref_date)} ${o.ref_doc ? `(${this.escHtml(o.ref_doc)})` : ''}
              </div>
            </div>
            <div style="text-align: right; flex-shrink: 0;">
              <div style="font-size: 13.5px; font-weight: 800;">${this.fmtInr(o.landed_rate)} <span style="font-size: 10.5px; font-weight: 600; color: var(--text-muted);">/${this.escHtml(o.unit || 'PCS')}</span></div>
              <div style="font-size: 10.5px; color: var(--text-muted);">
                ${o.diff_vs_l1_pct === 0 ? '<span style="color:#059669;font-weight:700;">Lowest (L1)</span>' : `+${o.diff_vs_l1_pct}% vs L1`} • Incl.GST ${this.fmtInr(o.incl_gst_rate)}
              </div>
              ${o.quote_id ? `<button type="button" class="btn-admin-action danger" style="margin-top: 4px; padding: 3px 8px; font-size: 11px;" onclick="app.deleteTallyQuote(${Number(o.quote_id)})">🗑️ Del</button>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `).join('');
  }

  openAddTallyQuoteModal(prefillItem = '') {
    document.getElementById('tq-item').value = prefillItem || (document.getElementById('tally-rate-search')?.value || '').trim();
    document.getElementById('tq-vendor').value = '';
    document.getElementById('tq-rate').value = '';
    document.getElementById('tq-unit').value = 'PCS';
    document.getElementById('tq-qty').value = '1';
    document.getElementById('tq-disc').value = '0';
    document.getElementById('tq-gst').value = '18';
    document.getElementById('tq-freight').value = '0';
    document.getElementById('tq-rfq').value = 'RFQ';
    document.getElementById('tq-notes').value = '';
    const errEl = document.getElementById('tq-error');
    if (errEl) errEl.style.display = 'none';
    const modal = document.getElementById('modal-add-tally-quote');
    if (modal) modal.style.display = 'flex';
  }

  closeAddTallyQuoteModal() {
    const modal = document.getElementById('modal-add-tally-quote');
    if (modal) modal.style.display = 'none';
  }

  async submitTallyQuote() {
    const errEl = document.getElementById('tq-error');
    const btn = document.getElementById('btn-tq-save');
    if (errEl) errEl.style.display = 'none';

    const item_name = (document.getElementById('tq-item')?.value || '').trim();
    const vendor_name = (document.getElementById('tq-vendor')?.value || '').trim();
    const rate = Number(document.getElementById('tq-rate')?.value || 0);
    if (!item_name || !vendor_name || !Number.isFinite(rate) || rate <= 0) {
      if (errEl) {
        errEl.innerText = '⚠️ Item Name, Vendor Name, and a valid positive Rate are required.';
        errEl.style.display = 'block';
      }
      return;
    }

    const payload = {
      item_name,
      vendor_name,
      rate,
      unit: (document.getElementById('tq-unit')?.value || 'PCS').trim().toUpperCase(),
      qty: Number(document.getElementById('tq-qty')?.value || 1) || 1,
      disc_pct: Number(document.getElementById('tq-disc')?.value || 0) || 0,
      gst_pct: Number(document.getElementById('tq-gst')?.value ?? 18),
      freight: Number(document.getElementById('tq-freight')?.value || 0) || 0,
      rfq_group: (document.getElementById('tq-rfq')?.value || 'RFQ').trim() || 'RFQ',
      notes: (document.getElementById('tq-notes')?.value || '').trim()
    };

    if (btn) btn.disabled = true;
    try {
      const res = await fetch(`${this.apiBase}/api/admin/tally/quotes`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      this.closeAddTallyQuoteModal();
      this.switchTallyRatesSubtab('compare');
    } catch (e) {
      if (errEl) {
        errEl.innerText = `⚠️ Failed to save quote: ${e?.message || 'Server error'}`;
        errEl.style.display = 'block';
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async deleteTallyQuote(quoteId) {
    if (!quoteId || !confirm('Delete this vendor quote?')) return;
    try {
      const res = await fetch(`${this.apiBase}/api/admin/tally/quotes/${encodeURIComponent(quoteId)}`, {
        method: 'DELETE',
        headers: this.getAuthHeaders()
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `HTTP ${res.status}`);
      }
      this.loadTallyRatesView();
    } catch (e) {
      alert(`⚠️ Could not delete quote: ${e?.message || 'Server error'}`);
    }
  }

  async ensurePdfJsLoaded() {
    if (window.pdfjsLib && window.pdfjsLib.getDocument) {
      return window.pdfjsLib;
    }
    if (this._pdfJsLoadingPromise) {
      return this._pdfJsLoadingPromise;
    }
    this._pdfJsLoadingPromise = (async () => {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${this.apiBase}/vendor/pdfjs/pdf.min.js`;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Failed to load PDF viewer script'));
        document.head.appendChild(script);
      });
      if (!window.pdfjsLib || !window.pdfjsLib.getDocument) {
        throw new Error('PDF viewer library failed to initialize');
      }
      if (!this._pdfWorkerBlobUrl) {
        try {
          const wRes = await fetch(`${this.apiBase}/vendor/pdfjs/pdf.worker.min.js`);
          if (wRes.ok) {
            const wTxt = await wRes.text();
            this._pdfWorkerBlobUrl = URL.createObjectURL(new Blob([wTxt], { type: 'application/javascript' }));
          }
        } catch {}
      }
      if (this._pdfWorkerBlobUrl) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = this._pdfWorkerBlobUrl;
      }
      return window.pdfjsLib;
    })();
    try {
      return await this._pdfJsLoadingPromise;
    } catch (e) {
      this._pdfJsLoadingPromise = null;
      throw e;
    }
  }

  async openTallySourcePdf(sourceRef, btnEl) {
    if (!sourceRef) return;
    const prev = btnEl ? btnEl.innerText : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerText = '⏳ Loading...';
    }

    const fileName = String(sourceRef).split(/[\\/]/).pop() || 'Bill Document';
    const overlay = document.getElementById('modal-tally-bill-viewer');
    const titleEl = document.getElementById('bill-viewer-title');
    const metaEl = document.getElementById('bill-viewer-meta');
    const bodyEl = document.getElementById('bill-viewer-body');
    const zoomBar = document.getElementById('bill-viewer-zoombar');
    const zoomLabel = document.getElementById('bill-viewer-zoom-label');

    this.closeTallyBillViewer(true);
    this._billViewer.sourceRef = sourceRef;
    this._billViewer.zoom = 1.0;

    if (titleEl) titleEl.innerText = fileName;
    if (metaEl) metaEl.innerText = 'Fetching document from server...';
    if (zoomLabel) zoomLabel.innerText = '100%';
    if (zoomBar) zoomBar.style.display = 'flex';
    if (bodyEl) bodyEl.innerHTML = '<p style="color: #CBD5E1; text-align: center; padding: 32px 16px;">⏳ Loading bill document...</p>';
    if (overlay) overlay.style.display = 'flex';

    try {
      const res = await fetch(`${this.apiBase}/api/admin/tally/source-pdf?path=${encodeURIComponent(sourceRef)}`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `HTTP ${res.status}`);
      }

      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (contentType.startsWith('image/') || /\.(jpg|jpeg|png)$/i.test(fileName)) {
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        this._billViewer.imgBlobUrl = blobUrl;
        if (zoomBar) zoomBar.style.display = 'none';
        if (metaEl) metaEl.innerText = `Image • ${Math.max(1, Math.round(blob.size / 1024))} KB`;
        if (bodyEl) {
          bodyEl.innerHTML = `<div class="bill-page-card"><img src="${blobUrl}" alt="${this.escHtml(fileName)}" style="width: 100%; height: auto; display: block;"></div>`;
        }
        return;
      }

      const buf = await res.arrayBuffer();
      const sizeKb = Math.max(1, Math.round(buf.byteLength / 1024));
      if (metaEl) metaEl.innerText = `Loading PDF engine (${sizeKb} KB)...`;
      const pdfjsLib = await this.ensurePdfJsLoaded();
      const bytes = new Uint8Array(buf);

      let pdfDoc = null;
      try {
        pdfDoc = await pdfjsLib.getDocument({ data: bytes.slice(), disableWorker: !this._pdfWorkerBlobUrl }).promise;
      } catch {
        pdfDoc = await pdfjsLib.getDocument({ data: bytes, disableWorker: true }).promise;
      }
      this._billViewer.pdfDoc = pdfDoc;
      this._billViewer.pageCount = pdfDoc.numPages || 1;
      if (metaEl) metaEl.innerText = `${this._billViewer.pageCount} page(s) • ${sizeKb} KB`;
      await this.renderTallyBillPdfPages();
    } catch (e) {
      if (metaEl) metaEl.innerText = 'Preview failed';
      if (bodyEl) {
        bodyEl.innerHTML = `
          <div style="background: rgba(127, 29, 29, 0.35); border: 1px solid #FCA5A5; color: #FECACA; border-radius: 10px; padding: 16px; max-width: 340px; text-align: center; margin-top: 24px;">
            <div style="font-size: 13px; margin-bottom: 10px;">⚠️ Could not render inline preview (${this.escHtml(e?.message || 'Error')}).</div>
            <button type="button" class="btn-primary" onclick="app.downloadCurrentTallyBill()">⬇️ Download / Open External PDF</button>
          </div>
        `;
      }
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerText = prev || '📄 Bill PDF';
      }
    }
  }

  async renderTallyBillPdfPages() {
    const pdfDoc = this._billViewer?.pdfDoc;
    const bodyEl = document.getElementById('bill-viewer-body');
    if (!pdfDoc || !bodyEl || this._billViewer.rendering) return;
    this._billViewer.rendering = true;
    try {
      const containerW = Math.max(280, (bodyEl.clientWidth || window.innerWidth || 360) - 24);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const total = pdfDoc.numPages || 1;
      bodyEl.innerHTML = '';

      for (let pageNum = 1; pageNum <= total; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const baseVp = page.getViewport({ scale: 1 });
        const fitScale = (containerW / Math.max(1, baseVp.width)) * (this._billViewer.zoom || 1.0);
        const viewport = page.getViewport({ scale: fitScale });

        const card = document.createElement('div');
        card.className = 'bill-page-card';
        const label = document.createElement('div');
        label.className = 'bill-page-label';
        label.innerText = `Page ${pageNum} of ${total}`;

        const canvas = document.createElement('canvas');
        canvas.className = 'bill-page-canvas';
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        card.appendChild(label);
        card.appendChild(canvas);
        bodyEl.appendChild(card);

        await page.render({ canvasContext: ctx, viewport }).promise;
      }
    } finally {
      this._billViewer.rendering = false;
    }
  }

  zoomTallyBill(delta) {
    if (!this._billViewer?.pdfDoc || this._billViewer.rendering) return;
    const next = Math.max(0.75, Math.min(2.5, Math.round(((this._billViewer.zoom || 1.0) + delta) * 100) / 100));
    if (next === this._billViewer.zoom) return;
    this._billViewer.zoom = next;
    const lbl = document.getElementById('bill-viewer-zoom-label');
    if (lbl) lbl.innerText = `${Math.round(next * 100)}%`;
    this.renderTallyBillPdfPages();
  }

  async downloadCurrentTallyBill() {
    const sourceRef = this._billViewer?.sourceRef;
    if (!sourceRef) return;
    const btn = document.getElementById('btn-bill-download');
    const prev = btn ? btn.innerText : '';
    if (btn) {
      btn.disabled = true;
      btn.innerText = '⏳...';
    }
    try {
      const res = await fetch(`${this.apiBase}/api/admin/tally/source-pdf-ticket`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ path: sourceRef })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const fullUrl = `${this.apiBase}${data.url}`;
      const opened = window.open(fullUrl, '_system') || window.open(fullUrl, '_blank');
      if (!opened) window.location.href = fullUrl;
    } catch (e) {
      alert(`⚠️ Could not start download: ${e?.message || 'Server error'}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerText = prev || '⬇️ Download';
      }
    }
  }

  closeTallyBillViewer(keepVisible = false) {
    if (this._billViewer?.pdfDoc) {
      try { this._billViewer.pdfDoc.destroy(); } catch {}
      this._billViewer.pdfDoc = null;
    }
    if (this._billViewer?.imgBlobUrl) {
      try { URL.revokeObjectURL(this._billViewer.imgBlobUrl); } catch {}
      this._billViewer.imgBlobUrl = null;
    }
    this._billViewer.pageCount = 0;
    this._billViewer.rendering = false;
    if (!keepVisible) {
      this._billViewer.sourceRef = '';
      const overlay = document.getElementById('modal-tally-bill-viewer');
      const bodyEl = document.getElementById('bill-viewer-body');
      if (bodyEl) bodyEl.innerHTML = '';
      if (overlay) overlay.style.display = 'none';
    }
  }

  onOverviewCardTap(target) {
    if (!this.isCurrentUserAdmin()) return;
    if (target === 'employees') {
      this.switchAdminTab('roster');
      document.getElementById('admin-tab-roster')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (target === 'tasks') {
      this.switchAdminTab('tasks');
      this.setAdminTaskFilter('open');
      document.getElementById('admin-tab-tasks')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (target === 'sites') {
      this.openWorkSitesModal();
    }
  }

  openWorkSitesModal() {
    if (!this.isCurrentUserAdmin()) return;
    const listEl = document.getElementById('work-sites-list');
    const sites = Object.values(SITES || {});
    const roster = Array.isArray(this.cachedRoster) ? this.cachedRoster : [];

    if (listEl) {
      if (!sites.length) {
        listEl.innerHTML = '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 16px 0;">No active sites loaded.</p>';
      } else {
        listEl.innerHTML = sites.map(s => {
          const staffCount = roster.filter(e => e.assignedSite === s.id).length;
          const mapHref = (Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)))
            ? `<a href="https://maps.google.com/?q=${encodeURIComponent(s.lat)},${encodeURIComponent(s.lng)}" target="_blank" rel="noopener" style="color: #2563EB; text-decoration: underline;">📍 Map</a>`
            : '';
          return `
            <div class="timeline-item" style="border-left: 3px solid #2563EB;">
              <div class="timeline-head">
                <strong>${this.escHtml(s.name || s.shortName || s.id)}</strong>
                <span class="chip">${Number(s.radiusMeters || 150)}m</span>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap;">
                <div style="font-size:11px;color:var(--text-muted);">
                  👥 ${staffCount} assigned${mapHref ? ` • ${mapHref}` : ''}
                </div>
                <button type="button" class="btn-admin-action" onclick="app.openSiteShiftRoster('${this.escHtml(s.id)}')" style="padding:4px 9px;font-size:11px;background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;">🗓️ Site Roster</button>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    const modal = document.getElementById('modal-work-sites');
    if (modal) modal.style.display = 'flex';
  }

  closeWorkSitesModal() {
    const modal = document.getElementById('modal-work-sites');
    if (modal) modal.style.display = 'none';
  }

  openSiteShiftRoster(siteId) {
    this.closeWorkSitesModal();
    this.switchAdminTab('shifts');
    const sel = document.getElementById('admin-shift-site');
    if (sel && siteId) sel.value = siteId;
    this.loadAdminShiftBoard();
  }

  async loadAdminMuster() {
    const monthInput = document.getElementById('admin-muster-month');
    const istMonth = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
    if (monthInput && !monthInput.value) monthInput.value = istMonth;
    const month = monthInput?.value || istMonth;

    const todayEl = document.getElementById('admin-muster-today');
    const monthlyEl = document.getElementById('admin-muster-monthly');
    const missedCard = document.getElementById('admin-muster-missed-card');
    const missedEl = document.getElementById('admin-muster-missed');
    const missedCountEl = document.getElementById('admin-muster-missed-count');
    try {
      const res = await fetch(`${this.apiBase}/api/admin/muster?month=${encodeURIComponent(month)}`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();

      document.getElementById('admin-muster-date').innerText = data.date || '';
      document.getElementById('admin-muster-month-label').innerText = data.month || month;

      const active = data.today?.active || [];
      const done = data.today?.completed || [];
      const missed = data.incompleteShifts || data.missedLogouts || [];
      this._adminClosableShifts = [];

      if (missedCard && missedEl) {
        if (missed.length > 0) {
          missedCard.style.display = 'block';
          if (missedCountEl) missedCountEl.innerText = String(missed.length);
          missedEl.innerHTML = `<div style="display:flex;flex-direction:column;gap:6px;">${missed.map(s => {
            const idx = this._adminClosableShifts.push(s) - 1;
            const isMissLogin = s.missingField === 'login' || (!s.loginTime && Boolean(s.logoutTime));
            const inStr = s.loginTime ? s.loginTime.slice(0, 5) : '—';
            const outStr = s.logoutTime ? s.logoutTime.slice(0, 5) : '—';
            const siteObj = isMissLogin ? (s.logoutGeofence || s.loginGeofence) : (s.loginGeofence || s.logoutGeofence);
            const siteLabel = siteObj?.siteName ? ` @ ${this.escHtml(siteObj.siteName)}` : '';
            const missHint = isMissLogin ? 'Missing Log In' : 'Missing Log Out';
            return `
              <div class="timeline-item" style="border-left: 3px solid #D97706;">
                <div class="timeline-head">
                  <strong>⚠️ ${this.escHtml(s.name)}</strong>
                  <span>${this.escHtml(s.startDate || s.endDate || '')} • In: ${this.escHtml(inStr)} • Out: ${this.escHtml(outStr)}</span>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:4px;flex-wrap:wrap;">
                  <div style="font-size: 11px; color: var(--text-muted);">${missHint}${siteLabel}</div>
                  <div style="display:flex;gap:6px;align-items:center;">
                    <button type="button" class="btn-admin-action" onclick="app.openAdminCloseShiftModal(${idx})" style="padding: 4px 9px; font-size: 11px; background: #FEF3C7; color: #92400E; border: 1px solid #FDE68A; white-space: nowrap;">🕒 Fill & Close</button>
                    <button type="button" class="btn-admin-action" onclick="app.deleteAdminIncompleteShift(${idx})" style="padding: 4px 8px; font-size: 11px; background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; white-space: nowrap;" title="Remove duplicate/invalid stub">🗑️</button>
                  </div>
                </div>
              </div>
            `;
          }).join('')}</div>`;
        } else {
          missedCard.style.display = 'none';
          missedEl.innerHTML = '';
        }
      }

      if (!active.length && !done.length) {
        todayEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center;">No punches recorded today yet.</p>';
      } else {
        const activeHtml = active.map(s => {
          const empPhone = String(s.phone || '').replace(/\D/g, '').slice(-10);
          const isAdminCard = Boolean(s.isAdminDevice || ADMIN_PHONES.includes(empPhone));
          const breakBadge = s.activeBreak
            ? ` • ☕ On ${this.escHtml(s.activeBreak.typeLabel || 'Break')} since ${this.escHtml(s.activeBreak.startTime || '')}`
            : (s.totalBreakMinutes ? ` • Breaks: ${s.totalBreakMinutes}m` : '');
          const lateBadge = s.shiftTiming?.isLate ? ` • ⏰ Late +${s.shiftTiming.lateMinutes}m` : '';
          const closeIdx = this._adminClosableShifts.push(s) - 1;
          const closeBtn = `<button type="button" class="btn-admin-action" onclick="app.openAdminCloseShiftModal(${closeIdx})" style="padding: 4px 9px; font-size: 11px; background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; white-space: nowrap;">🕒 Close Shift</button>`;

          let siteCheckBlock = '';
          if (isAdminCard) {
            siteCheckBlock = `
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 6px; padding-top: 5px; border-top: 1px dashed #E2E8F0;">
                <div style="font-size: 11px; color: #64748B;">👑 Management (Site tracking disabled)</div>
                ${closeBtn}
              </div>`;
          } else {
            const sc = s.lastSiteCheck;
            let statusHtml = `<span style="color: var(--text-muted);">Site check: Not checked yet</span>`;
            if (sc) {
              const ageText = this.formatRelativeAge(sc.checkedAt);
              const mapsUrl = (Number.isFinite(Number(sc.lat)) && Number.isFinite(Number(sc.lng)))
                ? ` • <a href="https://maps.google.com/?q=${encodeURIComponent(sc.lat)},${encodeURIComponent(sc.lng)}" target="_blank" rel="noopener" style="color: #2563EB; text-decoration: underline;">Map</a>`
                : '';
              const mockWarn = sc.isLikelyMock ? ' • ⚠️ Mock GPS' : '';
              if (sc.inside && !sc.isLikelyMock) {
                const siteInfo = sc.siteName ? `${this.escHtml(sc.siteName)} • ` : '';
                const roamTag = sc.relocatedFrom ? ` • moved from ${this.escHtml(sc.relocatedFrom)}` : '';
                statusHtml = `<span style="color: #059669; font-weight: 600;">🟢 On Site (${siteInfo}${this.escHtml(sc.distanceStr || '0m')}${roamTag} • ${this.escHtml(ageText)})</span>${mapsUrl}`;
              } else {
                const siteInfo = sc.siteName ? `${this.escHtml(sc.siteName)} • ` : '';
                statusHtml = `<span style="color: #DC2626; font-weight: 600;">🔴 Off Site (${siteInfo}${this.escHtml(sc.distanceStr || '?')} • ${this.escHtml(ageText)})</span>${this.escHtml(mockWarn)}${mapsUrl}`;
              }
            }
            const pingBtn = empPhone
              ? `<button type="button" class="btn-admin-action" onclick="app.pingEmployeeSite('${this.escHtml(empPhone)}', this)" style="padding: 4px 9px; font-size: 11px; background: #EFF6FF; color: #1D4ED8; border: 1px solid #BFDBFE; white-space: nowrap;">📍 Check Live Site</button>`
              : '';
            siteCheckBlock = `
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 6px; padding-top: 5px; border-top: 1px dashed #E2E8F0; flex-wrap: wrap;">
                <div style="font-size: 11px; line-height: 1.35;">${statusHtml}</div>
                <div style="display: flex; gap: 6px; align-items: center;">${pingBtn}${closeBtn}</div>
              </div>`;
          }

          return `
          <div class="timeline-item" style="border-left: 3px solid #059669;">
            <div class="timeline-head"><strong>🟢 ${this.escHtml(s.name)}</strong><span>In: ${this.escHtml((s.loginTime || '').slice(0, 5))}</span></div>
            <div style="font-size: 11px; color: var(--text-muted);">On duty${s.loginGeofence?.siteName ? ` @ ${this.escHtml(s.loginGeofence.siteName)}` : ''}${lateBadge}${breakBadge}</div>
            ${siteCheckBlock}
          </div>
        `;
        }).join('');
        const doneHtml = done.map(s => {
          const extraTags = [];
          if (s.totalBreakMinutes) extraTags.push(`☕ ${s.totalBreakMinutes}m break`);
          if (s.shiftTiming?.isLate) extraTags.push(`⏰ Late +${s.shiftTiming.lateMinutes}m`);
          if (s.shiftTiming?.isEarlyLeave) extraTags.push(`🏃 Early -${s.shiftTiming.earlyLeaveMinutes}m`);
          const extraStr = extraTags.length ? ` • ${extraTags.join(' • ')}` : '';
          return `
          <div class="timeline-item" style="border-left: 3px solid #2563EB;">
            <div class="timeline-head"><strong>✅ ${this.escHtml(s.name)}</strong><span>${this.escHtml((s.loginTime || '').slice(0, 5))} – ${this.escHtml((s.logoutTime || '--:--').slice(0, 5))}</span></div>
            <div style="font-size: 11px; color: var(--text-muted);">${this.escHtml(s.durationStr || '0h 0m')} • ${this.escHtml(s.status || 'Completed')}${this.escHtml(extraStr)}</div>
          </div>
        `;
        }).join('');
        todayEl.innerHTML = `<div style="display:flex;flex-direction:column;gap:6px;">${activeHtml}${doneHtml}</div>`;
      }

      const summary = data.monthlySummary || [];
      if (!summary.length) {
        monthlyEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center;">No shifts recorded for this month.</p>';
      } else {
        monthlyEl.innerHTML = summary.map(r => {
          const canDrill = Boolean(r.phone);
          const clickAttr = canDrill
            ? ` onclick="app.viewAdminEmployeeHistory('${this.escHtml(r.phone)}')" style="cursor: pointer;"`
            : '';
          return `
          <div class="task-card"${clickAttr}>
            <div class="task-card-top">
              <div class="task-title">${this.escHtml(r.name)}</div>
              <span class="chip ${r.company === 'sic' ? 'badge-sic-tag' : 'badge-sw-tag'}">${this.escHtml(r.company === 'sic' ? 'SIC' : 'SW')}</span>
            </div>
            <div class="task-chips">
              <span class="chip status-completed">Full: ${r.fullDays}</span>
              <span class="chip status-pending">Half: ${r.halfDays}</span>
              <span class="chip status-followup_needed">Short: ${r.shortShifts}</span>
              <span class="chip">⏱️ ${this.escHtml(r.totalHoursStr)}</span>
              ${r.totalBreakMinutes ? `<span class="chip">☕ Breaks: ${r.totalBreakMinutes}m</span>` : ''}
              ${r.lateCount ? `<span class="chip timing-chip-late">⏰ Late: ${r.lateCount} (${r.totalLateMinutes}m)</span>` : ''}
              ${r.earlyLeaveCount ? `<span class="chip timing-chip-early">🏃 Early: ${r.earlyLeaveCount}</span>` : ''}
            </div>
          </div>
        `;
        }).join('');
      }
      this.populateEmployeeSelects();
      this.loadAdminShiftHistory();
    } catch {
      if (todayEl) todayEl.innerHTML = '<p style="color: var(--danger); font-size: 13px; text-align: center;">Failed to load muster roll.</p>';
    }
  }

  switchEmployeeTab(tab) {
    this.empTab = tab;
    for (const key of ['attendance', 'shifts', 'tasks']) {
      const panel = document.getElementById(`emp-tab-${key}`);
      const btn = document.getElementById(`emp-tab-btn-${key}`);
      if (panel) panel.style.display = key === tab ? 'flex' : 'none';
      if (btn) btn.classList.toggle('active', key === tab);
    }
    if (tab === 'tasks') {
      this.loadMyTasks();
    } else if (tab === 'shifts') {
      if (this.empShiftsSubtab === 'history') {
        this.loadMyShiftHistory();
      } else {
        this.loadShiftBoard();
      }
    }
  }

  switchToEmployeePunchView() {
    if (this.currentEmployee) {
      this.applyTheme(this.currentEmployee.company || 'sw');
      this.renderDashboardHeader();
    }
    this.showDashboard();
    this.loadMyTasks();
  }

  openOnboarding() {
    this.renderOnboardingBranding();
    document.getElementById('screen-dashboard').style.display = 'none';
    document.getElementById('screen-admin-dashboard').style.display = 'none';
    document.getElementById('screen-onboarding').style.display = 'flex';
    this.resetAuthStep();
  }

  // --- TWO-STEP ROSTER OTP LOGIN ---
  resetAuthStep() {
    document.getElementById('auth-step-phone').style.display = 'block';
    document.getElementById('auth-step-otp').style.display = 'none';
    document.getElementById('auth-phone-error').style.display = 'none';
    document.getElementById('auth-otp-error').style.display = 'none';
    document.getElementById('input-auth-otp').value = '';
  }

  async requestLoginOtp() {
    const phoneInput = document.getElementById('input-auth-phone');
    const phone = (phoneInput.value || '').replace(/\D/g, '').slice(-10);
    const errBox = document.getElementById('auth-phone-error');
    const btn = document.getElementById('btn-send-otp');

    errBox.style.display = 'none';
    if (!phone || phone.length < 10) {
      errBox.innerText = '⚠️ Please enter a valid 10-digit mobile number (10 अंकों का मोबाइल नंबर दर्ज करें).';
      errBox.style.display = 'block';
      return;
    }

    btn.disabled = true;
    btn.innerText = '⏳ Verifying Roster Authorization...';

    try {
      const res = await fetch(`${this.apiBase}/api/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, deviceId: this.deviceId })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        document.getElementById('auth-step-phone').style.display = 'none';
        document.getElementById('auth-step-otp').style.display = 'block';
        document.getElementById('otp-phone-label').innerText = `We sent a 6-digit verification code to WhatsApp: +91 ${phone}`;
        document.getElementById('input-auth-otp').focus();
      } else {
        errBox.innerText = data.error || 'Access Denied: Mobile number is not registered in the employee roster.';
        errBox.style.display = 'block';
      }
    } catch {
      errBox.innerText = '⚠️ Server connection error. Please check your internet connection.';
      errBox.style.display = 'block';
    } finally {
      btn.disabled = false;
      btn.innerText = '📲 Send WhatsApp OTP (कोड प्राप्त करें)';
    }
  }

  async verifyLoginOtp() {
    const phone = (document.getElementById('input-auth-phone').value || '').replace(/\D/g, '').slice(-10);
    const otp = (document.getElementById('input-auth-otp').value || '').trim();
    const errBox = document.getElementById('auth-otp-error');
    const btn = document.getElementById('btn-verify-otp');

    errBox.style.display = 'none';
    if (!otp || otp.length < 4) {
      errBox.innerText = '⚠️ Please enter the 6-digit verification code sent to your WhatsApp.';
      errBox.style.display = 'block';
      return;
    }

    btn.disabled = true;
    btn.innerText = '⏳ Verifying Code...';

    try {
      const res = await fetch(`${this.apiBase}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, otp, deviceId: this.deviceId })
      });
      const data = await res.json();

      if (res.ok && data.success && data.employee && data.token) {
        const isAdmin = data.role === 'admin' || data.isAdmin || ADMIN_PHONES.includes(phone);
        this.sessionToken = data.token;
        this.currentEmployee = {
          ...data.employee,
          role: isAdmin ? 'admin' : 'employee',
          token: data.token
        };
        this.writeDurableKey('app_auth_session', this.currentEmployee);
        localStorage.setItem('app_last_company', isAdmin ? 'sw' : (this.currentEmployee.company || 'sw'));

        await this.syncOfflineAndServerState();
        await this.syncNativeSiteCheckState();
        this.initPushNotifications();

        if (isAdmin) {
          this.syncNativeBrand('sw');
          this.showAdminDashboard();
        } else {
          this.applyTheme(this.currentEmployee.company || 'sw');
          this.syncNativeBrand();
          this.renderDashboardHeader();
          this.showDashboard();
          this.loadMyTasks();
        }
        this.checkForUpdates();
      } else {
        errBox.innerText = data.error || 'Invalid or expired verification code.';
        errBox.style.display = 'block';
      }
    } catch {
      errBox.innerText = '⚠️ Server connection error. Please try again.';
      errBox.style.display = 'block';
    } finally {
      btn.disabled = false;
      btn.innerText = '🔐 Verify & Start Duty (सत्यापित करें)';
    }
  }

  handleUnauthorized(customMsg = 'Session expired. Please log in again.') {
    this.removeDurableKey('app_auth_session');
    this.sessionToken = null;
    this.currentEmployee = null;
    this.pendingPreviousShift = null;
    this.renderPendingPreviousShiftBanner();
    try { window.Capacitor?.Plugins?.AttendanceSiteCheck?.clearState(); } catch {}
    this.syncNativeBrand('default');
    alert(customMsg);
    this.openOnboarding();
  }

  logoutEmployee() {
    if (this.activeShift) {
      if (!confirm('You have an active shift running! Are you sure you want to log out?')) return;
      this.stopDutyTimer();
    }
    if (this.sessionToken) {
      fetch(`${this.apiBase}/api/auth/logout`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ deviceId: this.deviceId, fcmToken: this.fcmToken || '' })
      }).catch(() => {});
    }
    try { window.Capacitor?.Plugins?.PushNotifications?.unregister(); } catch {}
    try { window.Capacitor?.Plugins?.AttendanceSiteCheck?.clearState(); } catch {}
    this.removeDurableKey('app_auth_session');
    localStorage.removeItem('app_last_company');
    this.pendingPreviousShift = null;
    this.renderPendingPreviousShiftBanner();
    this.fcmToken = null;
    this.sessionToken = null;
    this.currentEmployee = null;
    this.pendingPreviousShift = null;
    this.renderPendingPreviousShiftBanner();
    this.syncNativeBrand('default');
    this.closeSettings();
    this.openOnboarding();
  }

  // --- ADMIN ROSTER MANAGEMENT ---
  async loadAdminDashboardRoster() {
    const listEl = document.getElementById('admin-dashboard-roster-list');
    const countEl = document.getElementById('admin-roster-count');
    const statEmp = document.getElementById('stat-total-emp');

    if (listEl) listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 16px 0;">Loading roster from server...</p>';

    try {
      const res = await fetch(`${this.apiBase}/api/admin/employees`, {
        headers: this.getAuthHeaders()
      });

      if (res.status === 401) {
        if (listEl) listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px; text-align: center;">❌ Unauthorized. Please unlock with Admin PIN or re-login.</p>';
        return;
      }

      const data = await res.json();
      this.cachedRoster = data.employees || [];
      if (statEmp) statEmp.innerText = String(this.cachedRoster.length);
      if (countEl) countEl.innerText = `${this.cachedRoster.length} Registered`;

      try {
        const logRes = await fetch(`${this.apiBase}/api/admin/client-logs`, {
          headers: this.getAuthHeaders()
        });
        if (logRes.ok) {
          const logData = await logRes.json();
          const map = {};
          for (const d of (logData.devices || [])) map[d.phone] = d;
          this.cachedDeviceMap = map;
        }
      } catch {}

      this.populateEmployeeSelects();
      this.renderAdminRosterList();
    } catch {
      if (listEl) listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px; text-align: center;">Failed to load roster. Check server connection.</p>';
    }
  }

  populateEmployeeSelects() {
    const nonAdmins = this.cachedRoster.filter(e => e.active !== false);
    const assignSel = document.getElementById('task-assignee');
    if (assignSel) {
      const prev = assignSel.value;
      assignSel.innerHTML = nonAdmins
        .map(e => `<option value="${this.escHtml(e.phone)}">${this.escHtml(e.name)} (+91 ${this.escHtml(e.phone)})</option>`)
        .join('');
      if (prev) assignSel.value = prev;
    }

    const filterSel = document.getElementById('admin-task-assignee-filter');
    if (filterSel) {
      const prev = filterSel.value;
      filterSel.innerHTML = `<option value="">All Employees</option>` + nonAdmins
        .map(e => `<option value="${this.escHtml(e.phone)}">${this.escHtml(e.name)}</option>`)
        .join('');
      if (prev) filterSel.value = prev;
    }

    const shiftEmpSel = document.getElementById('admin-shift-emp');
    const sorted = [...nonAdmins].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    if (shiftEmpSel) {
      const prev = shiftEmpSel.value;
      shiftEmpSel.innerHTML = sorted
        .map(e => `<option value="${this.escHtml(e.phone)}">${this.escHtml(e.name)}</option>`)
        .join('');
      if (prev) shiftEmpSel.value = prev;
    }

    const histEmpSel = document.getElementById('admin-history-emp');
    if (histEmpSel) {
      const prev = histEmpSel.value;
      histEmpSel.innerHTML = '<option value="">All Employees</option>' + sorted
        .map(e => `<option value="${this.escHtml(e.phone)}">${this.escHtml(e.name)}</option>`)
        .join('');
      if (prev) histEmpSel.value = prev;
    }
  }

  renderAdminRosterList() {
    const listEl = document.getElementById('admin-dashboard-roster-list');
    if (!listEl) return;
    const query = (document.getElementById('admin-roster-search')?.value || '').trim().toLowerCase();
    const filtered = query
      ? this.cachedRoster.filter(e =>
          (e.name || '').toLowerCase().includes(query) ||
          (e.phone || '').includes(query)
        )
      : this.cachedRoster;

    if (!filtered.length) {
      listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center;">No matching employees found.</p>';
      return;
    }

    listEl.innerHTML = filtered.map(emp => {
      const isAdmin = ADMIN_PHONES.includes(emp.phone) || emp.role === 'admin';
      const isSic = emp.company === 'sic';
      const compBadge = isAdmin ? '👑 Admin' : (isSic ? 'SIC Technology' : 'Stitch Waste');
      const badgeClass = isAdmin ? 'badge-admin-role' : (isSic ? 'badge-sic-tag' : 'badge-sw-tag');
      const boundInfo = emp.boundDeviceId ? `${this.escHtml(emp.boundDeviceId.slice(0, 10))}...` : 'Unbound';
      const safeName = this.escHtml(emp.name);
      const safePhone = this.escHtml(emp.phone);
      const devMeta = this.cachedDeviceMap[emp.phone];
      const devBadge = devMeta
        ? `<div style="margin-top: 6px;"><span class="device-pill">📲 ${this.escHtml(`${devMeta.manufacturer || ''} ${devMeta.model || ''}`.trim() || 'Phone')} • Android ${this.escHtml(devMeta.osVersion || '?')} • v${this.escHtml(devMeta.appVersion || '?')}${devMeta.totalErrors ? ` • ⚠️ ${devMeta.totalErrors} err` : ''}</span></div>`
        : '';

      return `
        <div class="admin-emp-card">
          <div class="admin-emp-header">
            <div>
              <div class="admin-emp-name">${safeName}</div>
              <div class="admin-emp-phone">+91 ${safePhone}</div>
            </div>
            <span class="badge-tag ${badgeClass}">${compBadge}</span>
          </div>
          <div class="admin-meta-grid">
            <div>⏰ Shift: <strong>${this.escHtml(emp.shiftStart || '09:00')} – ${this.escHtml(emp.shiftEnd || '18:00')}</strong></div>
            <div>📍 Site: <strong>${this.escHtml(emp.assignedSite || 'SW_Office')}</strong></div>
            <div>📱 Bound: <span style="font-family: monospace;">${boundInfo}</span></div>
            <div>WA Group: <strong>${emp.inWhatsAppGroup ? '🟢 Active' : '⚪ Not Found'}</strong></div>
          </div>
          ${devBadge}
          <div class="admin-card-actions">
            <button type="button" class="btn-admin-action" onclick="app.openAssignTaskModal('${safePhone}')">
              📋 Give Task
            </button>
            <button type="button" class="btn-admin-action" onclick="app.openAdminClientLogs('${safePhone}', '${safeName}')">
              🐞 Logs
            </button>
            ${emp.boundDeviceId ? `
              <button type="button" class="btn-admin-action danger" onclick="app.unlinkAdminDevice('${safePhone}')">
                🔄 Unlink
              </button>
            ` : ''}
            ${!isAdmin ? `
              <button type="button" class="btn-admin-action danger" onclick="app.deleteAdminEmployee('${safePhone}')">
                🗑️ Delete
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  // --- ADMIN: TASKS & RECURRING SCHEDULES ---
  setAdminTaskFilter(status) {
    this.adminTaskStatusFilter = status;
    document.querySelectorAll('#admin-task-status-pills .filter-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.status === status);
    });
    this.loadAdminTasks();
  }

  async loadAdminTasks() {
    const assignee = document.getElementById('admin-task-assignee-filter')?.value || '';
    const params = new URLSearchParams();
    if (this.adminTaskStatusFilter) params.set('status', this.adminTaskStatusFilter);
    if (assignee) params.set('assignee', assignee);

    try {
      const res = await fetch(`${this.apiBase}/api/admin/tasks?${params.toString()}`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();
      this.cachedAdminTasks = data.tasks || [];
      this.cachedAdminTemplates = data.templates || [];
      const sum = data.summary || {};

      const openTotal = (sum.pending || 0) + (sum.inProgress || 0) + (sum.followupNeeded || 0);
      const statTasks = document.getElementById('stat-open-tasks');
      if (statTasks) statTasks.innerText = String(openTotal);

      const tasksBadge = document.getElementById('admin-tasks-badge');
      if (tasksBadge) {
        tasksBadge.style.display = openTotal > 0 ? 'inline-block' : 'none';
        tasksBadge.classList.toggle('alert', (sum.overdue || 0) > 0 || (sum.followupNeeded || 0) > 0);
        tasksBadge.innerText = String(openTotal);
      }

      const schedBadge = document.getElementById('admin-schedules-badge');
      if (schedBadge) {
        const activeTpl = sum.activeTemplates || 0;
        schedBadge.style.display = activeTpl > 0 ? 'inline-block' : 'none';
        schedBadge.innerText = String(activeTpl);
      }

      this.renderAdminTasksList();
      this.renderAdminSchedulesList();
    } catch {}
  }

  formatDateTimeShort(iso) {
    if (!iso) return 'No due time';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  formatOffsetLabel(mins) {
    const m = Number(mins || 0);
    if (!Number.isFinite(m) || m <= 0) return '';
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h && r) return `${h}h ${r}m`;
    if (h) return `${h}h`;
    return `${r}m`;
  }

  statusLabel(status) {
    const map = {
      awaiting_login: '🔑 Waiting for Login',
      pending: '⏳ Pending',
      in_progress: '▶ In Progress',
      followup_needed: '🔔 Follow-Up',
      completed: '✅ Completed',
      verified: '🔒 Verified',
      cancelled: '🚫 Cancelled'
    };
    return map[status] || status;
  }

  renderAdminTasksList() {
    const listEl = document.getElementById('admin-tasks-list');
    if (!listEl) return;

    if (!this.cachedAdminTasks.length) {
      listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 16px 0;">No tasks match the selected filter.</p>';
      return;
    }

    listEl.innerHTML = this.cachedAdminTasks.map(t => {
      const latest = Array.isArray(t.updates) && t.updates.length ? t.updates[t.updates.length - 1] : null;
      const isOpen = ['pending', 'in_progress', 'followup_needed', 'completed'].includes(t.status);
      return `
        <div class="task-card ${t.isOverdue ? 'overdue' : ''}">
          <div class="task-card-top">
            <div class="task-title">${this.escHtml(t.title)}</div>
            <span class="chip status-${this.escHtml(t.status)}">${this.statusLabel(t.status)}</span>
          </div>
          ${t.description ? `<div class="task-desc">${this.escHtml(t.description)}</div>` : ''}
          <div class="task-chips">
            <span class="chip prio-${this.escHtml(t.priority)}">${this.escHtml(t.priority.toUpperCase())}</span>
            <span class="chip sched">${t.scheduleType === 'once' ? 'Custom' : `🔁 ${this.escHtml(t.scheduleType)}`}</span>
            ${t.dueMode === 'after_login' ? `<span class="chip sched">🔑 +${this.escHtml(this.formatOffsetLabel(t.dueAfterLoginMinutes))} after login</span>` : ''}
            ${t.requireNote ? '<span class="chip req">📝 Note Req</span>' : ''}
            ${t.requireImage ? '<span class="chip req">📷 Photo Req</span>' : ''}
            ${t.requireGpsOnSite ? '<span class="chip req">📍 GPS Req</span>' : ''}
            ${t.completionImage ? '<span class="chip status-completed">📷 Photo Attached</span>' : ''}
            ${t.isOverdue ? '<span class="chip overdue">⏰ Overdue</span>' : ''}
          </div>
          <div class="task-meta-line">
            <span>👤 <strong>${this.escHtml(t.assignedToName)}</strong></span>
            <span>📍 ${this.escHtml(t.siteId || 'SW_Office')}</span>
            <span>⏱️ ${t.status === 'awaiting_login' ? `After login (+${this.escHtml(this.formatOffsetLabel(t.dueAfterLoginMinutes))})` : this.formatDateTimeShort(t.dueAt)}</span>
          </div>
          ${latest ? `
            <div class="task-latest-note">
              <strong>${this.escHtml(latest.byName)}:</strong> ${this.escHtml(latest.note)}
            </div>
          ` : ''}
          <div class="admin-card-actions">
            <button type="button" class="btn-admin-action" onclick="app.openTaskDetailModal('${this.escHtml(t.id)}')">
              👁️ Timeline (${(t.updates || []).length})
            </button>
            ${isOpen && t.status !== 'verified' ? `
              <button type="button" class="btn-admin-action danger" onclick="app.quickAdminFollowup('${this.escHtml(t.id)}')">
                🔔 Follow-Up
              </button>
            ` : ''}
            ${t.status === 'completed' ? `
              <button type="button" class="btn-admin-action" style="color:#065F46;border-color:#6EE7B7;background:#D1FAE5;" onclick="app.quickAdminVerify('${this.escHtml(t.id)}')">
                ✅ Verify Close
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  renderAdminSchedulesList() {
    const listEl = document.getElementById('admin-schedules-list');
    if (!listEl) return;

    if (!this.cachedAdminTemplates.length) {
      listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 16px 0;">No daily or weekly recurring tasks configured yet.</p>';
      return;
    }

    listEl.innerHTML = this.cachedAdminTemplates.map(tpl => {
      const daysText = (tpl.daysOfWeek || []).map(d => WEEKDAY_NAMES[d] || '').filter(Boolean).join(', ');
      return `
        <div class="task-card">
          <div class="task-card-top">
            <div class="task-title">${this.escHtml(tpl.title)}</div>
            <span class="chip ${tpl.active !== false ? 'status-completed' : 'status-cancelled'}">${tpl.active !== false ? '🟢 Active' : '⏸️ Paused'}</span>
          </div>
          <div class="task-chips">
            <span class="chip sched">🔁 ${this.escHtml(tpl.scheduleType.toUpperCase())}: ${this.escHtml(daysText)}</span>
            ${tpl.dueMode === 'after_login'
              ? `<span class="chip">🔑 +${this.escHtml(this.formatOffsetLabel(tpl.dueAfterLoginMinutes))} after login${tpl.followupAfterLoginMinutes ? ` (FU +${this.escHtml(this.formatOffsetLabel(tpl.followupAfterLoginMinutes))})` : ''}</span>`
              : `<span class="chip">⏰ Due ${this.escHtml(tpl.dueTime || '18:00')}</span>`}
            ${tpl.requireNote ? '<span class="chip req">📝 Note Req</span>' : ''}
            ${tpl.requireGpsOnSite ? '<span class="chip req">📍 GPS Req</span>' : ''}
          </div>
          <div class="task-meta-line">
            <span>👤 <strong>${this.escHtml(tpl.assignedToName)}</strong></span>
            <span>📍 ${this.escHtml(tpl.siteId || 'EMP_ASSIGNED')}</span>
          </div>
          <div class="admin-card-actions">
            <button type="button" class="btn-admin-action" onclick="app.toggleTaskTemplate('${this.escHtml(tpl.id)}', ${tpl.active === false})">
              ${tpl.active !== false ? '⏸️ Pause' : '▶ Resume'}
            </button>
            <button type="button" class="btn-admin-action danger" onclick="app.deleteTaskTemplate('${this.escHtml(tpl.id)}')">
              🗑️ Delete Rule
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  openAssignTaskModal(prefillPhone = '', prefillSchedule = 'once') {
    this.populateEmployeeSelects();
    this.populateSiteDropdowns();
    if (prefillPhone) document.getElementById('task-assignee').value = prefillPhone;
    document.getElementById('task-title').value = '';
    document.getElementById('task-desc').value = '';
    document.getElementById('task-priority').value = 'normal';
    document.getElementById('task-schedule').value = prefillSchedule || 'once';
    document.getElementById('task-site').value = 'EMP_ASSIGNED';
    const dueModeEl = document.getElementById('task-due-mode');
    if (dueModeEl) dueModeEl.value = 'fixed';
    const alMinEl = document.getElementById('task-after-login-min');
    if (alMinEl) alMinEl.value = '60';
    const alFuEl = document.getElementById('task-after-login-followup-min');
    if (alFuEl) alFuEl.value = '';

    const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    document.getElementById('task-due-date').value = todayStr;
    document.getElementById('task-once-time').value = '18:00';
    document.getElementById('task-rec-due-time').value = '18:00';
    document.getElementById('task-rec-followup-time').value = '';
    document.getElementById('task-req-note').checked = false;
    document.getElementById('task-req-gps').checked = false;
    const reqImgCb = document.getElementById('task-req-image');
    if (reqImgCb) reqImgCb.checked = false;
    document.getElementById('assign-task-error').style.display = 'none';

    this.onTaskScheduleChange();
    document.getElementById('modal-assign-task').style.display = 'flex';
  }

  closeAssignTaskModal() {
    document.getElementById('modal-assign-task').style.display = 'none';
  }

  onTaskScheduleChange() {
    const sched = document.getElementById('task-schedule').value;
    const dueMode = document.getElementById('task-due-mode')?.value || 'fixed';
    const onceBox = document.getElementById('task-once-fields');
    const recBox = document.getElementById('task-recurring-fields');
    const recTimeRow = document.getElementById('task-rec-time-row');
    const afterLoginBox = document.getElementById('task-after-login-fields');
    const isAfterLogin = dueMode === 'after_login';

    if (afterLoginBox) afterLoginBox.style.display = isAfterLogin ? 'flex' : 'none';
    if (sched === 'once') {
      onceBox.style.display = isAfterLogin ? 'none' : 'grid';
      recBox.style.display = 'none';
    } else {
      onceBox.style.display = 'none';
      recBox.style.display = 'flex';
      if (recTimeRow) recTimeRow.style.display = isAfterLogin ? 'none' : 'grid';
      const checks = document.querySelectorAll('#task-weekdays-grid input[type="checkbox"]');
      checks.forEach(cb => {
        const val = Number(cb.value);
        cb.checked = sched === 'daily' ? val >= 1 && val <= 6 : val === 1;
      });
    }
  }

  async submitNewTask() {
    const assignedToPhone = document.getElementById('task-assignee').value;
    const title = (document.getElementById('task-title').value || '').trim();
    const description = (document.getElementById('task-desc').value || '').trim();
    const priority = document.getElementById('task-priority').value;
    const scheduleType = document.getElementById('task-schedule').value;
    const dueMode = document.getElementById('task-due-mode')?.value || 'fixed';
    const siteId = document.getElementById('task-site').value;
    const requireNote = document.getElementById('task-req-note').checked;
    const requireGpsOnSite = document.getElementById('task-req-gps').checked;
    const requireImage = Boolean(document.getElementById('task-req-image')?.checked);
    const errBox = document.getElementById('assign-task-error');
    const btn = document.getElementById('btn-save-task');

    errBox.style.display = 'none';
    if (!assignedToPhone) {
      errBox.innerText = '⚠️ Please choose an employee.';
      errBox.style.display = 'block';
      return;
    }
    if (!title) {
      errBox.innerText = '⚠️ Please enter a task title.';
      errBox.style.display = 'block';
      return;
    }

    const payload = {
      assignedToPhone,
      title,
      description,
      priority,
      scheduleType,
      dueMode,
      siteId,
      requireNote,
      requireImage,
      requireGpsOnSite
    };

    if (dueMode === 'after_login') {
      const alMin = Math.round(Number(document.getElementById('task-after-login-min')?.value || 0));
      if (!Number.isFinite(alMin) || alMin < 1 || alMin > 1440) {
        errBox.innerText = '⚠️ Enter a delay after login between 1 and 1440 minutes.';
        errBox.style.display = 'block';
        return;
      }
      payload.dueAfterLoginMinutes = alMin;
      const fuRaw = (document.getElementById('task-after-login-followup-min')?.value || '').trim();
      if (fuRaw !== '') {
        const fuMin = Math.round(Number(fuRaw));
        if (!Number.isFinite(fuMin) || fuMin < 1 || fuMin > 1440) {
          errBox.innerText = '⚠️ Follow-up delay must be between 1 and 1440 minutes.';
          errBox.style.display = 'block';
          return;
        }
        payload.followupAfterLoginMinutes = fuMin;
      }
    }

    if (scheduleType === 'once') {
      if (dueMode === 'fixed') {
        const d = document.getElementById('task-due-date').value;
        const t = document.getElementById('task-once-time').value || '18:00';
        if (d) payload.dueAt = `${d}T${t}:00+05:30`;
      }
    } else {
      const days = Array.from(document.querySelectorAll('#task-weekdays-grid input:checked')).map(cb => Number(cb.value));
      if (!days.length) {
        errBox.innerText = '⚠️ Select at least one weekday for recurring task.';
        errBox.style.display = 'block';
        return;
      }
      payload.daysOfWeek = days;
      if (dueMode === 'fixed') {
        payload.dueTime = document.getElementById('task-rec-due-time').value || '18:00';
        payload.followupTime = document.getElementById('task-rec-followup-time').value || '';
      }
    }

    btn.disabled = true;
    try {
      const res = await fetch(`${this.apiBase}/api/admin/tasks`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        this.closeAssignTaskModal();
        this.loadAdminTasks();
        this.switchAdminTab(scheduleType === 'once' ? 'tasks' : 'schedules');
      } else {
        errBox.innerText = data.error || 'Failed to assign task.';
        errBox.style.display = 'block';
      }
    } catch {
      errBox.innerText = '⚠️ Server connection error while creating task.';
      errBox.style.display = 'block';
    } finally {
      btn.disabled = false;
    }
  }

  openTaskDetailModal(taskId) {
    const task = this.cachedAdminTasks.find(t => t.id === taskId);
    if (!task) return;
    this.activeDetailTaskId = taskId;

    document.getElementById('detail-task-title').innerText = task.title;
    document.getElementById('detail-task-meta').innerText =
      `👤 ${task.assignedToName} (+91 ${task.assignedToPhone}) • ${this.statusLabel(task.status)} • Due: ${task.status === 'awaiting_login' ? `After login (+${this.formatOffsetLabel(task.dueAfterLoginMinutes)})` : this.formatDateTimeShort(task.dueAt)}`;
    document.getElementById('detail-task-desc').innerText = task.description || 'No extra instructions.';

    const gpsBox = document.getElementById('detail-task-gps');
    if (task.completionGps) {
      gpsBox.style.display = 'block';
      gpsBox.innerText = `📍 Verified On-Site: ${task.completionGps.siteName} (~${task.completionGps.distanceMeters}m away at ${this.formatDateTimeShort(task.completionGps.verifiedAt)})`;
    } else {
      gpsBox.style.display = 'none';
    }

    const photoWrap = document.getElementById('detail-task-photo-wrap');
    const photoImg = document.getElementById('detail-task-photo');
    if (this._activeDetailImgUrl) {
      try { URL.revokeObjectURL(this._activeDetailImgUrl); } catch {}
      this._activeDetailImgUrl = null;
    }
    if (photoWrap && photoImg) {
      if (task.completionImage) {
        photoWrap.style.display = 'block';
        photoImg.removeAttribute('src');
        this.loadProtectedTaskImage(task.completionImage, photoImg);
      } else {
        photoWrap.style.display = 'none';
      }
    }

    const tlEl = document.getElementById('detail-task-timeline');
    tlEl.innerHTML = (task.updates || []).slice().reverse().map(u => `
      <div class="timeline-item">
        <div class="timeline-head">
          <strong>${this.escHtml(u.byName)} (${this.escHtml(u.byRole)})</strong>
          <span>${this.formatDateTimeShort(u.createdAt)}</span>
        </div>
        <div>${this.escHtml(u.note)}${u.imageFile ? ' <strong>[📷 Photo]</strong>' : ''}</div>
      </div>
    `).join('');

    document.getElementById('detail-admin-note').value = '';
    document.getElementById('detail-task-error').style.display = 'none';
    document.getElementById('modal-task-detail').style.display = 'flex';
  }

  async loadProtectedTaskImage(filename, imgEl) {
    try {
      const safePath = String(filename || '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean)
        .map(seg => encodeURIComponent(seg))
        .join('/');
      const res = await fetch(`${this.apiBase}/api/task-images/${safePath}`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      this._activeDetailImgUrl = objUrl;
      imgEl.src = objUrl;
    } catch (e) {
      this.logDiag('warn', 'TASK_IMG', `Failed to load photo ${filename}`);
    }
  }

  closeTaskDetailModal() {
    document.getElementById('modal-task-detail').style.display = 'none';
    this.activeDetailTaskId = null;
    if (this._activeDetailImgUrl) {
      try { URL.revokeObjectURL(this._activeDetailImgUrl); } catch {}
      this._activeDetailImgUrl = null;
    }
  }

  async sendAdminTaskFollowup() {
    if (!this.activeDetailTaskId) return;
    const note = (document.getElementById('detail-admin-note').value || '').trim();
    await this.quickAdminFollowup(this.activeDetailTaskId, note, true);
  }

  async quickAdminFollowup(taskId, note = '', fromModal = false) {
    const errBox = document.getElementById('detail-task-error');
    if (errBox) errBox.style.display = 'none';
    try {
      const res = await fetch(`${this.apiBase}/api/admin/tasks/${encodeURIComponent(taskId)}/followup`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ note })
      });
      const data = await res.json();
      if (res.ok) {
        await this.loadAdminTasks();
        if (fromModal) this.openTaskDetailModal(taskId);
      } else if (errBox) {
        errBox.innerText = data.error || 'Failed to send follow-up.';
        errBox.style.display = 'block';
      }
    } catch {
      alert('Failed to send follow-up. Check server connection.');
    }
  }

  async quickAdminVerify(taskId) {
    await this.reviewAdminTask('verified', taskId, '');
  }

  async reviewAdminTask(decision, explicitId = null, explicitNote = null) {
    const taskId = explicitId || this.activeDetailTaskId;
    if (!taskId) return;
    const note = explicitNote !== null
      ? explicitNote
      : (document.getElementById('detail-admin-note')?.value || '').trim();
    const errBox = document.getElementById('detail-task-error');

    try {
      const res = await fetch(`${this.apiBase}/api/admin/tasks/${encodeURIComponent(taskId)}/review`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ decision, note })
      });
      const data = await res.json();
      if (res.ok) {
        this.closeTaskDetailModal();
        this.loadAdminTasks();
      } else if (errBox) {
        errBox.innerText = data.error || 'Review action failed.';
        errBox.style.display = 'block';
      }
    } catch {
      alert('Server connection error.');
    }
  }

  async toggleTaskTemplate(templateId, active) {
    try {
      const res = await fetch(`${this.apiBase}/api/admin/task-templates/${encodeURIComponent(templateId)}/toggle`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ active })
      });
      if (res.ok) this.loadAdminTasks();
    } catch {}
  }

  async deleteTaskTemplate(templateId) {
    if (!confirm('Delete this recurring schedule rule? Past completed task records will stay preserved.')) return;
    try {
      const res = await fetch(`${this.apiBase}/api/admin/task-templates/${encodeURIComponent(templateId)}`, {
        method: 'DELETE',
        headers: this.getAuthHeaders()
      });
      if (res.ok) this.loadAdminTasks();
    } catch {}
  }

  // --- EMPLOYEE: MY TASKS, OFFLINE CACHE & QUEUE ---
  getTaskCacheKey() {
    return `app_cached_tasks_${this.currentEmployee?.phone || 'default'}`;
  }

  saveCachedTasks() {
    if (!this.currentEmployee) return;
    try {
      localStorage.setItem(this.getTaskCacheKey(), JSON.stringify({
        savedAt: new Date().toISOString(),
        tasks: this.cachedMyTasks
      }));
    } catch {}
  }

  restoreCachedTasks() {
    if (!this.currentEmployee) return;
    try {
      const raw = JSON.parse(localStorage.getItem(this.getTaskCacheKey()) || 'null');
      if (raw && Array.isArray(raw.tasks)) {
        this.cachedMyTasks = raw.tasks;
        this.applyTaskBadgesFromList();
        this.renderEmployeeTasksList();
      }
    } catch {}
  }

  applyTaskBadgesFromList() {
    const openStatuses = new Set(['pending', 'in_progress', 'followup_needed']);
    const openCount = this.cachedMyTasks.filter(t => openStatuses.has(t.status)).length;
    const alertCount = this.cachedMyTasks.filter(t => t.status === 'followup_needed' || t.isOverdue).length;

    const badge = document.getElementById('emp-tasks-badge');
    if (badge) {
      badge.style.display = openCount > 0 ? 'inline-block' : 'none';
      badge.classList.toggle('alert', alertCount > 0);
      badge.innerText = String(openCount);
    }

    const banner = document.getElementById('emp-followup-banner');
    const bannerTxt = document.getElementById('emp-followup-banner-text');
    if (banner && bannerTxt) {
      if (alertCount > 0) {
        banner.style.display = 'flex';
        bannerTxt.innerText = `🔔 ${alertCount} task(s) need your follow-up or are overdue`;
      } else {
        banner.style.display = 'none';
      }
    }
  }

  setEmployeeTaskFilter(filter) {
    this.empTaskFilter = filter;
    document.querySelectorAll('#emp-task-filter-pills .filter-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.filter === filter);
    });
    this.renderEmployeeTasksList();
  }

  async loadMyTasks() {
    if (!this.sessionToken) return;
    try {
      const res = await fetch(`${this.apiBase}/api/tasks/my`, {
        headers: this.getAuthHeaders()
      });
      if (res.status === 401) {
        this.handleUnauthorized();
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      this.tasksOfflineMode = false;
      this.cachedMyTasks = data.tasks || [];
      this.applyOfflineQueueOverlays();
      this.saveCachedTasks();
      this.applyTaskBadgesFromList();
      this.renderEmployeeTasksList();
      this.updateSyncBanner();
    } catch {
      this.tasksOfflineMode = true;
      if (!this.cachedMyTasks.length) this.restoreCachedTasks();
      else {
        this.applyTaskBadgesFromList();
        this.renderEmployeeTasksList();
      }
      this.updateSyncBanner();
    }
  }

  applyOfflineQueueOverlays() {
    let q = [];
    try { q = JSON.parse(localStorage.getItem('app_pending_task_updates') || '[]'); } catch {}
    if (!Array.isArray(q) || !q.length) return;
    for (const upd of q) {
      const t = this.cachedMyTasks.find(x => x.id === upd.taskId);
      if (t) {
        t.status = upd.status;
        t.pendingSync = true;
        if (upd.note) {
          t.updates = [...(t.updates || []), {
            id: upd.clientEventId,
            byName: `${this.currentEmployee?.name || 'Me'} (Pending Sync)`,
            note: upd.note,
            createdAt: upd.clientUpdatedAt
          }];
        }
      }
    }
  }

  renderEmployeeTasksList() {
    const listEl = document.getElementById('emp-tasks-list');
    if (!listEl) return;

    const isCompletedFilter = this.empTaskFilter === 'completed';
    const items = this.cachedMyTasks.filter(t =>
      isCompletedFilter
        ? ['completed', 'verified'].includes(t.status)
        : ['pending', 'in_progress', 'followup_needed'].includes(t.status)
    );

    if (!items.length) {
      listEl.innerHTML = `<p style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 16px 0;">${isCompletedFilter ? 'No completed tasks yet.' : '🎉 No pending tasks assigned to you!'}</p>`;
      return;
    }

    listEl.innerHTML = items.map(t => {
      const latest = Array.isArray(t.updates) && t.updates.length ? t.updates[t.updates.length - 1] : null;
      const isClosed = ['completed', 'verified', 'cancelled'].includes(t.status);
      return `
        <div class="task-card ${t.isOverdue || t.status === 'followup_needed' ? 'overdue' : ''}">
          <div class="task-card-top">
            <div class="task-title">${this.escHtml(t.title)}</div>
            <span class="chip status-${this.escHtml(t.status)}">${this.statusLabel(t.status)}</span>
          </div>
          ${t.description ? `<div class="task-desc">${this.escHtml(t.description)}</div>` : ''}
          <div class="task-chips">
            <span class="chip prio-${this.escHtml(t.priority)}">${this.escHtml(t.priority.toUpperCase())}</span>
            ${t.scheduleType !== 'once' ? `<span class="chip sched">🔁 ${this.escHtml(t.scheduleType)}</span>` : ''}
            ${t.dueMode === 'after_login' ? `<span class="chip sched">🔑 +${this.escHtml(this.formatOffsetLabel(t.dueAfterLoginMinutes))} after login</span>` : ''}
            ${t.requireNote ? '<span class="chip req">📝 Note Req</span>' : ''}
            ${t.requireImage ? '<span class="chip req">📷 Photo Req</span>' : ''}
            ${t.requireGpsOnSite ? '<span class="chip req">📍 On-Site GPS</span>' : ''}
            ${t.completionImage ? '<span class="chip status-completed">📷 Photo Saved</span>' : ''}
            ${t.pendingSync ? '<span class="chip status-pending">⏳ Pending Sync</span>' : ''}
            ${t.isOverdue ? '<span class="chip overdue">⏰ Overdue</span>' : ''}
          </div>
          <div class="task-meta-line">
            <span>📍 Site: ${this.escHtml(t.siteId || 'Assigned Site')}</span>
            <span>⏱️ Due: ${this.formatDateTimeShort(t.dueAt)}</span>
          </div>
          ${latest ? `
            <div class="task-latest-note">
              <strong>${this.escHtml(latest.byName)}:</strong> ${this.escHtml(latest.note)}
            </div>
          ` : ''}
          ${!isClosed ? `
            <div class="admin-card-actions">
              ${t.status === 'pending' ? `
                <button type="button" class="btn-admin-action" onclick="app.openEmployeeTaskModal('${this.escHtml(t.id)}', 'in_progress')">
                  ▶ Start
                </button>
              ` : `
                <button type="button" class="btn-admin-action" onclick="app.openEmployeeTaskModal('${this.escHtml(t.id)}', 'in_progress')">
                  💬 Add Update
                </button>
              `}
              <button type="button" class="btn-admin-action" style="color:#065F46;border-color:#6EE7B7;background:#D1FAE5;" onclick="app.openEmployeeTaskModal('${this.escHtml(t.id)}', 'completed')">
                ✅ Mark Done
              </button>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  openEmployeeTaskModal(taskId, defaultStatus = 'in_progress') {
    const task = this.cachedMyTasks.find(t => t.id === taskId);
    if (!task) return;
    this.activeEmpTaskId = taskId;

    document.getElementById('emp-upd-title').innerText = task.title;
    document.getElementById('emp-upd-desc').innerText = task.description || `Due: ${this.formatDateTimeShort(task.dueAt)}`;

    const reqHtml = [];
    if (task.requireNote) reqHtml.push('<span class="chip req">📝 Note Required to Complete</span>');
    if (task.requireImage) reqHtml.push('<span class="chip req">📷 Photo Proof Required</span>');
    if (task.requireGpsOnSite) reqHtml.push('<span class="chip req">📍 On-Site GPS Required to Complete</span>');
    if (!reqHtml.length) reqHtml.push('<span class="chip">✓ Standard Completion</span>');
    document.getElementById('emp-upd-reqs').innerHTML = reqHtml.join('');

    this.clearEmpTaskPhoto();
    const photoLabel = document.getElementById('emp-upd-photo-label');
    if (photoLabel) {
      photoLabel.innerText = task.requireImage
        ? '📸 Live Timestamp Camera Photo (Required for Done):'
        : '📸 Live Timestamp Camera Photo (Optional):';
    }

    const gpsBox = document.getElementById('emp-upd-gps-box');
    gpsBox.style.display = task.requireGpsOnSite ? 'block' : 'none';
    this.updateModalTaskGpsPreview(task);

    const tlEl = document.getElementById('emp-upd-timeline');
    tlEl.innerHTML = (task.updates || []).slice().reverse().map(u => `
      <div class="timeline-item">
        <div class="timeline-head">
          <strong>${this.escHtml(u.byName)}</strong>
          <span>${this.formatDateTimeShort(u.createdAt)}</span>
        </div>
        <div>${this.escHtml(u.note)}</div>
      </div>
    `).join('');

    document.getElementById('emp-upd-status').value = defaultStatus;
    document.getElementById('emp-upd-note').value = '';
    document.getElementById('emp-upd-note-label').innerText = task.requireNote
      ? 'Progress / Completion Note (Required for Completed):'
      : 'Progress / Completion Note (Optional):';
    document.getElementById('emp-upd-error').style.display = 'none';
    document.getElementById('modal-emp-task-update').style.display = 'flex';
  }

  updateModalTaskGpsPreview(task) {
    const el = document.getElementById('emp-upd-gps-status');
    if (!el || !task || !task.requireGpsOnSite) return;
    const targetSiteId = task.siteId && task.siteId !== 'EMP_ASSIGNED'
      ? task.siteId
      : (this.currentEmployee?.assignedSite || 'SW_Office');
    const site = SITES[targetSiteId];
    if (!site) {
      el.innerText = `📍 Target site: ${targetSiteId}`;
      return;
    }
    if (!this.userCoords) {
      el.innerText = `⏳ Waiting for GPS fix near ${site.shortName}...`;
      return;
    }
    const dist = this.calculateDistance(this.userCoords.lat, this.userCoords.lng, site.lat, site.lng);
    const ok = dist <= (site.radiusMeters || 150);
    el.innerText = ok
      ? `🟢 On-Site Verified: ${site.shortName} (~${dist}m away, limit ${site.radiusMeters}m)`
      : `🔴 Outside ${site.shortName}: ~${dist}m away (must be within ${site.radiusMeters}m)`;
  }

  closeEmployeeTaskModal() {
    this.closeTaskCameraModal();
    document.getElementById('modal-emp-task-update').style.display = 'none';
    this.activeEmpTaskId = null;
    this.clearEmpTaskPhoto();
  }

  clearEmpTaskPhoto() {
    this.pendingTaskPhotoBase64 = null;
    this.pendingTaskPhotoMeta = null;
    this.resetTaskUploadProgress();
    const wrap = document.getElementById('emp-upd-photo-preview-wrap');
    const img = document.getElementById('emp-upd-photo-preview');
    const metaEl = document.getElementById('emp-upd-photo-meta');
    if (img) img.removeAttribute('src');
    if (metaEl) metaEl.innerText = '';
    if (wrap) wrap.style.display = 'none';
  }

  resolveTaskSiteInfo(task) {
    const taskSiteKey = task?.siteId && task.siteId !== 'EMP_ASSIGNED' ? task.siteId : '';
    if (taskSiteKey && SITES[taskSiteKey]) {
      return SITES[taskSiteKey];
    }
    if (this.isInsideGeofence && this.activeSite?.id) {
      return this.activeSite;
    }
    if (this.activeShift?.siteKey && SITES[this.activeShift.siteKey]) {
      return SITES[this.activeShift.siteKey];
    }
    const empSiteKey = this.currentEmployee?.assignedSite || 'SW_Office';
    if (SITES[empSiteKey]) {
      return SITES[empSiteKey];
    }
    return {
      id: taskSiteKey || empSiteKey || 'Site',
      name: this.activeShift?.siteName || taskSiteKey || empSiteKey || 'Work Site',
      shortName: this.activeShift?.siteName || taskSiteKey || empSiteKey || 'Work Site'
    };
  }

  formatIstStampParts(date = new Date()) {
    try {
      const formatted = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      }).format(date);
      return `${formatted} IST`;
    } catch {
      return `${new Date(date.getTime() + 5.5 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19)} IST`;
    }
  }

  refreshCameraHud() {
    const ctx = this._camTaskContext;
    if (!ctx) return;
    const line1 = document.getElementById('cam-hud-line1');
    const line2 = document.getElementById('cam-hud-line2');
    const line3 = document.getElementById('cam-hud-line3');
    const siteLabel = ctx.siteInfo?.name || ctx.siteInfo?.shortName || ctx.siteInfo?.id || 'Work Site';
    if (line1) line1.innerText = `📍 ${siteLabel}  •  ${ctx.task?.title || 'Task Photo'}`;
    if (line2) line2.innerText = `🕒 ${this.formatIstStampParts(new Date())}  •  👤 ${ctx.employeeName}`;
    if (line3) {
      if (this.userCoords && Number.isFinite(this.userCoords.lat) && Number.isFinite(this.userCoords.lng)) {
        const accPart = this.userCoords.acc ? ` (±${this.userCoords.acc}m)` : '';
        line3.innerText = `🌐 GPS: ${this.userCoords.lat.toFixed(6)}, ${this.userCoords.lng.toFixed(6)}${accPart}`;
      } else {
        line3.innerText = '🌐 GPS: Acquiring high-accuracy coordinates...';
      }
    }
  }

  async openTaskCameraModal() {
    const task = this.cachedMyTasks.find(t => t.id === this.activeEmpTaskId) || null;
    const siteInfo = this.resolveTaskSiteInfo(task);
    const employeeName = this.currentEmployee?.name || this.currentEmployee?.phone || 'Staff';
    this._camTaskContext = { task, siteInfo, employeeName };

    const overlay = document.getElementById('modal-camera-capture');
    const siteTop = document.getElementById('cam-topbar-site');
    const taskTop = document.getElementById('cam-topbar-task');
    const torchBtn = document.getElementById('btn-cam-torch');
    const errBox = document.getElementById('cam-error-box');
    const shutter = document.getElementById('btn-cam-shutter');
    const flashFx = document.getElementById('cam-flash-fx');
    if (siteTop) siteTop.innerText = `📍 ${siteInfo.shortName || siteInfo.name || siteInfo.id}`;
    if (taskTop) taskTop.innerText = task?.title || 'Live Task Photo Proof';
    if (torchBtn) {
      torchBtn.style.display = 'none';
      torchBtn.classList.remove('active');
    }
    this._camTorchOn = false;
    if (flashFx) flashFx.classList.remove('active');
    this.applyCameraFrameMode(this._camFrameMode || 'auto');
    if (errBox) errBox.style.display = 'none';
    if (shutter) shutter.disabled = true;
    if (overlay) overlay.style.display = 'flex';

    this.refreshLocation();
    if (navigator.geolocation && typeof navigator.geolocation.watchPosition === 'function') {
      try {
        if (this._camGpsWatchId != null) {
          navigator.geolocation.clearWatch(this._camGpsWatchId);
        }
        this._camGpsWatchId = navigator.geolocation.watchPosition(
          pos => {
            this.userCoords = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              acc: Math.round(pos.coords.accuracy || 0)
            };
            this.refreshCameraHud();
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
        );
      } catch {}
    }

    this.refreshCameraHud();
    if (this._camHudTimer) clearInterval(this._camHudTimer);
    this._camHudTimer = setInterval(() => this.refreshCameraHud(), 1000);
    this.startCameraSensorListeners();
    await this.startCameraStream();
  }

  async startCameraStream() {
    this.stopCameraStreamTracks();
    const video = document.getElementById('cam-live-video');
    const errBox = document.getElementById('cam-error-box');
    const errText = document.getElementById('cam-error-text');
    const shutter = document.getElementById('btn-cam-shutter');
    const torchBtn = document.getElementById('btn-cam-torch');
    if (errBox) errBox.style.display = 'none';
    if (shutter) shutter.disabled = true;

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      if (errText) errText.innerText = 'Built-in live camera is unavailable in this WebView/browser context.';
      if (errBox) errBox.style.display = 'block';
      return;
    }

    const constraintsList = [
      { video: { facingMode: { exact: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } }, audio: false },
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false },
      { video: true, audio: false }
    ];

    let stream = null;
    let lastErr = null;
    for (const c of constraintsList) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(c);
        if (stream) break;
      } catch (e) {
        lastErr = e;
        if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') break;
      }
    }

    if (!stream) {
      const msg = (lastErr?.name === 'NotAllowedError' || lastErr?.name === 'PermissionDeniedError')
        ? 'Camera permission denied. Please allow Camera access for Smart Attendance in Android Settings and tap Retry.'
        : `Could not open rear camera (${lastErr?.message || 'hardware busy'}). Close other camera apps and tap Retry.`;
      this.logDiag('warn', 'CAM_OPEN', msg);
      if (errText) errText.innerText = msg;
      if (errBox) errBox.style.display = 'block';
      return;
    }

    this._camStream = stream;
    if (video) {
      video.srcObject = stream;
      try { await video.play(); } catch {}
      if (shutter) shutter.disabled = false;
    }

    try {
      const track = stream.getVideoTracks()[0];
      const caps = track && typeof track.getCapabilities === 'function' ? track.getCapabilities() : null;
      if (caps && caps.torch && torchBtn) {
        torchBtn.style.display = 'inline-flex';
      }
    } catch {}
  }

  async toggleCameraTorch() {
    if (!this._camStream) return;
    const track = this._camStream.getVideoTracks()[0];
    if (!track || typeof track.applyConstraints !== 'function') return;
    const next = !this._camTorchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      this._camTorchOn = next;
      const torchBtn = document.getElementById('btn-cam-torch');
      if (torchBtn) {
        torchBtn.classList.toggle('active', next);
        torchBtn.innerText = next ? '🔦 Flash ON' : '🔦 Flash';
      }
    } catch (e) {
      this.logDiag('warn', 'CAM_TORCH', e?.message || 'Torch unsupported');
    }
  }

  stopCameraStreamTracks() {
    if (this._camStream) {
      try {
        for (const t of this._camStream.getTracks()) {
          t.stop();
        }
      } catch {}
      this._camStream = null;
    }
    const video = document.getElementById('cam-live-video');
    if (video) {
      try { video.srcObject = null; } catch {}
    }
  }

  closeTaskCameraModal() {
    this.stopCameraSensorListeners();
    this.stopCameraStreamTracks();
    if (this._camHudTimer) {
      clearInterval(this._camHudTimer);
      this._camHudTimer = null;
    }
    if (this._camGpsWatchId != null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(this._camGpsWatchId); } catch {}
      this._camGpsWatchId = null;
    }
    this._camTorchOn = false;
    this._camTaskContext = null;
    this._camFrameMode = 'auto';
    this._camSensorUiDeg = 0;
    const overlay = document.getElementById('modal-camera-capture');
    if (overlay) {
      overlay.classList.remove('sensor-rot-0', 'sensor-rot-90', 'sensor-rot--90');
      overlay.style.display = 'none';
    }
  }

  getScreenOrientationAngle() {
    try {
      if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
        return window.screen.orientation.angle;
      }
      if (typeof window.orientation === 'number') return window.orientation;
    } catch {}
    return 0;
  }

  startCameraSensorListeners() {
    this.stopCameraSensorListeners();
    this._camGravity = null;
    this._camMotionSeen = false;
    this._camSensorUiDeg = 0;
    this.updateCameraSensorUi();

    this._onCamDeviceMotion = ev => {
      const g = ev?.accelerationIncludingGravity;
      if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) return;
      this._camMotionSeen = true;
      const alpha = 0.28;
      if (!this._camGravity) {
        this._camGravity = { x: g.x, y: g.y, z: Number(g.z) || 0 };
      } else {
        this._camGravity.x += alpha * (g.x - this._camGravity.x);
        this._camGravity.y += alpha * (g.y - this._camGravity.y);
        this._camGravity.z += alpha * ((Number(g.z) || 0) - this._camGravity.z);
      }
      this.applyCameraGravityVector(this._camGravity.x, this._camGravity.y, this._camGravity.z);
    };

    this._onCamDeviceOrientation = ev => {
      if (this._camMotionSeen) return;
      if (!Number.isFinite(ev?.beta) || !Number.isFinite(ev?.gamma)) return;
      const betaRad = (ev.beta * Math.PI) / 180;
      const gammaRad = (ev.gamma * Math.PI) / 180;
      const gx = -9.8 * Math.sin(gammaRad);
      const gy = 9.8 * Math.sin(betaRad) * Math.cos(gammaRad);
      const gz = 9.8 * Math.cos(betaRad) * Math.cos(gammaRad);
      this.applyCameraGravityVector(gx, gy, gz);
    };

    this._onCamScreenOrient = () => this.updateCameraSensorUi();

    window.addEventListener('devicemotion', this._onCamDeviceMotion, { passive: true });
    window.addEventListener('deviceorientation', this._onCamDeviceOrientation, { passive: true });
    window.addEventListener('orientationchange', this._onCamScreenOrient, { passive: true });
    if (window.screen?.orientation?.addEventListener) {
      window.screen.orientation.addEventListener('change', this._onCamScreenOrient);
    }
  }

  stopCameraSensorListeners() {
    if (this._onCamDeviceMotion) {
      window.removeEventListener('devicemotion', this._onCamDeviceMotion);
      this._onCamDeviceMotion = null;
    }
    if (this._onCamDeviceOrientation) {
      window.removeEventListener('deviceorientation', this._onCamDeviceOrientation);
      this._onCamDeviceOrientation = null;
    }
    if (this._onCamScreenOrient) {
      window.removeEventListener('orientationchange', this._onCamScreenOrient);
      if (window.screen?.orientation?.removeEventListener) {
        window.screen.orientation.removeEventListener('change', this._onCamScreenOrient);
      }
      this._onCamScreenOrient = null;
    }
  }

  applyCameraGravityVector(gx, gy, gz) {
    const screenAngle = ((this.getScreenOrientationAngle() % 360) + 360) % 360;
    if (screenAngle === 90 || screenAngle === 270) {
      if (this._camSensorUiDeg !== 0) {
        this._camSensorUiDeg = 0;
        this.updateCameraSensorUi();
      }
      return;
    }
    if (Math.abs(gz) > 8.2) return;

    const absX = Math.abs(gx);
    const absY = Math.abs(gy);
    let next = this._camSensorUiDeg;
    if (absX > 5.8 && absX > absY * 1.35) {
      next = gx > 0 ? 90 : -90;
    } else if (absY > 5.8 && absY > absX * 1.35) {
      next = 0;
    }
    if (next !== this._camSensorUiDeg) {
      this._camSensorUiDeg = next;
      this.updateCameraSensorUi();
    }
  }

  updateCameraSensorUi() {
    const overlay = document.getElementById('modal-camera-capture');
    const btn = document.getElementById('btn-cam-frame');
    const deg = this._camFrameMode === 'auto' ? (this._camSensorUiDeg || 0) : 0;
    if (overlay) {
      overlay.classList.remove('sensor-rot-0', 'sensor-rot-90', 'sensor-rot--90');
      overlay.classList.add(deg === 90 ? 'sensor-rot-90' : (deg === -90 ? 'sensor-rot--90' : 'sensor-rot-0'));
    }
    if (btn && this._camFrameMode === 'auto') {
      const screenAngle = ((this.getScreenOrientationAngle() % 360) + 360) % 360;
      const isHoriz = deg !== 0 || screenAngle === 90 || screenAngle === 270;
      btn.innerText = isHoriz ? '🖼️ Horizontal (Sensor)' : '📱 Vertical (Sensor)';
      btn.classList.toggle('active', deg !== 0);
    }
  }

  drawTimestampOverlayOnCanvas(ctx, w, h, stamp) {
    const padX = Math.max(14, Math.round(w * 0.022));
    const fontSize = Math.max(16, Math.round(Math.min(w, h) * 0.028));
    const lineH = Math.round(fontSize * 1.42);
    const barPadY = Math.round(fontSize * 0.75);
    const barHeight = barPadY * 2 + lineH * 3;
    const barTop = h - barHeight;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, barTop, w, barHeight);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.fillRect(0, barTop, w, Math.max(3, Math.round(fontSize * 0.14)));

    const maxTextW = w - padX * 2;
    ctx.textBaseline = 'top';
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillStyle = '#38BDF8';
    ctx.fillText(`📍 ${stamp.siteLine}`, padX, barTop + barPadY, maxTextW);

    ctx.font = `600 ${Math.round(fontSize * 0.92)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(`🕒 ${stamp.timeLine}`, padX, barTop + barPadY + lineH, maxTextW);

    ctx.fillStyle = stamp.hasGps ? '#A7F3D0' : '#FDE68A';
    ctx.fillText(`🌐 ${stamp.gpsLine}`, padX, barTop + barPadY + lineH * 2, maxTextW);

    const wmText = 'Stitch Waste • Live Verified';
    const wmFont = Math.max(12, Math.round(fontSize * 0.72));
    ctx.font = `600 ${wmFont}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const wmW = Math.min(w - padX * 2, ctx.measureText(wmText).width + 16);
    const wmH = wmFont + 10;
    const wmX = w - wmW - padX;
    const wmY = padX;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.fillRect(wmX, wmY, wmW, wmH);
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(wmText, wmX + 8, wmY + 5, wmW - 16);
    ctx.restore();
  }

  applyCameraFrameMode(mode = 'auto') {
    const valid = ['auto', 'landscape', 'portrait'].includes(mode) ? mode : 'auto';
    this._camFrameMode = valid;
    const box = document.getElementById('cam-frame-box');
    const btn = document.getElementById('btn-cam-frame');
    if (box) {
      box.classList.remove('frame-auto', 'frame-landscape', 'frame-portrait');
      box.classList.add(`frame-${valid}`);
    }
    if (btn) {
      if (valid === 'landscape') {
        btn.innerText = '🖼️ Locked Horizontal';
        btn.classList.add('active');
      } else if (valid === 'portrait') {
        btn.innerText = '📱 Locked Vertical';
        btn.classList.add('active');
      }
    }
    this.updateCameraSensorUi();
  }

  cycleCameraFrameMode() {
    const order = ['auto', 'landscape', 'portrait'];
    const idx = order.indexOf(this._camFrameMode || 'auto');
    const next = order[(idx + 1) % order.length];
    this.applyCameraFrameMode(next);
  }

  triggerCameraShutterFlash() {
    const fx = document.getElementById('cam-flash-fx');
    if (!fx) return;
    fx.classList.remove('active');
    void fx.offsetWidth;
    fx.classList.add('active');
  }

  captureTimestampedPhoto() {
    const video = document.getElementById('cam-live-video');
    const shutter = document.getElementById('btn-cam-shutter');
    const errBox = document.getElementById('cam-error-box');
    const errText = document.getElementById('cam-error-text');
    if (!video || !video.videoWidth || !video.videoHeight) {
      if (errText) errText.innerText = 'Camera preview is still warming up. Wait a moment and tap capture again.';
      if (errBox) errBox.style.display = 'block';
      return;
    }

    if (shutter) shutter.disabled = true;
    try {
      const ctxInfo = this._camTaskContext || {
        task: this.cachedMyTasks.find(t => t.id === this.activeEmpTaskId),
        siteInfo: this.resolveTaskSiteInfo(null),
        employeeName: this.currentEmployee?.name || 'Staff'
      };

      const srcW = video.videoWidth;
      const srcH = video.videoHeight;
      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;
      const mode = this._camFrameMode || 'auto';
      const targetAspect = mode === 'landscape' ? (4 / 3) : (mode === 'portrait' ? (3 / 4) : null);
      if (targetAspect) {
        const srcAspect = srcW / srcH;
        if (srcAspect > targetAspect) {
          sw = Math.round(srcH * targetAspect);
          sx = Math.round((srcW - sw) / 2);
        } else if (srcAspect < targetAspect) {
          sh = Math.round(srcW / targetAspect);
          sy = Math.round((srcH - sh) / 2);
        }
      }

      const maxDim = 1440;
      let w = sw;
      let h = sh;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }

      const screenAngle = ((this.getScreenOrientationAngle() % 360) + 360) % 360;
      const sensorUiDeg = (mode === 'auto' && screenAngle !== 90 && screenAngle !== 270) ? (this._camSensorUiDeg || 0) : 0;
      const outW = sensorUiDeg !== 0 ? h : w;
      const outH = sensorUiDeg !== 0 ? w : h;

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (sensorUiDeg !== 0) {
        ctx.save();
        ctx.translate(outW / 2, outH / 2);
        ctx.rotate((-sensorUiDeg * Math.PI) / 180);
        ctx.drawImage(video, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
        ctx.restore();
      } else {
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
      }

      const now = new Date();
      const istStamp = this.formatIstStampParts(now);
      const siteLabel = ctxInfo.siteInfo?.name || ctxInfo.siteInfo?.shortName || ctxInfo.siteInfo?.id || 'Work Site';
      const coords = this.userCoords;
      const hasGps = Boolean(coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng));
      const accStr = hasGps && coords.acc ? ` (±${coords.acc}m)` : '';
      const gpsLine = hasGps
        ? `GPS: ${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}${accStr}`
        : 'GPS: Signal unavailable at capture';

      this.drawTimestampOverlayOnCanvas(ctx, outW, outH, {
        siteLine: `${siteLabel} • ${ctxInfo.task?.title || 'Task Proof'}`,
        timeLine: `${istStamp} • ${ctxInfo.employeeName}`,
        gpsLine,
        hasGps
      });

      let compressed = canvas.toDataURL('image/jpeg', 0.82);
      if (compressed.length > 2100000) {
        compressed = canvas.toDataURL('image/jpeg', 0.68);
      }

      this.pendingTaskPhotoBase64 = compressed;
      this.pendingTaskPhotoMeta = {
        capturedAt: now.toISOString(),
        lat: hasGps ? coords.lat : null,
        lng: hasGps ? coords.lng : null,
        accuracyMeters: hasGps ? (coords.acc ?? null) : null,
        siteId: ctxInfo.siteInfo?.id || 'SW_Office',
        siteName: siteLabel,
        source: 'in_app_camera',
        orientation: outW >= outH ? 'horizontal' : 'vertical'
      };

      const prevImg = document.getElementById('emp-upd-photo-preview');
      const prevWrap = document.getElementById('emp-upd-photo-preview-wrap');
      const metaEl = document.getElementById('emp-upd-photo-meta');
      if (prevImg) prevImg.src = compressed;
      if (metaEl) metaEl.innerText = `📍 ${siteLabel} • 🕒 ${istStamp} • 🌐 ${gpsLine}`;
      if (prevWrap) prevWrap.style.display = 'block';
      const errUpd = document.getElementById('emp-upd-error');
      if (errUpd) errUpd.style.display = 'none';

      this.triggerCameraShutterFlash();
      setTimeout(() => this.closeTaskCameraModal(), 160);
    } catch (e) {
      this.logDiag('error', 'PHOTO_CAPTURE', e?.message || 'Canvas capture failed');
      if (errText) errText.innerText = `Capture failed: ${e?.message || 'Unknown error'}`;
      if (errBox) errBox.style.display = 'block';
      if (shutter) shutter.disabled = false;
    }
  }

  setTaskUploadProgress(pct, labelText = '📤 Uploading...', subText = '') {
    const wrap = document.getElementById('emp-upd-upload-progress');
    const bar = document.getElementById('emp-upd-upload-bar');
    const pctEl = document.getElementById('emp-upd-upload-pct');
    const labelEl = document.getElementById('emp-upd-upload-label');
    const subEl = document.getElementById('emp-upd-upload-bytes');
    const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    if (wrap) wrap.style.display = 'block';
    if (bar) bar.style.width = `${clamped}%`;
    if (pctEl) pctEl.innerText = `${clamped}%`;
    if (labelEl) labelEl.innerText = labelText;
    if (subEl) subEl.innerText = subText;
  }

  resetTaskUploadProgress() {
    const wrap = document.getElementById('emp-upd-upload-progress');
    const bar = document.getElementById('emp-upd-upload-bar');
    const pctEl = document.getElementById('emp-upd-upload-pct');
    const btn = document.getElementById('btn-emp-submit-task');
    if (wrap) wrap.style.display = 'none';
    if (bar) bar.style.width = '0%';
    if (pctEl) pctEl.innerText = '0%';
    if (btn) btn.innerText = '💾 Save Task Update';
  }

  postJsonWithUploadProgress(path, payloadObj, onProgress = null, timeoutMs = 30000) {
    const body = JSON.stringify(payloadObj);
    const sendXhr = (baseUrl, tMs) => new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${baseUrl}${path}`, true);
      xhr.timeout = tMs;
      const headers = this.getAuthHeaders({ 'Content-Type': 'application/json' });
      for (const [k, v] of Object.entries(headers)) {
        if (v !== undefined && v !== null) xhr.setRequestHeader(k, String(v));
      }
      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = ev => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
            onProgress({ pct, loaded: ev.loaded, total: ev.total, phase: ev.loaded >= ev.total ? 'processing' : 'uploading' });
          }
        };
        xhr.upload.onload = () => {
          onProgress({ pct: 99, loaded: body.length, total: body.length, phase: 'processing' });
        };
      }
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText || '{}'); } catch {}
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data });
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.ontimeout = () => reject(new Error('Upload timed out'));
      xhr.send(body);
    });

    return sendXhr(this.apiBase, timeoutMs).catch(async firstErr => {
      const altBase = this.apiBase === PRIMARY_API ? LOCAL_API : PRIMARY_API;
      try {
        const altRes = await sendXhr(altBase, Math.min(timeoutMs, 15000));
        if (altRes) this.apiBase = altBase;
        return altRes;
      } catch {
        throw firstErr;
      }
    });
  }

  async submitEmployeeTaskUpdate() {
    if (!this.activeEmpTaskId) return;
    const task = this.cachedMyTasks.find(t => t.id === this.activeEmpTaskId);
    const status = document.getElementById('emp-upd-status').value;
    const note = (document.getElementById('emp-upd-note').value || '').trim();
    const errBox = document.getElementById('emp-upd-error');
    const btn = document.getElementById('btn-emp-submit-task');

    errBox.style.display = 'none';
    this.resetTaskUploadProgress();
    if (status === 'completed' && task?.requireNote && !note) {
      errBox.innerText = '⚠️ Please enter a completion note before marking this task Done.';
      errBox.style.display = 'block';
      return;
    }
    if (status === 'completed' && task?.requireImage && !this.pendingTaskPhotoBase64 && !task?.completionImage) {
      errBox.innerText = '⚠️ Photo proof is required before marking this task Done.';
      errBox.style.display = 'block';
      return;
    }
    if (status === 'completed' && task?.requireGpsOnSite && !this.userCoords) {
      errBox.innerText = '⚠️ High-accuracy GPS fix is still acquiring. Tap Refresh GPS and retry.';
      errBox.style.display = 'block';
      return;
    }

    const payload = {
      clientEventId: 'TSK_EVT_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      clientUpdatedAt: new Date().toISOString(),
      offlineSync: false,
      status,
      note
    };
    if (this.pendingTaskPhotoBase64) {
      payload.imageBase64 = this.pendingTaskPhotoBase64;
      if (this.pendingTaskPhotoMeta) {
        payload.captureMeta = this.pendingTaskPhotoMeta;
      }
    }
    if (this.userCoords) {
      payload.lat = this.userCoords.lat;
      payload.lng = this.userCoords.lng;
    }

    // Validate on-site GPS locally before allowing offline queueing
    if (status === 'completed' && task?.requireGpsOnSite) {
      const siteKey = (task.siteId && task.siteId !== 'EMP_ASSIGNED')
        ? task.siteId
        : (this.currentEmployee?.assignedSite || 'SW_Office');
      const site = SITES[siteKey];
      if (site && this.userCoords) {
        const dist = this.calculateDistance(this.userCoords.lat, this.userCoords.lng, site.lat, site.lng);
        const radius = site.radiusMeters || 150;
        if (dist > radius) {
          errBox.innerText = `⚠️ You are ${dist}m away from ${site.shortName || site.name}. Must be within ${radius}m to complete.`;
          errBox.style.display = 'block';
          return;
        }
      }
    }

    const hasPhoto = Boolean(payload.imageBase64);
    const uploadedPhotoShare = hasPhoto ? {
      imageBase64: payload.imageBase64,
      siteName: payload.captureMeta?.siteName || (this.resolveTaskSiteInfo(task)?.name || 'Work Site'),
      taskTitle: task?.title || 'Task Photo',
      employeeName: this.currentEmployee?.name || 'Staff',
      istStamp: this.formatIstStampParts(new Date(payload.captureMeta?.capturedAt || Date.now())),
      gpsLine: Number.isFinite(payload.captureMeta?.lat) && Number.isFinite(payload.captureMeta?.lng)
        ? `🌐 GPS: ${payload.captureMeta.lat.toFixed(6)}, ${payload.captureMeta.lng.toFixed(6)}`
        : '',
      note
    } : null;
    const timeoutMs = hasPhoto ? 35000 : 10000;
    btn.disabled = true;
    btn.innerText = hasPhoto ? '📤 Uploading 0%...' : '💾 Saving...';
    if (hasPhoto) {
      this.setTaskUploadProgress(2, '📤 Uploading stamped photo...', 'Connecting to server...');
    }

    try {
      const res = await this.postJsonWithUploadProgress(
        `/api/tasks/${encodeURIComponent(this.activeEmpTaskId)}/update`,
        payload,
        ({ pct, loaded, total, phase }) => {
          const kbLoaded = Math.round(loaded / 1024);
          const kbTotal = Math.max(1, Math.round(total / 1024));
          if (phase === 'processing') {
            btn.innerText = '⚙️ Saving (99%)...';
            this.setTaskUploadProgress(99, '⚙️ Organizing & saving on server...', `${kbTotal} KB uploaded`);
          } else {
            btn.innerText = `📤 Uploading ${pct}%...`;
            this.setTaskUploadProgress(pct, hasPhoto ? '📤 Uploading stamped photo...' : '📤 Sending update...', `${kbLoaded} KB / ${kbTotal} KB`);
          }
        },
        timeoutMs
      );
      const data = res.data || {};
      if (res.ok && data.success) {
        if (hasPhoto) {
          this.setTaskUploadProgress(100, '✅ Photo uploaded & saved!', '100% complete');
          await new Promise(r => setTimeout(r, 260));
        }
        this.resetTaskUploadProgress();
        this.closeEmployeeTaskModal();
        await this.loadMyTasks();
        if (uploadedPhotoShare) {
          this.openWaSharePrompt(uploadedPhotoShare);
        }
      } else {
        this.resetTaskUploadProgress();
        errBox.innerText = data.error || 'Could not update task.';
        errBox.style.display = 'block';
      }
    } catch {
      this.resetTaskUploadProgress();
      // Queue task update offline cleanly and apply optimistically
      let q = [];
      try { q = JSON.parse(localStorage.getItem('app_pending_task_updates') || '[]'); } catch {}
      q.push({ ...payload, offlineSync: true, taskId: this.activeEmpTaskId });
      localStorage.setItem('app_pending_task_updates', JSON.stringify(q));

      this.tasksOfflineMode = true;
      this.applyOfflineQueueOverlays();
      this.saveCachedTasks();
      this.applyTaskBadgesFromList();
      this.renderEmployeeTasksList();
      this.updateSyncBanner();
      this.closeEmployeeTaskModal();
      if (uploadedPhotoShare) {
        this.openWaSharePrompt(uploadedPhotoShare);
      } else {
        alert('📴 Server offline: Task update saved on phone and will auto-sync when connection returns.');
      }
    } finally {
      btn.disabled = false;
      btn.innerText = '💾 Save Task Update';
    }
  }

  openWaSharePrompt(shareInfo) {
    if (!shareInfo?.imageBase64) return;
    const captionLines = [
      `📍 *${shareInfo.siteName}*`,
      `📋 *${shareInfo.taskTitle}*`,
      `👤 ${shareInfo.employeeName}`,
      `🕒 ${shareInfo.istStamp}`
    ];
    if (shareInfo.gpsLine) captionLines.push(shareInfo.gpsLine);
    if (shareInfo.note) captionLines.push(`📝 ${shareInfo.note}`);
    const caption = captionLines.join('\n');
    const cleanName = `${shareInfo.siteName}_${shareInfo.taskTitle}`
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 48);
    this._pendingWaShare = {
      imageBase64: shareInfo.imageBase64,
      caption,
      fileName: `${cleanName || 'task_photo'}.jpg`
    };
    const imgEl = document.getElementById('wa-share-preview-img');
    const capEl = document.getElementById('wa-share-caption-box');
    const noteEl = document.getElementById('wa-share-status-note');
    if (imgEl) imgEl.src = shareInfo.imageBase64;
    if (capEl) capEl.innerText = caption;
    if (noteEl) {
      noteEl.style.display = 'none';
      noteEl.innerText = '';
    }
    const modal = document.getElementById('modal-wa-share-prompt');
    if (modal) modal.style.display = 'flex';
  }

  closeWaSharePrompt() {
    this._pendingWaShare = null;
    const imgEl = document.getElementById('wa-share-preview-img');
    if (imgEl) imgEl.removeAttribute('src');
    const modal = document.getElementById('modal-wa-share-prompt');
    if (modal) modal.style.display = 'none';
  }

  async shareLastPhotoToWhatsApp() {
    const item = this._pendingWaShare;
    if (!item?.imageBase64) {
      this.closeWaSharePrompt();
      return;
    }
    const noteEl = document.getElementById('wa-share-status-note');
    const btn = document.getElementById('btn-wa-share-open');
    if (btn) btn.disabled = true;

    try {
      const branding = window.Capacitor?.Plugins?.AppBranding;
      if (branding && typeof branding.shareImageToWhatsApp === 'function') {
        try {
          await branding.shareImageToWhatsApp({
            imageBase64: item.imageBase64,
            caption: item.caption,
            fileName: item.fileName
          });
          this.closeWaSharePrompt();
          return;
        } catch (nativeErr) {
          this.logDiag('warn', 'WA_NATIVE_SHARE', nativeErr?.message || 'Native WhatsApp share unavailable');
        }
      }

      try {
        const res = await fetch(item.imageBase64);
        const blob = await res.blob();
        const file = new File([blob], item.fileName, { type: 'image/jpeg' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], text: item.caption, title: item.fileName });
          this.closeWaSharePrompt();
          return;
        }
      } catch (webShareErr) {
        if (webShareErr?.name === 'AbortError') return;
      }

      try { await navigator.clipboard?.writeText(item.caption); } catch {}
      try {
        const a = document.createElement('a');
        a.href = item.imageBase64;
        a.download = item.fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch {}

      const waUrl = `https://wa.me/?text=${encodeURIComponent(item.caption)}`;
      window.open(waUrl, '_blank') || (window.location.href = waUrl);
      if (noteEl) {
        noteEl.innerText = 'WhatsApp opened & photo saved to device Downloads. Attach the downloaded photo (or install v1.1.5 APK for 1-tap auto-attach).';
        noteEl.style.display = 'block';
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // --- ADMIN MODALS: EMPLOYEES & CHANGE PIN ---
  openChangePinModal() {
    document.getElementById('pin-current').value = '';
    document.getElementById('pin-new').value = '';
    document.getElementById('pin-confirm').value = '';
    document.getElementById('change-pin-error').style.display = 'none';
    document.getElementById('modal-change-pin').style.display = 'flex';
  }

  closeChangePinModal() {
    document.getElementById('modal-change-pin').style.display = 'none';
  }

  async submitChangePin() {
    const currentPin = (document.getElementById('pin-current').value || '').trim();
    const newPin = (document.getElementById('pin-new').value || '').trim();
    const confirmPin = (document.getElementById('pin-confirm').value || '').trim();
    const errBox = document.getElementById('change-pin-error');
    const btn = document.getElementById('btn-save-pin');

    errBox.style.display = 'none';
    if (!currentPin || newPin.length < 4) {
      errBox.innerText = '⚠️ Enter current PIN and a new PIN of at least 4 characters.';
      errBox.style.display = 'block';
      return;
    }
    if (newPin !== confirmPin) {
      errBox.innerText = '⚠️ New PIN and confirmation PIN do not match.';
      errBox.style.display = 'block';
      return;
    }

    btn.disabled = true;
    try {
      const res = await fetch(`${this.apiBase}/api/admin/change-pin`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ currentPin, newPin })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        alert('✅ Admin PIN changed successfully!');
        this.closeChangePinModal();
      } else {
        errBox.innerText = data.error || 'Failed to update PIN.';
        errBox.style.display = 'block';
      }
    } catch {
      errBox.innerText = '⚠️ Server connection error while updating PIN.';
      errBox.style.display = 'block';
    } finally {
      btn.disabled = false;
    }
  }

  openAddEmployeeModal() {
    this.populateSiteDropdowns();
    document.getElementById('add-emp-name').value = '';
    document.getElementById('add-emp-phone').value = '';
    document.getElementById('add-emp-company').value = 'sw';
    document.getElementById('add-emp-start').value = '09:00';
    document.getElementById('add-emp-end').value = '18:00';
    document.getElementById('add-emp-site').value = 'SW_Office';
    document.getElementById('add-emp-error').style.display = 'none';
    document.getElementById('modal-add-employee').style.display = 'flex';
  }

  closeAddEmployeeModal() {
    document.getElementById('modal-add-employee').style.display = 'none';
  }

  async saveNewEmployee() {
    const name = (document.getElementById('add-emp-name').value || '').trim();
    const phone = (document.getElementById('add-emp-phone').value || '').replace(/\D/g, '').slice(-10);
    const company = document.getElementById('add-emp-company').value;
    const shiftStart = (document.getElementById('add-emp-start').value || '09:00').trim();
    const shiftEnd = (document.getElementById('add-emp-end').value || '18:00').trim();
    const assignedSite = document.getElementById('add-emp-site').value;
    const errBox = document.getElementById('add-emp-error');

    errBox.style.display = 'none';
    if (!name) {
      errBox.innerText = '⚠️ Please enter employee full name.';
      errBox.style.display = 'block';
      return;
    }
    if (!phone || phone.length < 10) {
      errBox.innerText = '⚠️ Please enter a valid 10-digit mobile number.';
      errBox.style.display = 'block';
      return;
    }

    try {
      const res = await fetch(`${this.apiBase}/api/admin/employees`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name, phone, company, shiftStart, shiftEnd, assignedSite, active: true })
      });
      if (res.ok) {
        alert(`✅ Employee ${name} (+91 ${phone}) saved!`);
        this.closeAddEmployeeModal();
        this.loadAdminDashboardRoster();
      } else {
        const data = await res.json();
        errBox.innerText = data.error || 'Failed to save employee.';
        errBox.style.display = 'block';
      }
    } catch {
      errBox.innerText = '⚠️ Server connection error while saving employee.';
      errBox.style.display = 'block';
    }
  }

  async unlinkAdminDevice(phone) {
    if (!confirm(`Unlink hardware device for +91 ${phone}? They will need to log in again.`)) return;
    try {
      const res = await fetch(`${this.apiBase}/api/admin/reset-device`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ phone })
      });
      if (res.ok) {
        alert(`✅ Device unlinked for +91 ${phone}.`);
        this.loadAdminDashboardRoster();
      } else {
        alert('Failed to unlink device.');
      }
    } catch {
      alert('Error unlinking device.');
    }
  }

  async deleteAdminEmployee(phone) {
    const emp = this.cachedRoster.find(e => e.phone === phone);
    const name = emp ? emp.name : phone;
    if (!confirm(`⚠️ DELETE ${name} (+91 ${phone}) from the roster?`)) return;
    try {
      const res = await fetch(`${this.apiBase}/api/admin/delete-employee`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ phone })
      });
      if (res.ok) {
        alert(`🗑️ Employee ${name} removed.`);
        this.loadAdminDashboardRoster();
      } else {
        alert('Failed to delete employee.');
      }
    } catch {
      alert('Error deleting employee.');
    }
  }

  // --- LIVE CLOCK & GPS ---
  initClock() {
    const updateTime = () => {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('en-GB', { hour12: false });
      const dateStr = now.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
      const clockEl = document.getElementById('dash-live-clock');
      const dateEl = document.getElementById('dash-live-date');
      if (clockEl) clockEl.innerText = timeStr;
      if (dateEl) dateEl.innerText = dateStr;
    };
    setInterval(updateTime, 1000);
    updateTime();
  }

  refreshLocation() {
    const badge = document.getElementById('geofence-badge');
    const desc = document.getElementById('geo-distance');
    if (badge) {
      badge.className = 'geofence-badge badge-warning';
      badge.innerText = '⏳ ACQUIRING GPS FIX';
    }
    if (desc) desc.innerText = 'लोकेशन मिल रही है… / Finding your GPS location…';

    if (!navigator.geolocation) {
      if (badge) {
        badge.className = 'geofence-badge badge-danger';
        badge.innerText = '❌ GPS UNAVAILABLE';
      }
      return;
    }

    const onSuccess = pos => {
      this.userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
      this.evaluateGeofence();
      if (this.activeEmpTaskId) {
        const t = this.cachedMyTasks.find(x => x.id === this.activeEmpTaskId);
        if (t) this.updateModalTaskGpsPreview(t);
      }
    };

    const onFailure = (err) => {
      const code = Number(err?.code || 0);
      if (code === 1) {
        if (badge) {
          badge.className = 'geofence-badge badge-danger';
          badge.innerText = '❌ GPS PERMISSION DENIED';
        }
        if (desc) desc.innerText = 'Location permission denied. Enable Precise Location in App Settings.';
      } else if (code === 2) {
        if (badge) {
          badge.className = 'geofence-badge badge-danger';
          badge.innerText = '❌ GPS TURNED OFF';
        }
        if (desc) desc.innerText = 'Phone Location (GPS) is off. Turn on Location and tap Refresh.';
      } else {
        if (badge) {
          badge.className = 'geofence-badge badge-warning';
          badge.innerText = '⚠️ GPS SIGNAL WEAK';
        }
        if (desc) desc.innerText = 'GPS timed out indoors. Step near a window or open area and tap Refresh.';
      }
      this.isInsideGeofence = false;
      this.updateButtonStates();
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      err => {
        if (Number(err?.code || 0) === 3) {
          if (desc) desc.innerText = 'GPS slow indoors — trying network location…';
          navigator.geolocation.getCurrentPosition(
            onSuccess,
            onFailure,
            { enableHighAccuracy: false, timeout: 8000, maximumAge: 15000 }
          );
          return;
        }
        onFailure(err);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );
  }

  evaluateGeofence() {
    const badge = document.getElementById('geofence-badge');
    const title = document.getElementById('geo-title');
    const desc = document.getElementById('geo-distance');
    if (!this.userCoords || !badge) return;

    let nearestSite = null;
    let minDistance = Infinity;
    for (const site of Object.values(SITES)) {
      const dist = this.calculateDistance(this.userCoords.lat, this.userCoords.lng, site.lat, site.lng);
      if (dist < minDistance) {
        minDistance = dist;
        nearestSite = site;
      }
    }

    this.activeSite = nearestSite;
    const allowedRadius = nearestSite ? nearestSite.radiusMeters : 150;
    this.isInsideGeofence = minDistance <= allowedRadius;
    const distStr = minDistance >= 1000 ? `${(minDistance / 1000).toFixed(2)} km` : `${minDistance}m`;
    const accStr = this.userCoords.acc ? `, GPS ±${this.userCoords.acc}m` : '';

    if (this.isInsideGeofence) {
      badge.className = 'geofence-badge badge-success';
      badge.innerText = '🟢 PLANT BOUNDARY VERIFIED';
      if (title) title.innerText = `Verified On-Site: ${nearestSite.shortName}`;
      if (desc) desc.innerText = `कार्यस्थल सीमा के भीतर (~${distStr} away, limit: ${allowedRadius}m${accStr}).`;
    } else {
      badge.className = 'geofence-badge badge-danger';
      badge.innerText = '🔴 OUTSIDE WORKPLACE AREA';
      if (title) title.innerText = `Outside: ${nearestSite ? nearestSite.shortName : 'Workplace'}`;
      if (desc) desc.innerText = `You are ${distStr} away from site (limit ${allowedRadius}m${accStr}).`;
    }
    this.updateButtonStates();
  }

  calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3;
    const toRad = deg => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  // --- SHIFT SYNC & DURATION ---
  async syncActiveShiftFromServer() {
    if (!this.currentEmployee) return;
    // Never overwrite local offline active shift while unsynced attendance events remain queued
    const pendingCount = this.getPendingAttendanceQueue().length;
    try {
      const params = new URLSearchParams({
        phone: this.currentEmployee.phone || '',
        name: this.currentEmployee.name || ''
      });
      const res = await fetch(`${this.apiBase}/api/attendance/status?${params.toString()}`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.todaySchedule) {
        this.todaySchedule = data.todaySchedule;
        this.renderDashboardHeader();
      }
      if (data.active && data.shift) {
        if (pendingCount > 0) return;
        const s = data.shift;
        const dStr = s.startDate || String(s.timestamp || '').slice(0, 10);
        const tStr = s.loginTime || String(s.timestamp || '').slice(11, 19) || '00:00:00';
        const ms = dStr ? Date.parse(`${dStr}T${tStr}+05:30`) : NaN;
        this.activeBreak = s.activeBreak || null;
        this.totalBreakMinutes = Number(s.totalBreakMinutes || 0);
        this.shiftTiming = s.shiftTiming || null;
        this.activeShift = {
          date: dStr || this.getISTParts().dateStr,
          loginTimestamp: isNaN(ms) ? Date.now() : ms,
          loginTimeStr: (s.loginTime || '').slice(0, 5) || '--:--',
          siteName: s.loginGeofence?.siteName || this.currentEmployee.assignedSite || 'Workplace',
          activeBreak: this.activeBreak,
          totalBreakMinutes: this.totalBreakMinutes,
          shiftTiming: this.shiftTiming
        };
        this.writeDurableKey('app_active_shift', this.activeShift);
        this.pendingPreviousShift = null;
        this.renderPendingPreviousShiftBanner();
        this.startDutyTimer();
      } else if (data.active === false && pendingCount === 0) {
        this.pendingPreviousShift = data.pendingPreviousShift || null;
        if (this.activeShift) this.stopDutyTimer();
        this.renderPendingPreviousShiftBanner();
      }
    } catch {}
  }

  renderPendingPreviousShiftBanner() {
    const el = document.getElementById('dash-pending-prev-banner');
    if (!el) return;
    const p = this.pendingPreviousShift;
    if (!p || !p.startDate || this.activeShift) {
      el.style.display = 'none';
      el.innerHTML = '';
      return;
    }
    let dateLabel = p.startDate;
    const parts = String(p.startDate).split('-');
    if (parts.length === 3) {
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      if (!isNaN(d.getTime())) {
        dateLabel = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      }
    }
    const timeLabel = p.loginTime ? String(p.loginTime).slice(0, 5) : '';
    const whenStr = timeLabel ? `${dateLabel} at ${timeLabel}` : dateLabel;
    el.innerHTML = `<strong>⚠️ Previous Shift Still Open</strong><br>Your shift from <strong>${this.escHtml(whenStr)}</strong> exceeded 18 hours without a punch-out, so it is waiting for Admin closure. Please ask your Admin to close it with your actual logout time.`;
    el.style.display = 'block';
  }

  restoreActiveShift() {
    const raw = localStorage.getItem('app_active_shift');
    if (!raw) return;
    try {
      const shift = JSON.parse(raw);
      const todayStr = this.getISTParts().dateStr;
      const ageHours = shift.loginTimestamp ? (Date.now() - shift.loginTimestamp) / 3600000 : 99;
      // Retain today's active shift or recent overnight shift (<18h); prior-day unclosed shifts stay open for Admin closure
      if (shift && (shift.date === todayStr || (ageHours >= 0 && ageHours < 18))) {
        this.activeShift = shift;
        this.activeBreak = shift.activeBreak || null;
        this.totalBreakMinutes = Number(shift.totalBreakMinutes || 0);
        this.shiftTiming = shift.shiftTiming || null;
        this.pendingPreviousShift = null;
        this.startDutyTimer();
      } else {
        this.removeDurableKey('app_active_shift');
        if (shift && shift.date && shift.date < todayStr) {
          this.pendingPreviousShift = { startDate: shift.date, loginTime: shift.loginTimeStr || '' };
        }
      }
    } catch {}
    this.renderPendingPreviousShiftBanner();
    this.updateButtonStates();
  }

  startDutyTimer() {
    if (this.dutyTimerInterval) clearInterval(this.dutyTimerInterval);
    const inactView = document.getElementById('duty-inactive-view');
    const actView = document.getElementById('duty-active-view');
    const dutyBadge = document.getElementById('dash-duty-badge');
    const loginMeta = document.getElementById('dash-login-meta');
    const timingRow = document.getElementById('dash-timing-row');

    if (inactView) inactView.style.display = 'none';
    if (actView) actView.style.display = 'block';
    this.pendingPreviousShift = null;
    this.renderPendingPreviousShiftBanner();
    if (dutyBadge) {
      if (this.activeBreak) {
        dutyBadge.className = 'duty-status-badge on-break';
        dutyBadge.innerText = `☕ ON ${String(this.activeBreak.typeLabel || 'BREAK').toUpperCase()}`;
      } else {
        dutyBadge.className = 'duty-status-badge active';
        dutyBadge.innerText = '🟢 DUTY ACTIVE';
      }
    }
    if (loginMeta && this.activeShift) {
      loginMeta.innerText = `Punched in at: ${this.activeShift.loginTimeStr} (${this.activeShift.siteName})`;
    }
    if (timingRow) {
      if (this.shiftTiming && this.shiftTiming.hasSchedule) {
        timingRow.style.display = 'flex';
        const label = this.shiftTiming.isLate
          ? `<span class="chip timing-chip-late">⏰ Late Arrival (+${this.shiftTiming.lateMinutes}m)</span>`
          : `<span class="chip timing-chip-ok">✓ On Time (${this.escHtml(this.shiftTiming.scheduledStart)}–${this.escHtml(this.shiftTiming.scheduledEnd)})</span>`;
        timingRow.innerHTML = label;
      } else {
        timingRow.style.display = 'none';
      }
    }

    const updateTimer = () => {
      if (!this.activeShift) return;
      const diffMs = Date.now() - this.activeShift.loginTimestamp;
      const totalSec = Math.floor(diffMs / 1000);
      const pad = n => String(n).padStart(2, '0');
      const timerEl = document.getElementById('dash-elapsed-timer');
      if (timerEl) timerEl.innerText = `${pad(Math.floor(totalSec / 3600))}h ${pad(Math.floor((totalSec % 3600) / 60))}m ${pad(totalSec % 60)}s`;

      const breakBanner = document.getElementById('dash-break-banner');
      if (breakBanner) {
        if (this.activeBreak && this.activeBreak.startTimestamp) {
          const bStartMs = new Date(this.activeBreak.startTimestamp.replace(' ', 'T')).getTime();
          const bSec = isNaN(bStartMs) ? 0 : Math.max(0, Math.floor((Date.now() - bStartMs) / 1000));
          const bMin = Math.floor(bSec / 60);
          const bRem = bSec % 60;
          breakBanner.style.display = 'block';
          breakBanner.className = 'break-status-banner active';
          breakBanner.innerText = `☕ ${this.activeBreak.typeLabel || 'Break'} running: ${pad(bMin)}m ${pad(bRem)}s • Resume inside site GPS`;
        } else if (this.totalBreakMinutes > 0) {
          breakBanner.style.display = 'block';
          breakBanner.className = 'break-status-banner';
          breakBanner.innerText = `☕ Breaks taken today: ${this.totalBreakMinutes}m (no target deduction)`;
        } else {
          breakBanner.style.display = 'none';
        }
      }

      const diffHours = diffMs / 3600000;
      const progFill = document.getElementById('duty-progress-fill');
      if (progFill) progFill.style.width = `${Math.min(100, Math.round((diffHours / 8.0) * 100))}%`;

      const tierPill = document.getElementById('dash-tier-pill');
      if (tierPill && progFill) {
        if (diffHours < 4.0) {
          tierPill.className = 'current-tier-pill tier-nopay';
          tierPill.innerText = '🔴 Under 4h: No Pay Zone (शून्य वेतन)';
          progFill.style.background = '#DC2626';
        } else if (diffHours < 7.0) {
          tierPill.className = 'current-tier-pill tier-halfday';
          tierPill.innerText = '🟡 4h – 7h: Half Day Zone (हाफ डे)';
          progFill.style.background = '#D97706';
        } else if (diffHours < 8.0) {
          tierPill.className = 'current-tier-pill tier-early';
          tierPill.innerText = '🟠 7h – 8h: Early Logout Warning Zone';
          progFill.style.background = '#EA580C';
        } else {
          tierPill.className = 'current-tier-pill tier-full';
          tierPill.innerText = '🟢 8h+: Full Shift Complete (पूरा दिन)';
          progFill.style.background = '#059669';
        }
      }
    };

    this.dutyTimerInterval = setInterval(updateTimer, 1000);
    updateTimer();
    this.updateButtonStates();
    this.syncNativeSiteCheckState();
  }

  stopDutyTimer() {
    if (this.dutyTimerInterval) clearInterval(this.dutyTimerInterval);
    this.dutyTimerInterval = null;
    this.activeShift = null;
    this.activeBreak = null;
    this.totalBreakMinutes = 0;
    this.shiftTiming = null;
    this.removeDurableKey('app_active_shift');
    this.syncNativeSiteCheckState();

    const inactView = document.getElementById('duty-inactive-view');
    const actView = document.getElementById('duty-active-view');
    const dutyBadge = document.getElementById('dash-duty-badge');
    const breakBanner = document.getElementById('dash-break-banner');
    const timingRow = document.getElementById('dash-timing-row');
    if (inactView) inactView.style.display = 'block';
    if (actView) actView.style.display = 'none';
    if (breakBanner) breakBanner.style.display = 'none';
    if (timingRow) timingRow.style.display = 'none';
    if (dutyBadge) {
      dutyBadge.className = 'duty-status-badge';
      dutyBadge.innerText = '⚪ NOT PUNCHED IN';
    }
    this.updateButtonStates();
  }

  updateButtonStates() {
    const btnIn = document.getElementById('btn-punch-in');
    const btnOut = document.getElementById('btn-punch-out');
    const btnBreak = document.getElementById('btn-break-toggle');
    if (!btnIn || !btnOut) return;
    if (this.activeShift) {
      btnIn.disabled = true;
      btnOut.disabled = !this.isInsideGeofence;
      if (btnBreak) {
        btnBreak.style.display = 'flex';
        if (this.activeBreak) {
          btnBreak.className = 'punch-btn punch-resume';
          btnBreak.innerHTML = '<span class="btn-icon">🔄</span><span class="btn-text">RESUME DUTY (ON-SITE)</span>';
          btnBreak.disabled = !this.isInsideGeofence;
        } else {
          btnBreak.className = 'punch-btn punch-break';
          btnBreak.innerHTML = '<span class="btn-icon">☕</span><span class="btn-text">LUNCH BREAK / TIMEOUT</span>';
          btnBreak.disabled = false;
        }
      }
    } else {
      btnIn.disabled = !this.isInsideGeofence;
      btnOut.disabled = true;
      if (btnBreak) btnBreak.style.display = 'none';
    }
  }

  // --- LUNCH BREAK & TIMEOUT ---
  toggleBreakAction() {
    if (!this.activeShift) return;
    if (this.activeBreak) {
      if (!this.isInsideGeofence) {
        alert('Resume Duty requires being inside your authorized workplace geofence! Refresh GPS once inside the site.');
        return;
      }
      const breakLabel = this.activeBreak.typeLabel || 'Break';
      const siteLabel = this.activeSite?.shortName || this.activeSite?.name || 'Workplace';
      this.openConfirmModal({
        icon: '🔄',
        iconBg: 'rgba(37, 99, 235, 0.12)',
        iconColor: '#1D4ED8',
        title: 'Confirm Resume Duty (ड्यूटी फिर शुरू करें)',
        message: `End ${breakLabel} and resume duty at ${siteLabel}?`,
        confirmText: '🔄 Confirm Resume',
        confirmBg: '#2563EB',
        onConfirm: () => this.executeBreak('END_BREAK', this.activeBreak.type || 'lunch', '')
      });
      return;
    }
    this.openBreakModal();
  }

  openBreakModal() {
    this.selectedBreakType = 'lunch';
    document.getElementById('break-opt-lunch')?.classList.add('active');
    document.getElementById('break-opt-timeout')?.classList.remove('active');
    const noteEl = document.getElementById('break-note-input');
    if (noteEl) noteEl.value = '';
    const errEl = document.getElementById('break-modal-error');
    if (errEl) errEl.style.display = 'none';
    document.getElementById('modal-break').style.display = 'flex';
  }

  closeBreakModal() {
    document.getElementById('modal-break').style.display = 'none';
  }

  selectBreakType(kind) {
    this.selectedBreakType = kind === 'timeout' ? 'timeout' : 'lunch';
    document.getElementById('break-opt-lunch')?.classList.toggle('active', this.selectedBreakType === 'lunch');
    document.getElementById('break-opt-timeout')?.classList.toggle('active', this.selectedBreakType === 'timeout');
  }

  confirmStartBreak() {
    const note = (document.getElementById('break-note-input')?.value || '').trim();
    const breakLabel = this.selectedBreakType === 'timeout' ? 'Timeout' : 'Lunch Break';
    this.openConfirmModal({
      icon: '☕',
      iconBg: 'rgba(217, 119, 6, 0.14)',
      iconColor: '#D97706',
      title: `Confirm ${breakLabel}`,
      message: `Start ${breakLabel}${note ? ` (${note})` : ''} now?`,
      confirmText: `☕ Confirm ${breakLabel}`,
      confirmBg: '#D97706',
      onConfirm: async () => {
        const ok = await this.executeBreak('START_BREAK', this.selectedBreakType, note);
        if (ok) this.closeBreakModal();
      }
    });
  }

  async executeBreak(action, breakType = 'lunch', note = '') {
    const errEl = document.getElementById('break-modal-error');
    if (errEl) errEl.style.display = 'none';
    const nowDate = new Date();
    const ist = this.getISTParts(nowDate);
    const payload = {
      clientEventId: 'BRK_' + nowDate.getTime() + '_' + Math.random().toString(36).slice(2, 7),
      action,
      breakType,
      note,
      employeeName: this.currentEmployee?.name || '',
      phone: this.currentEmployee?.phone || '',
      siteId: this.activeSite?.id || this.currentEmployee?.assignedSite || 'SW_Office',
      lat: this.userCoords?.lat ?? null,
      lng: this.userCoords?.lng ?? null,
      timestamp: nowDate.toISOString(),
      offlineSync: false
    };

    const applyBreakSuccess = (activeBreakObj, totalMins, synced) => {
      this.activeBreak = activeBreakObj;
      this.totalBreakMinutes = Number(totalMins || 0);
      if (this.activeShift) {
        this.activeShift.activeBreak = this.activeBreak;
        this.activeShift.totalBreakMinutes = this.totalBreakMinutes;
        this.writeDurableKey('app_active_shift', this.activeShift);
      }
      this.recordLocalBreakUpdate({
        clientEventId: payload.clientEventId,
        action,
        totalBreakMinutes: this.totalBreakMinutes,
        synced
      });
      this.startDutyTimer();
    };

    try {
      let res;
      try {
        res = await fetch(`${this.apiBase}/api/attendance/break`, {
          method: 'POST',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload)
        });
      } catch (firstErr) {
        const altBase = this.apiBase === PRIMARY_API ? LOCAL_API : PRIMARY_API;
        res = await fetch(`${altBase}/api/attendance/break`, {
          method: 'POST',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload)
        });
        if (res) this.apiBase = altBase;
      }

      if (res.status === 401) {
        this.handleUnauthorized();
        return false;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        const data = await res.json().catch(() => ({}));
        const msg = data.error || 'Break action failed.';
        this.logDiag('warn', 'BREAK_ERR', msg, { action });
        if (action === 'START_BREAK' && errEl) {
          errEl.innerText = `⚠️ ${msg}`;
          errEl.style.display = 'block';
        } else {
          alert(`⚠️ ${msg}`);
        }
        return false;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      if (!data.success) {
        const msg = data.error || 'Break action failed.';
        if (action === 'START_BREAK' && errEl) {
          errEl.innerText = `⚠️ ${msg}`;
          errEl.style.display = 'block';
        } else {
          alert(`⚠️ ${msg}`);
        }
        return false;
      }

      applyBreakSuccess(data.activeBreak || null, data.totalBreakMinutes || 0, true);
      this.logDiag('info', 'BREAK', `${action} recorded`, { breakType, totalBreakMinutes: this.totalBreakMinutes });
      return true;
    } catch (e) {
      if (action === 'END_BREAK' && !this.isInsideGeofence) {
        alert('⚠️ Resume Duty requires being inside your workplace GPS boundary.');
        return false;
      }
      this.enqueuePendingAttendanceEvent('break', { ...payload, offlineSync: true });
      let nextActiveBreak = null;
      let nextTotalMins = Number(this.totalBreakMinutes || 0);
      if (action === 'START_BREAK') {
        const bType = breakType === 'lunch' ? 'lunch' : 'timeout';
        nextActiveBreak = {
          id: payload.clientEventId,
          type: bType,
          typeLabel: bType === 'lunch' ? 'Lunch Break' : 'Timeout',
          note: String(note || '').trim(),
          startTime: ist.timeStr,
          startDate: ist.dateStr,
          startTimestamp: ist.timestampStr
        };
      } else if (action === 'END_BREAK' && this.activeBreak?.startTimestamp) {
        const d1 = String(this.activeBreak.startDate || this.activeBreak.startTimestamp.slice(0, 10));
        const t1 = String(this.activeBreak.startTime || this.activeBreak.startTimestamp.slice(11, 19) || '00:00:00');
        const bStartMs = Date.parse(`${d1}T${t1}+05:30`);
        if (!isNaN(bStartMs)) {
          nextTotalMins += Math.max(0, Math.round((nowDate.getTime() - bStartMs) / 60000));
        }
      }
      applyBreakSuccess(nextActiveBreak, nextTotalMins, false);
      this.updateSyncBanner();
      this.logDiag('warn', 'BREAK_OFFLINE', `${action} queued offline: ${e?.message || 'blackout'}`, { breakType, totalBreakMinutes: nextTotalMins });
      alert(`📴 ${action === 'START_BREAK' ? 'Break Started' : 'Duty Resumed'} Offline!\nSaved locally — will auto-sync automatically when server returns.`);
      return true;
    }
  }

  // --- PERSONAL & SITE SHIFT SCHEDULE ---
  formatShiftBadgeClass(entry) {
    if (!entry || entry.isRotationalUnassigned) return 'shift-pill unassigned';
    if (entry.isOff) {
      return entry.offKind === 'approved_off' ? 'shift-pill approved-off' : 'shift-pill off';
    }
    const hr = Number(String(entry.shiftStart || '09:00').slice(0, 2));
    if (hr >= 16 || hr < 5) return 'shift-pill night';
    return 'shift-pill';
  }

  formatShiftPillLabel(entry) {
    if (!entry) return '--';
    if (entry.isOff) {
      return entry.offKind === 'approved_off' ? '✅ Approved Off' : '🏖️ Weekly Off';
    }
    if (entry.isRotationalUnassigned) return 'Not Scheduled';
    return `${entry.shiftStart}–${entry.shiftEnd}`;
  }

  renderShiftBoardHtml(boardData) {
    const days = boardData?.days || [];
    if (!days.length) {
      return '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 12px 0;">No staff registered for this site.</p>';
    }
    return days.map(day => {
      const dObj = new Date(`${day.date}T00:00:00Z`);
      const dLabel = isNaN(dObj.getTime())
        ? day.date
        : dObj.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });
      const rows = (day.entries || []).map(entry => {
        const pillText = this.formatShiftPillLabel(entry);
        const badgeCls = this.formatShiftBadgeClass(entry);
        return `
          <div class="shift-staff-row">
            <div>
              <strong>${this.escHtml(entry.name)}</strong>
              <span style="font-size: 11px; color: var(--text-muted); margin-left: 4px;">(${this.escHtml(entry.assignedSite || '')})</span>
            </div>
            <span class="${badgeCls}">${this.escHtml(pillText)}</span>
          </div>
        `;
      }).join('');
      return `
        <div class="shift-day-card">
          <div class="shift-day-head">
            <span>📅 ${this.escHtml(dLabel)}</span>
            <span style="font-size: 11px; color: var(--text-muted);">${(day.entries || []).length} staff</span>
          </div>
          ${rows || '<div style="font-size: 12px; color: var(--text-muted);">No staff listed</div>'}
        </div>
      `;
    }).join('');
  }

  renderPersonalShiftScheduleHtml(scheduleList) {
    if (!Array.isArray(scheduleList) || !scheduleList.length) {
      return '<p style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 12px 0;">No upcoming shifts assigned yet.</p>';
    }
    const todayIso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    return scheduleList.map(entry => {
      const dObj = new Date(`${entry.date}T00:00:00Z`);
      const dLabel = isNaN(dObj.getTime())
        ? entry.date
        : dObj.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });
      const isToday = entry.date === todayIso;
      const badgeCls = this.formatShiftBadgeClass(entry);
      const pillText = this.formatShiftPillLabel(entry);
      return `
        <div class="shift-staff-row${isToday ? ' is-today' : ''}" style="padding: 9px 10px; border: 1px solid var(--border); border-radius: 10px; margin-bottom: 6px;">
          <div>
            <strong>📅 ${this.escHtml(dLabel)}${isToday ? ' (Today)' : ''}</strong>
            <div style="font-size: 11px; color: var(--text-muted);">${this.escHtml(entry.siteId || '')}${entry.isOff ? '' : ` • Grace ${Number(entry.graceMinutes ?? 15)}m`}</div>
          </div>
          <span class="${badgeCls}">${this.escHtml(pillText)}</span>
        </div>
      `;
    }).join('');
  }

  async loadShiftBoard() {
    const bannerEl = document.getElementById('emp-my-shift-banner');
    const listEl = document.getElementById('emp-shift-board-list');
    try {
      const res = await fetch(`${this.apiBase}/api/shifts/roster?days=14`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.myTodayShift) {
        this.todaySchedule = data.myTodayShift;
        this.renderDashboardHeader();
        if (bannerEl) {
          const my = data.myTodayShift;
          bannerEl.innerText = my.isOff
            ? (my.offKind === 'approved_off' ? '✅ Today: Approved Off' : '🏖️ Today: Weekly Off (OFF)')
            : (my.isRotationalUnassigned
              ? '🗓️ Today: Rotational — check your assigned dates below'
              : `⏰ Your Shift Today: ${my.shiftStart} – ${my.shiftEnd} (${my.siteId}, Grace ${my.graceMinutes}m)`);
        }
      }
      if (listEl) {
        const personal = Array.isArray(data.schedule)
          ? data.schedule
          : (data.days || []).map(d => d.entries?.[0]).filter(Boolean);
        listEl.innerHTML = this.renderPersonalShiftScheduleHtml(personal);
      }
    } catch {
      if (listEl) listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px; text-align: center;">Failed to load your schedule.</p>';
    }
  }

  switchEmployeeShiftsSubtab(mode = 'upcoming') {
    this.empShiftsSubtab = mode === 'history' ? 'history' : 'upcoming';
    const upPanel = document.getElementById('emp-shifts-upcoming-panel');
    const histPanel = document.getElementById('emp-shifts-history-panel');
    const upBtn = document.getElementById('emp-shifts-btn-upcoming');
    const histBtn = document.getElementById('emp-shifts-btn-history');
    if (upPanel) upPanel.style.display = this.empShiftsSubtab === 'upcoming' ? 'block' : 'none';
    if (histPanel) histPanel.style.display = this.empShiftsSubtab === 'history' ? 'block' : 'none';
    if (upBtn) upBtn.classList.toggle('active', this.empShiftsSubtab === 'upcoming');
    if (histBtn) histBtn.classList.toggle('active', this.empShiftsSubtab === 'history');

    if (this.empShiftsSubtab === 'history') {
      this.loadMyShiftHistory();
    } else {
      this.loadShiftBoard();
    }
  }

  // --- 61-DAY LOCAL SHIFT LEDGER (Preferences + localStorage) ---
  getLocalShiftLedger() {
    try {
      const parsed = JSON.parse(localStorage.getItem('app_local_shift_history') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  saveLocalShiftLedger(rows) {
    const cutoffDate = this.getISTParts(new Date(Date.now() - LOCAL_RETENTION_DAYS * 24 * 3600 * 1000)).dateStr;
    const pruned = (Array.isArray(rows) ? rows : []).filter(r => {
      const dt = r?.endDate || r?.startDate || '';
      return !dt || dt >= cutoffDate;
    });
    this.writeDurableKey('app_local_shift_history', pruned);
    return pruned;
  }

  recordLocalShiftStart({ clientEventId, siteName, timestampIso, synced }) {
    const phone = String(this.currentEmployee?.phone || '').replace(/\D/g, '').slice(-10);
    if (!phone) return;
    const dt = timestampIso ? new Date(timestampIso) : new Date();
    const ist = this.getISTParts(isNaN(dt.getTime()) ? new Date() : dt);
    const ledger = this.getLocalShiftLedger().filter(r => !(r.phone === phone && !r.logoutTime && r.startDate === ist.dateStr));
    ledger.push({
      clientEventId,
      phone,
      employeeName: this.currentEmployee?.name || phone,
      startDate: ist.dateStr,
      endDate: '',
      loginTime: ist.timeStr,
      logoutTime: '',
      loginSite: siteName || '',
      logoutSite: '',
      loginTimestampMs: dt.getTime(),
      durationMinutes: 0,
      durationStr: '0h 0m',
      totalBreakMinutes: 0,
      status: 'On Duty',
      isOvernight: false,
      isFullShift: false,
      synced: Boolean(synced),
      pendingSync: !synced
    });
    this.saveLocalShiftLedger(ledger);
  }

  recordLocalBreakUpdate({ totalBreakMinutes, synced }) {
    const phone = String(this.currentEmployee?.phone || '').replace(/\D/g, '').slice(-10);
    if (!phone) return;
    const ledger = this.getLocalShiftLedger();
    for (let i = ledger.length - 1; i >= 0; i--) {
      if (ledger[i].phone === phone && !ledger[i].logoutTime) {
        ledger[i].totalBreakMinutes = Number(totalBreakMinutes || 0);
        if (!synced) ledger[i].pendingSync = true;
        this.saveLocalShiftLedger(ledger);
        return;
      }
    }
  }

  recordLocalShiftEnd({ clientEventId, siteName, timestampIso, totalBreakMinutes, synced }) {
    const phone = String(this.currentEmployee?.phone || '').replace(/\D/g, '').slice(-10);
    if (!phone) return;
    const dt = timestampIso ? new Date(timestampIso) : new Date();
    const ist = this.getISTParts(isNaN(dt.getTime()) ? new Date() : dt);
    const ledger = this.getLocalShiftLedger();
    let idx = -1;
    for (let i = ledger.length - 1; i >= 0; i--) {
      if (ledger[i].phone === phone && !ledger[i].logoutTime) {
        idx = i;
        break;
      }
    }
    if (idx >= 0) {
      const open = ledger[idx];
      const t1 = open.loginTimestampMs || Date.parse(`${open.startDate}T${open.loginTime || '00:00:00'}+05:30`);
      const mins = !isNaN(t1) ? Math.max(0, Math.round((dt.getTime() - t1) / 60000)) : 0;
      const durStr = `${Math.floor(mins / 60)}h ${mins % 60}m`;
      const isOvernight = open.startDate !== ist.dateStr;
      const isFullShift = mins >= 480;
      ledger[idx] = {
        ...open,
        endEventId: clientEventId,
        endDate: ist.dateStr,
        logoutTime: ist.timeStr,
        logoutSite: siteName || open.loginSite || '',
        durationMinutes: mins,
        durationStr: durStr,
        totalBreakMinutes: Number(totalBreakMinutes ?? open.totalBreakMinutes ?? 0),
        isOvernight,
        isFullShift,
        status: isOvernight ? 'Overnight (+1)' : (isFullShift ? 'Completed' : 'Short Shift (<8h)'),
        synced: Boolean(synced) && Boolean(open.synced),
        pendingSync: !synced || Boolean(open.pendingSync)
      };
    }
    this.saveLocalShiftLedger(ledger);
  }

  markLocalEventsSynced(eventIds = []) {
    const idSet = new Set(eventIds.filter(Boolean));
    if (!idSet.size) return;
    const ledger = this.getLocalShiftLedger();
    let changed = false;
    for (const row of ledger) {
      if (idSet.has(row.clientEventId) || idSet.has(row.endEventId)) {
        row.synced = true;
        row.pendingSync = false;
        changed = true;
      }
    }
    if (changed) this.saveLocalShiftLedger(ledger);
  }

  mergeLocalAndServerHistory(month, serverData) {
    const phone = String(this.currentEmployee?.phone || '').replace(/\D/g, '').slice(-10);
    const baseShifts = Array.isArray(serverData?.shifts) ? [...serverData.shifts] : [];
    const seenKeys = new Set(baseShifts.map(s => `${s.startDate}|${String(s.loginTime || '').slice(0, 5)}|${s.endDate}|${String(s.logoutTime || '').slice(0, 5)}`));
    const seenLoginKeys = new Set(
      baseShifts
        .filter(s => s.startDate && s.loginTime)
        .map(s => `${s.startDate}|${String(s.loginTime).slice(0, 5)}`)
    );
    const localRows = this.getLocalShiftLedger().filter(r =>
      (!phone || r.phone === phone) &&
      ((r.startDate && r.startDate.startsWith(month)) || (r.endDate && r.endDate.startsWith(month)))
    );

    let activeShift = serverData?.activeShift || null;
    for (const r of localRows) {
      if (!r.logoutTime) {
        if (!activeShift && this.activeShift) {
          activeShift = {
            startDate: r.startDate,
            loginTime: r.loginTime,
            loginSite: r.loginSite,
            pendingSync: Boolean(r.pendingSync)
          };
        }
        continue;
      }
      const key = `${r.startDate}|${String(r.loginTime || '').slice(0, 5)}|${r.endDate}|${String(r.logoutTime || '').slice(0, 5)}`;
      const loginKey = `${r.startDate}|${String(r.loginTime || '').slice(0, 5)}`;
      if (!seenKeys.has(key) && !seenLoginKeys.has(loginKey)) {
        seenKeys.add(key);
        seenLoginKeys.add(loginKey);
        baseShifts.push({
          ...r,
          status: r.pendingSync ? `${r.status || 'Completed'} (Pending Sync)` : (r.status || 'Completed')
        });
      }
    }

    baseShifts.sort((a, b) => {
      const dCmp = (b.startDate || b.endDate || '').localeCompare(a.startDate || a.endDate || '');
      if (dCmp !== 0) return dCmp;
      return (b.loginTime || b.logoutTime || '').localeCompare(a.loginTime || a.logoutTime || '');
    });

    const summary = {
      fullDays: 0,
      halfDays: 0,
      shortShifts: 0,
      totalMinutes: 0,
      totalBreakMinutes: 0
    };
    for (const s of baseShifts) {
      const mins = Number(s.durationMinutes || 0);
      const isMiss = !s.loginTime || !s.logoutTime || String(s.status || '').startsWith('Missing ');
      if (!isMiss) {
        if (mins >= 480) summary.fullDays++;
        else if (mins >= 240) summary.halfDays++;
        else if (mins > 0) summary.shortShifts++;
        summary.totalMinutes += mins;
      }
      summary.totalBreakMinutes += Number(s.totalBreakMinutes || 0);
    }
    summary.totalHoursStr = `${Math.floor(summary.totalMinutes / 60)}h ${summary.totalMinutes % 60}m`;

    return {
      month,
      employeeName: serverData?.employeeName || this.currentEmployee?.name || phone,
      summary,
      activeShift,
      shifts: baseShifts
    };
  }

  async loadMyShiftHistory() {
    const monthEl = document.getElementById('emp-history-month');
    const summaryEl = document.getElementById('emp-history-summary');
    const listEl = document.getElementById('emp-history-list');
    const istMonth = this.getISTParts().dateStr.slice(0, 7);
    if (monthEl && !monthEl.value) monthEl.value = istMonth;
    const month = monthEl?.value || istMonth;
    const cacheKey = `app_my_shifts_${month}`;

    try {
      const res = await fetch(`${this.apiBase}/api/attendance/my-shifts?month=${encodeURIComponent(month)}`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
      const merged = this.mergeLocalAndServerHistory(month, data);
      this.renderMyShiftHistory(merged, summaryEl, listEl, false);
    } catch {
      let cached = null;
      try {
        const raw = localStorage.getItem(cacheKey);
        if (raw) cached = JSON.parse(raw);
      } catch {}
      const merged = this.mergeLocalAndServerHistory(month, cached);
      this.renderMyShiftHistory(merged, summaryEl, listEl, true);
    }
  }

  renderMyShiftHistory(data, summaryEl, listEl, isOffline = false, opts = {}) {
    const showEmpName = Boolean(opts?.showEmployeeName);
    const sum = data?.summary || {};
    if (summaryEl) {
      summaryEl.innerHTML = `
        <span class="chip status-completed">Full: ${Number(sum.fullDays || 0)}</span>
        <span class="chip status-pending">Half: ${Number(sum.halfDays || 0)}</span>
        <span class="chip status-followup_needed">Short: ${Number(sum.shortShifts || 0)}</span>
        <span class="chip">⏱️ ${this.escHtml(sum.totalHoursStr || '0h 0m')}</span>
        ${sum.totalBreakMinutes ? `<span class="chip">☕ Breaks: ${Number(sum.totalBreakMinutes)}m</span>` : ''}
        ${isOffline ? `<span class="chip status-pending">Offline Cache</span>` : ''}
      `;
    }

    if (!listEl) return;
    const cards = [];
    const activeList = Array.isArray(data?.activeShifts)
      ? data.activeShifts
      : (data?.activeShift ? [data.activeShift] : []);
    for (const active of activeList) {
      const inHm = active.loginTime ? active.loginTime.slice(0, 5) : '--:--';
      const siteStr = active.loginSite ? ` @ ${this.escHtml(active.loginSite)}` : '';
      const lateTag = active.shiftTiming?.isLate
        ? `<span class="chip timing-chip-late">⏰ Late +${Number(active.shiftTiming.lateMinutes || 0)}m</span>`
        : '';
      const titlePrefix = showEmpName && active.employeeName
        ? `${active.employeeName} • ${active.startDate || ''}`
        : `${active.startDate || ''}`;
      cards.push(`
        <div class="timeline-item" style="border-left: 3px solid #059669;">
          <div class="timeline-head">
            <strong>🟢 ${this.escHtml(titlePrefix)} (On Duty)</strong>
            <span>In: ${this.escHtml(inHm)}</span>
          </div>
          <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Currently active${siteStr}</div>
          ${lateTag ? `<div class="task-chips" style="margin-top: 6px;">${lateTag}</div>` : ''}
        </div>
      `);
    }

    const shifts = Array.isArray(data?.shifts) ? data.shifts : [];
    for (const s of shifts) {
      const inHm = s.loginTime ? s.loginTime.slice(0, 5) : '—';
      const outHm = s.logoutTime ? s.logoutTime.slice(0, 5) : '—';
      const isMissing = !s.loginTime || !s.logoutTime || String(s.status || '').startsWith('Missing');
      const rawStatus = String(s.status || '');
      const statusText = isMissing
        ? (rawStatus && !rawStatus.startsWith('Missing') ? rawStatus : (!s.loginTime ? 'Missing Log In' : 'Missing Log Out'))
        : (rawStatus || 'Completed');
      const borderCol = isMissing ? '#DC2626' : (s.isFullShift ? '#059669' : '#D97706');
      const dateLabel = s.isOvernight && s.endDate && s.endDate !== s.startDate
        ? `${s.startDate} → ${s.endDate.slice(5)}`
        : (s.startDate || s.endDate || '');
      const headLabel = showEmpName && s.employeeName ? `${s.employeeName} • ${dateLabel}` : dateLabel;
      const siteParts = [];
      if (s.loginSite) siteParts.push(`In: ${s.loginSite}`);
      if (s.logoutSite && s.logoutSite !== s.loginSite) siteParts.push(`Out: ${s.logoutSite}`);
      const siteLine = siteParts.length
        ? `<div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">📍 ${this.escHtml(siteParts.join(' • '))}</div>`
        : '';

      const tags = [];
      tags.push(`<span class="chip ${isMissing ? 'status-followup_needed' : (s.isFullShift ? 'status-completed' : 'status-pending')}">${this.escHtml(statusText)}</span>`);
      if (s.totalBreakMinutes) tags.push(`<span class="chip">☕ ${Number(s.totalBreakMinutes)}m break</span>`);
      if (s.shiftTiming?.isLate) tags.push(`<span class="chip timing-chip-late">⏰ Late +${Number(s.shiftTiming.lateMinutes || 0)}m</span>`);
      if (s.shiftTiming?.isEarlyLeave) tags.push(`<span class="chip timing-chip-early">🏃 Early -${Number(s.shiftTiming.earlyLeaveMinutes || 0)}m</span>`);

      const durText = (!isMissing && s.durationStr) ? ` • <strong>${this.escHtml(s.durationStr)}</strong>` : '';
      cards.push(`
        <div class="timeline-item" style="border-left: 3px solid ${borderCol};">
          <div class="timeline-head">
            <strong>${this.escHtml(headLabel)}</strong>
            <span>${this.escHtml(inHm)} – ${this.escHtml(outHm)}${durText}</span>
          </div>
          ${siteLine}
          <div class="task-chips" style="margin-top: 6px;">${tags.join('')}</div>
        </div>
      `);
    }

    if (!cards.length) {
      listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 14px 0;">No shifts recorded for this month.</p>';
    } else {
      listEl.innerHTML = `<div style="display:flex;flex-direction:column;gap:8px;">${cards.join('')}</div>`;
    }
  }

  async loadAdminShiftHistory() {
    if (!this.isCurrentUserAdmin()) return;
    const monthEl = document.getElementById('admin-muster-month');
    const empSel = document.getElementById('admin-history-emp');
    const summaryEl = document.getElementById('admin-history-summary');
    const listEl = document.getElementById('admin-history-list');
    const istMonth = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
    const month = monthEl?.value || istMonth;
    const phone = empSel?.value || '';

    try {
      const qs = new URLSearchParams({ month });
      if (phone) qs.set('phone', phone);
      const res = await fetch(`${this.apiBase}/api/admin/shifts/history?${qs.toString()}`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      this.renderMyShiftHistory(data, summaryEl, listEl, false, { showEmployeeName: !phone });
    } catch {
      if (listEl) {
        listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px; text-align: center;">Failed to load employee shift history.</p>';
      }
    }
  }

  viewAdminEmployeeHistory(phone) {
    const empSel = document.getElementById('admin-history-emp');
    if (empSel && phone) empSel.value = phone;
    this.loadAdminShiftHistory();
    const card = document.getElementById('admin-history-card');
    if (card && typeof card.scrollIntoView === 'function') {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  getTodayISTStr() {
    return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  }

  initAdminCustomDatePicker() {
    const dEl = document.getElementById('admin-shift-custom-date');
    const todayStr = this.getTodayISTStr();
    if (dEl && !dEl.value) dEl.value = todayStr;
    if (!this.selectedAdminShiftDates.length) {
      this.selectedAdminShiftDates = [dEl?.value || todayStr];
    }
    this.renderAdminCustomDateControls();
  }

  renderAdminCustomDateControls() {
    const quickEl = document.getElementById('admin-shift-quick-dates');
    const trayEl = document.getElementById('admin-shift-selected-dates');
    const todayStr = this.getTodayISTStr();
    const selSet = new Set(this.selectedAdminShiftDates);

    if (quickEl) {
      const chips = [];
      for (let i = 0; i < 14; i++) {
        const dt = new Date(`${todayStr}T00:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + i);
        const iso = dt.toISOString().slice(0, 10);
        const lbl = dt.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', timeZone: 'UTC' });
        chips.push(`<button type="button" class="date-chip ${selSet.has(iso) ? 'active' : ''}" onclick="app.toggleAdminCustomDate('${iso}')">${this.escHtml(lbl)}</button>`);
      }
      quickEl.innerHTML = chips.join('');
    }

    if (trayEl) {
      if (!this.selectedAdminShiftDates.length) {
        trayEl.innerHTML = '<span style="font-size: 11px; color: var(--text-muted);">Tap dates above or pick a custom date and tap ➕ Add</span>';
      } else {
        trayEl.innerHTML = this.selectedAdminShiftDates.map(iso => {
          const dt = new Date(`${iso}T00:00:00Z`);
          const shortLbl = isNaN(dt.getTime())
            ? iso
            : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
          return `<span class="selected-date-pill" onclick="app.toggleAdminCustomDate('${iso}')">${this.escHtml(shortLbl)} ✕</span>`;
        }).join('');
      }
    }
  }

  toggleAdminCustomDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
    if (this.selectedAdminShiftDates.includes(iso)) {
      this.selectedAdminShiftDates = this.selectedAdminShiftDates.filter(d => d !== iso);
    } else {
      this.selectedAdminShiftDates = [...this.selectedAdminShiftDates, iso].sort();
    }
    this.renderAdminCustomDateControls();
  }

  onAdminCustomDatePick() {
    const val = document.getElementById('admin-shift-custom-date')?.value || '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(val) && !this.selectedAdminShiftDates.includes(val)) {
      this.selectedAdminShiftDates = [...this.selectedAdminShiftDates, val].sort();
      this.renderAdminCustomDateControls();
    }
  }

  addAdminCustomDate() {
    const val = document.getElementById('admin-shift-custom-date')?.value || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
    if (!this.selectedAdminShiftDates.includes(val)) {
      this.selectedAdminShiftDates = [...this.selectedAdminShiftDates, val].sort();
      this.renderAdminCustomDateControls();
    }
  }

  clearAdminCustomDates() {
    this.selectedAdminShiftDates = [];
    this.renderAdminCustomDateControls();
  }

  onAdminShiftPresetChange() {
    const presetVal = document.getElementById('admin-shift-preset')?.value || 'morning_8h';
    const startEl = document.getElementById('admin-shift-start');
    const endEl = document.getElementById('admin-shift-end');
    const customRow = document.getElementById('admin-shift-custom-row');
    const map = {
      morning_8h: ['08:00', '16:00'],
      evening_8h: ['16:00', '00:00'],
      night_8h: ['00:00', '08:00'],
      day_12h: ['08:00', '20:00'],
      night_12h: ['20:00', '08:00'],
      general_9h: ['09:00', '18:00']
    };
    const isOff = presetVal === 'off' || presetVal === 'approved_off';
    if (customRow) customRow.style.display = isOff ? 'none' : 'grid';
    if (map[presetVal] && startEl && endEl) {
      startEl.value = map[presetVal][0];
      endEl.value = map[presetVal][1];
    }
  }

  async loadAdminShiftBoard() {
    const siteId = document.getElementById('admin-shift-site')?.value || 'Devasya';
    const listEl = document.getElementById('admin-shift-board-list');
    try {
      const res = await fetch(`${this.apiBase}/api/admin/shifts/roster?site=${encodeURIComponent(siteId)}&days=7`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();
      if (listEl) listEl.innerHTML = this.renderShiftBoardHtml(data);
    } catch {
      if (listEl) listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px; text-align: center;">Failed to load site roster.</p>';
    }
  }

  async submitAdminShiftSchedule() {
    const phone = document.getElementById('admin-shift-emp')?.value || '';
    const pickerVal = document.getElementById('admin-shift-custom-date')?.value || '';
    let dates = [...this.selectedAdminShiftDates];
    if (!dates.length && /^\d{4}-\d{2}-\d{2}$/.test(pickerVal)) {
      dates = [pickerVal];
    }
    const presetId = document.getElementById('admin-shift-preset')?.value || 'morning_8h';
    const shiftStart = document.getElementById('admin-shift-start')?.value || '08:00';
    const shiftEnd = document.getElementById('admin-shift-end')?.value || '16:00';
    const graceMinutes = Number(document.getElementById('admin-shift-grace')?.value ?? 15);
    const siteId = document.getElementById('admin-shift-site')?.value || 'Devasya';
    const errEl = document.getElementById('admin-shift-error');
    const btn = document.getElementById('btn-save-shift-roster');

    if (errEl) errEl.style.display = 'none';
    if (!phone) {
      if (errEl) {
        errEl.innerText = '⚠️ Select an employee.';
        errEl.style.display = 'block';
      }
      return;
    }
    if (!dates.length) {
      if (errEl) {
        errEl.innerText = '⚠️ Choose at least one custom date.';
        errEl.style.display = 'block';
      }
      return;
    }

    const isOff = presetId === 'off' || presetId === 'approved_off';
    const payload = {
      phone,
      dates,
      siteId: siteId === 'ALL' ? 'Devasya' : siteId,
      graceMinutes,
      isOff,
      offKind: presetId === 'approved_off' ? 'approved_off' : 'weekly_off',
      viewStartDate: dates[0]
    };
    if (presetId !== 'custom') {
      payload.presetId = presetId;
    } else {
      payload.shiftStart = shiftStart;
      payload.shiftEnd = shiftEnd;
    }

    if (btn) btn.disabled = true;
    try {
      const res = await fetch(`${this.apiBase}/api/admin/shifts/roster`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const listEl = document.getElementById('admin-shift-board-list');
        if (listEl && data.board) listEl.innerHTML = this.renderShiftBoardHtml(data.board);
      } else if (errEl) {
        errEl.innerText = `⚠️ ${data.error || 'Failed to save shift schedule.'}`;
        errEl.style.display = 'block';
      }
    } catch {
      if (errEl) {
        errEl.innerText = '⚠️ Connection error saving roster.';
        errEl.style.display = 'block';
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // --- ADMIN CLIENT LOGS INSPECTOR ---
  openAdminClientLogs(phone, name = '') {
    this.activeClientLogPhone = phone;
    const titleEl = document.getElementById('client-logs-title');
    if (titleEl) titleEl.innerText = `🐞 Device Logs — ${name || phone}`;
    document.getElementById('modal-client-logs').style.display = 'flex';
    this.refreshActiveClientLogs();
  }

  closeClientLogsModal() {
    document.getElementById('modal-client-logs').style.display = 'none';
    this.activeClientLogPhone = null;
  }

  async refreshActiveClientLogs() {
    if (!this.activeClientLogPhone) return;
    const metaEl = document.getElementById('client-logs-device-meta');
    const streamEl = document.getElementById('client-logs-stream');
    if (streamEl) streamEl.innerHTML = '<p style="color: var(--text-muted); font-size: 12px;">Loading logs...</p>';

    try {
      const res = await fetch(`${this.apiBase}/api/admin/client-logs?phone=${encodeURIComponent(this.activeClientLogPhone)}&limit=120`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();
      const d = data.device;
      if (metaEl) {
        metaEl.innerHTML = d
          ? `<div><strong>${this.escHtml(`${d.manufacturer || ''} ${d.model || ''}`.trim() || 'Unknown Device')}</strong> (${this.escHtml(d.platform || 'android')})</div>
             <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Android ${this.escHtml(d.osVersion || '?')} (SDK ${this.escHtml(d.androidSDKVersion ?? '?')}) • WebView ${this.escHtml(d.webViewVersion || '?')} • App v${this.escHtml(d.appVersion || '?')}</div>
             <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Last seen: ${this.formatDateTimeShort(d.lastSeenAt)} • Stored: ${d.totalLogsStored || 0} • Errors: ${d.totalErrors || 0}</div>`
          : 'No device telemetry uploaded yet from this employee.';
      }

      const logs = data.logs || [];
      if (!logs.length) {
        if (streamEl) streamEl.innerHTML = '<p style="color: var(--text-muted); font-size: 12px; padding: 12px 0; text-align: center;">No logs uploaded for this device yet.</p>';
        return;
      }
      if (streamEl) {
        streamEl.innerHTML = logs.map(l => `
          <div class="log-entry-row level-${this.escHtml(l.level || 'info')}">
            <div style="display: flex; justify-content: space-between; font-size: 10px; color: var(--text-muted); margin-bottom: 2px;">
              <strong>[${this.escHtml((l.level || 'info').toUpperCase())}] ${this.escHtml(l.tag || 'APP')} • v${this.escHtml(l.appVersion || '?')}</strong>
              <span>${this.formatDateTimeShort(l.ts || l.serverTs)}</span>
            </div>
            <div>${this.escHtml(l.message || '')}</div>
          </div>
        `).join('');
      }
    } catch {
      if (streamEl) streamEl.innerHTML = '<p style="color: var(--danger); font-size: 12px;">Failed to load logs from server.</p>';
    }
  }

  // --- PUNCH & OFFLINE RETRY QUEUE ---
  requestPunch(action) {
    if (!this.isInsideGeofence) {
      if (action === 'LOGOUT' && this.activeShift) {
        alert('You are outside the workplace boundary! If you forgot to punch out before leaving, ask your Admin/Supervisor in person to close your shift.');
      } else {
        alert('You must be within the authorized workplace site boundary to punch attendance!');
      }
      return;
    }
    if (action === 'LOGIN') {
      const siteLabel = this.activeSite?.shortName || this.activeSite?.name || 'Workplace';
      const nowStr = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      this.openConfirmModal({
        icon: '🟢',
        iconBg: 'rgba(5, 150, 105, 0.12)',
        iconColor: '#059669',
        title: 'Confirm Punch In (ड्यूटी शुरू करें)',
        message: `Punch In at ${siteLabel} (${nowStr})?`,
        confirmText: '✅ Confirm Punch In',
        confirmBg: '#059669',
        onConfirm: () => this.executePunch('LOGIN')
      });
      return;
    }
    if (action === 'LOGOUT') {
      if (!this.activeShift) {
        alert('No active shift found. Please punch in first.');
        return;
      }
      const diffMs = Date.now() - this.activeShift.loginTimestamp;
      const diffHours = diffMs / 3600000;
      const diffMin = Math.round(diffMs / 60000);
      const hoursStr = `${Math.floor(diffMin / 60)}h ${diffMin % 60}m`;

      if (diffHours < 4.0) {
        this.openWarningModal({
          icon: '🚨',
          title: 'चेतावनी: 4 घंटे से कम ड्यूटी (No Pay Warning)',
          message: 'आप लॉगिन के 4 घंटे के भीतर लॉगआउट कर रहे हैं। 4 घंटे से कम ड्यूटी पर <strong>कोई वेतन नहीं (NO PAY / ABSENT)</strong> मान्य होगा।',
          elapsed: hoursStr,
          tier: 'Policy: No Pay / Absent (शून्य वेतन)',
          confirmText: 'लॉगआउट करें (No Pay)'
        });
      } else if (diffHours < 7.0) {
        this.openWarningModal({
          icon: '⚠️',
          title: 'हाफ डे सूचना (Half Day Notice)',
          message: 'आपकी ड्यूटी 4 घंटे से अधिक किंतु 7 घंटे से कम हुई है। <strong>हाफ डे (HALF DAY)</strong> गिना जाएगा।',
          elapsed: hoursStr,
          tier: 'Policy: Half Day (0.5 वेतन)',
          confirmText: 'हाफ डे लॉगआउट करें'
        });
      } else if (diffHours < 8.0) {
        this.openWarningModal({
          icon: '⏱️',
          title: 'समय पूर्व लॉगआउट (Early Logout Reminder)',
          message: 'आपकी शिफ्ट लगभग पूरी होने वाली है। कृपया पूरी निर्धारित शिफ्ट समाप्त करके ही लॉगआउट करें।',
          elapsed: hoursStr,
          tier: 'Policy: Early Logout (समय पूर्व)',
          confirmText: 'लॉगआउट जारी रखें'
        });
      } else {
        this.openWarningModal({
          icon: '✅',
          title: 'शिफ्ट संपन्न (Shift Completed)',
          message: 'आपकी पूरी निर्धारित ड्यूटी सफलतापूर्वक संपन्न हो चुकी है। क्या आप लॉगआउट करना चाहते हैं?',
          elapsed: hoursStr,
          tier: 'Policy: Full Day (1.0 पूरा दिन)',
          confirmText: 'लॉगआउट करें'
        });
      }
    }
  }

  openWarningModal(config) {
    document.getElementById('modal-icon').innerText = config.icon;
    document.getElementById('modal-title').innerText = config.title;
    document.getElementById('modal-message').innerHTML = config.message;
    document.getElementById('modal-elapsed-value').innerText = config.elapsed;
    document.getElementById('modal-tier-tag').innerText = config.tier;
    const confirmBtn = document.getElementById('modal-confirm-btn');
    confirmBtn.innerText = config.confirmText;
    confirmBtn.onclick = () => {
      this.closeModal();
      this.executePunch('LOGOUT');
    };
    document.getElementById('modal-warning').style.display = 'flex';
  }

  closeModal() {
    document.getElementById('modal-warning').style.display = 'none';
  }

  openConfirmModal({ icon = '📍', iconBg = 'rgba(37, 99, 235, 0.12)', iconColor = '#1D4ED8', title = 'Confirm Action', message = '', confirmText = 'Confirm', confirmBg = '#059669', onConfirm = null } = {}) {
    const modal = document.getElementById('modal-action-confirm');
    const iconEl = document.getElementById('confirm-modal-icon');
    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const okBtn = document.getElementById('confirm-modal-ok');
    if (!modal || !okBtn) {
      if (confirm(`${title}\n\n${message}`) && typeof onConfirm === 'function') onConfirm();
      return;
    }
    if (iconEl) {
      iconEl.innerText = icon;
      iconEl.style.background = iconBg;
      iconEl.style.color = iconColor;
    }
    if (titleEl) titleEl.innerText = title;
    if (msgEl) msgEl.innerText = message;
    okBtn.innerText = confirmText;
    okBtn.style.background = confirmBg;
    okBtn.disabled = false;
    okBtn.onclick = async () => {
      okBtn.disabled = true;
      this.closeConfirmModal();
      if (typeof onConfirm === 'function') await onConfirm();
    };
    modal.style.display = 'flex';
  }

  closeConfirmModal() {
    const modal = document.getElementById('modal-action-confirm');
    if (modal) modal.style.display = 'none';
  }

  getPendingAttendanceQueue() {
    try {
      const parsed = JSON.parse(localStorage.getItem('app_pending_events') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  savePendingAttendanceQueue(queue) {
    const clean = Array.isArray(queue) ? queue : [];
    this.writeDurableKey('app_pending_events', clean);
    return clean;
  }

  migrateLegacyPendingPunches() {
    let legacy = [];
    try { legacy = JSON.parse(localStorage.getItem('app_pending_punches') || '[]'); } catch {}
    if (!Array.isArray(legacy) || !legacy.length) return;
    const cur = this.getPendingAttendanceQueue();
    const seen = new Set(cur.map(i => i?.payload?.clientEventId).filter(Boolean));
    for (const p of legacy) {
      if (p && (!p.clientEventId || !seen.has(p.clientEventId))) {
        cur.push({ kind: 'punch', payload: { ...p, offlineSync: true } });
      }
    }
    this.savePendingAttendanceQueue(cur);
    this.removeDurableKey('app_pending_punches');
  }

  enqueuePendingAttendanceEvent(kind, payload) {
    const queue = this.getPendingAttendanceQueue();
    queue.push({ kind, payload: { ...payload, offlineSync: true } });
    this.savePendingAttendanceQueue(queue);
    this.updateSyncBanner();
  }

  updateSyncBanner() {
    const banner = document.getElementById('emp-sync-banner');
    const txt = document.getElementById('emp-sync-banner-text');
    if (!banner || !txt) return;

    this.migrateLegacyPendingPunches();
    const events = this.getPendingAttendanceQueue();
    let taskUpds = [];
    try { taskUpds = JSON.parse(localStorage.getItem('app_pending_task_updates') || '[]'); } catch {}
    const totalPending = events.length + (Array.isArray(taskUpds) ? taskUpds.length : 0);

    if (totalPending > 0) {
      banner.style.display = 'flex';
      txt.innerText = `⏳ ${totalPending} offline update(s) saved locally — waiting to sync`;
    } else if (this.tasksOfflineMode) {
      banner.style.display = 'flex';
      txt.innerText = '📴 Offline mode — showing cached tasks from phone';
    } else {
      banner.style.display = 'none';
    }
  }

  async syncOfflineAndServerState() {
    if (this._syncInFlight || !this.sessionToken || !this.currentEmployee) return;
    this._syncInFlight = true;
    try {
      await this.flushPendingAttendanceEvents();
      await this.flushPendingTaskUpdates();
      this.updateSyncBanner();
      if (this.getPendingAttendanceQueue().length === 0) {
        await this.syncActiveShiftFromServer();
      }
    } finally {
      this._syncInFlight = false;
    }
  }

  async syncOfflineQueues() {
    return this.syncOfflineAndServerState();
  }

  async flushPendingTaskUpdates() {
    if (!this.sessionToken) return;
    let queue = [];
    try { queue = JSON.parse(localStorage.getItem('app_pending_task_updates') || '[]'); } catch {}
    if (!Array.isArray(queue) || !queue.length) return;

    const remaining = [];
    let syncedAny = false;
    for (const item of queue) {
      try {
        const res = await this.postJsonWithUploadProgress(
          `/api/tasks/${encodeURIComponent(item.taskId)}/update`,
          item,
          null,
          item.imageBase64 ? 35000 : 10000
        );
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 408 && res.status !== 429)) {
          if (res.ok) syncedAny = true;
        } else {
          remaining.push(item);
        }
      } catch {
        remaining.push(item);
      }
    }
    this.writeDurableKey('app_pending_task_updates', remaining);
    if (syncedAny) this.loadMyTasks();
  }

  async postWithFailover(path, payloadObj) {
    const body = JSON.stringify(payloadObj);
    const attempt = async (baseUrl, timeoutMs) => {
      const controller = new AbortController();
      const tId = setTimeout(() => controller.abort(new Error('Request timeout')), timeoutMs);
      try {
        return await fetch(`${baseUrl}${path}`, {
          method: 'POST',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body,
          signal: controller.signal
        });
      } finally {
        clearTimeout(tId);
      }
    };
    try {
      return await attempt(this.apiBase, 10000);
    } catch (firstErr) {
      const altBase = this.apiBase === PRIMARY_API ? LOCAL_API : PRIMARY_API;
      try {
        const altRes = await attempt(altBase, 4000);
        if (altRes) this.apiBase = altBase;
        return altRes;
      } catch {
        throw firstErr;
      }
    }
  }

  async flushPendingAttendanceEvents() {
    if (!this.sessionToken) return;
    this.migrateLegacyPendingPunches();
    const queue = this.getPendingAttendanceQueue();
    if (!queue.length) return;

    const syncedIds = [];
    let stopAt = queue.length;
    for (let i = 0; i < queue.length; i++) {
      const entry = queue[i];
      const endpoint = entry?.kind === 'break' ? '/api/attendance/break' : '/api/attendance/punch';
      const bodyPayload = { ...(entry?.payload || entry), offlineSync: true };
      try {
        const res = await this.postWithFailover(endpoint, bodyPayload);
        if (res.status === 401) {
          stopAt = i;
          this.handleUnauthorized();
          break;
        }
        const isTerminalClientReject = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
        if (res.ok || isTerminalClientReject) {
          if (res.ok && bodyPayload.clientEventId) syncedIds.push(bodyPayload.clientEventId);
          continue;
        }
        stopAt = i;
        break;
      } catch {
        stopAt = i;
        break;
      }
    }

    const remaining = stopAt < queue.length ? queue.slice(stopAt) : [];
    this.savePendingAttendanceQueue(remaining);
    if (syncedIds.length) this.markLocalEventsSynced(syncedIds);
  }

  async flushPendingPunches() {
    return this.flushPendingAttendanceEvents();
  }

  async executePunch(action) {
    if (this._punchInFlight) return;
    this._punchInFlight = true;
    const targetBtn = document.getElementById(action === 'LOGIN' ? 'btn-punch-in' : 'btn-punch-out');
    const origBtnHtml = targetBtn ? targetBtn.innerHTML : '';
    if (targetBtn) {
      targetBtn.disabled = true;
      targetBtn.innerHTML = `<span class="btn-icon">⏳</span><span class="btn-text">${action === 'LOGIN' ? 'SAVING PUNCH IN...' : 'SAVING PUNCH OUT...'}</span>`;
    }

    const nowPunch = new Date();
    const istPunch = this.getISTParts(nowPunch);
    const payload = {
      clientEventId: 'PUNCH_' + nowPunch.getTime() + '_' + Math.random().toString(36).slice(2, 7),
      offlineSync: false,
      action,
      company: this.currentEmployee.company || 'sw',
      employeeName: this.currentEmployee.name,
      phone: this.currentEmployee.phone,
      deviceId: this.deviceId,
      siteId: this.activeSite.id || '',
      siteName: this.activeSite.name,
      lat: this.userCoords.lat,
      lng: this.userCoords.lng,
      timestamp: nowPunch.toISOString()
    };

    const tryPunchPost = async (baseUrl, timeoutMs) => {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(new Error('Network request timed out')), timeoutMs);
      try {
        return await fetch(`${baseUrl}/api/attendance/punch`, {
          method: 'POST',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload),
          signal: controller.signal
        });
      } finally {
        clearTimeout(id);
      }
    };

    let serverSuccess = false;
    let punchResponse = null;
    try {
      let response;
      try {
        response = await tryPunchPost(this.apiBase, 12000);
      } catch (firstErr) {
        const altBase = this.apiBase === PRIMARY_API ? LOCAL_API : PRIMARY_API;
        try {
          response = await tryPunchPost(altBase, 4000);
          if (response) this.apiBase = altBase;
        } catch {
          throw firstErr;
        }
      }
      if (response.status === 401) {
        this._punchInFlight = false;
        if (targetBtn) targetBtn.innerHTML = origBtnHtml;
        this.updateButtonStates();
        this.handleUnauthorized();
        return;
      }
      if (response.ok) {
        serverSuccess = true;
        try { punchResponse = await response.json(); } catch {}
      }
    } catch (err) {
      this.logDiag('warn', 'PUNCH_OFFLINE', `${action} queued offline: ${err?.message || 'network timeout'}`);
    } finally {
      this._punchInFlight = false;
      if (targetBtn) targetBtn.innerHTML = origBtnHtml;
    }

    if (!serverSuccess) {
      this.enqueuePendingAttendanceEvent('punch', payload);
    }

    if (action === 'LOGIN') {
      this.shiftTiming = punchResponse?.timing || null;
      this.activeBreak = null;
      this.totalBreakMinutes = 0;
      this.activeShift = {
        date: istPunch.dateStr,
        loginTimestamp: nowPunch.getTime(),
        loginTimeStr: istPunch.hmStr,
        siteName: this.activeSite.shortName,
        shiftTiming: this.shiftTiming,
        activeBreak: null,
        totalBreakMinutes: 0
      };
      this.writeDurableKey('app_active_shift', this.activeShift);
      if (punchResponse?.resultType !== 'DUPLICATE_LOGIN') {
        this.recordLocalShiftStart({
          clientEventId: payload.clientEventId,
          siteName: this.activeSite.shortName,
          timestampIso: payload.timestamp,
          synced: serverSuccess
        });
      }
      this.logDiag('info', 'PUNCH_IN', `${this.activeSite.shortName} (${serverSuccess ? 'online' : 'offline'})`, this.shiftTiming);
      this.startDutyTimer();
      if (serverSuccess) {
        setTimeout(() => this.loadMyTasks(), 600);
      }

      if (serverSuccess && punchResponse?.resultType === 'DUPLICATE_LOGIN') {
        alert(`⚠️ Already Punched In on Server!\nSynced active shift for ${this.currentEmployee.name}.`);
      } else if (serverSuccess) {
        const lateNote = this.shiftTiming?.isLate ? `\n⏰ Late Arrival: +${this.shiftTiming.lateMinutes}m` : '';
        alert(`✅ PUNCH IN Recorded!\nName: ${this.currentEmployee.name}\nSite: ${this.activeSite.shortName}\nTime: ${this.activeShift.loginTimeStr}${lateNote}\n\nBroadcast sent to WhatsApp group!`);
      } else {
        alert(`📴 PUNCH IN Saved Offline (61-day Ledger)!\nName: ${this.currentEmployee.name}\nSite: ${this.activeSite.shortName}\nTime: ${this.activeShift.loginTimeStr}\n\nServer unreachable — will auto-sync automatically when connection returns.`);
      }
    } else if (action === 'LOGOUT') {
      const finalBreaks = Number(this.totalBreakMinutes || 0);
      this.recordLocalShiftEnd({
        clientEventId: payload.clientEventId,
        siteName: this.activeSite.shortName,
        timestampIso: payload.timestamp,
        totalBreakMinutes: finalBreaks,
        synced: serverSuccess
      });
      this.logDiag('info', 'PUNCH_OUT', `${this.activeSite.shortName} (${serverSuccess ? 'online' : 'offline'})`, punchResponse?.timing);
      this.stopDutyTimer();
      if (serverSuccess) {
        const earlyNote = punchResponse?.timing?.isEarlyLeave ? `\n⚠️ Early Leave: -${punchResponse.timing.earlyLeaveMinutes}m` : '';
        alert(`🏁 PUNCH OUT Recorded!\nGreat work today, ${this.currentEmployee.name}!${earlyNote}`);
      } else {
        alert(`📴 PUNCH OUT Saved Offline (61-day Ledger)!\nName: ${this.currentEmployee.name}\nSite: ${this.activeSite.shortName}\n\nServer unreachable — will auto-sync automatically when connection returns.`);
      }
    }
    this.updateButtonStates();
    this.flushDiagLogs();
  }

  // --- ADMIN PIN ACCESS (SERVER-VERIFIED) ---
  onSecretHeaderTap() {
    const now = Date.now();
    if (now - this.lastSecretTap < 600) {
      this.secretTapCount++;
      if (this.secretTapCount >= 5) {
        this.secretTapCount = 0;
        this.promptAdminAccess();
      }
    } else {
      this.secretTapCount = 1;
    }
    this.lastSecretTap = now;
  }

  async promptAdminAccess() {
    this.closeSettings();
    let phone = (this.currentEmployee?.phone || '').replace(/\D/g, '').slice(-10);
    if (!ADMIN_PHONES.includes(phone)) {
      const enteredPhone = prompt('🛡️ Admin Access (Step 1/2)\nEnter 10-digit Admin mobile number:');
      if (!enteredPhone) return;
      phone = enteredPhone.replace(/\D/g, '').slice(-10);
    }
    const pin = prompt('🔒 Admin Access (Step 1/2)\nEnter Admin PIN:');
    if (!pin) return;

    try {
      const step1Res = await fetch(`${this.apiBase}/api/admin/send-2fa-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, pin: pin.trim() })
      });
      const step1Data = await step1Res.json();
      if (!step1Res.ok || !step1Data.success) {
        alert(`❌ ${step1Data.error || 'Admin PIN or number rejected.'}`);
        return;
      }

      const otp = prompt('📲 Admin 2FA Code (Step 2/2)\nEnter the 6-digit verification code sent to your WhatsApp:');
      if (!otp) return;

      const res = await fetch(`${this.apiBase}/api/admin/verify-2fa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone,
          pin: pin.trim(),
          otp: otp.trim(),
          deviceId: this.deviceId
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.token) {
        alert(`❌ ${data.error || '2FA verification failed.'}`);
        return;
      }

      this.sessionToken = data.token;
      this.currentEmployee = {
        ...(this.currentEmployee || {}),
        phone: data.phone,
        name: data.name || this.currentEmployee?.name || 'Admin',
        role: 'admin',
        company: 'all',
        token: data.token
      };
      localStorage.setItem('app_auth_session', JSON.stringify(this.currentEmployee));
      localStorage.setItem('app_last_company', 'sw');
      await this.syncNativeSiteCheckState();
      this.syncNativeBrand('sw');
      this.initPushNotifications();
      this.showAdminDashboard();
      this.checkForUpdates();
    } catch {
      alert('⚠️ Could not reach server for Admin 2FA verification.');
    }
  }

  openSettings() {
    this.updateAppearanceButtons();
    document.getElementById('modal-settings').style.display = 'flex';
  }

  initAppearance() {
    const pref = localStorage.getItem('app_appearance') || 'auto';
    this.applyAppearance(pref);
    if (!this._appearanceMediaBound && window.matchMedia) {
      this._appearanceMediaBound = true;
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => {
        if ((localStorage.getItem('app_appearance') || 'auto') === 'auto') {
          this.applyAppearance('auto');
        }
      };
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
      else if (typeof mq.addListener === 'function') mq.addListener(onChange);
    }
  }

  setAppearance(mode) {
    const safe = ['auto', 'light', 'dark', 'amoled'].includes(mode) ? mode : 'auto';
    this.writeDurableKey('app_appearance', safe);
    this.applyAppearance(safe);
  }

  applyAppearance(pref) {
    const safePref = ['auto', 'light', 'dark', 'amoled'].includes(pref) ? pref : 'auto';
    let resolved = safePref;
    if (safePref === 'auto') {
      resolved = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-appearance', resolved);
    document.documentElement.setAttribute('data-appearance-pref', safePref);
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', resolved === 'amoled' ? '#000000' : (resolved === 'dark' ? '#0F172A' : '#F3F4F6'));
    this.updateAppearanceButtons();
  }

  updateAppearanceButtons() {
    const pref = localStorage.getItem('app_appearance') || 'auto';
    document.querySelectorAll('#appearance-selector .appearance-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === pref);
    });
  }
  closeSettings() {
    document.getElementById('modal-settings').style.display = 'none';
  }

  showPendingOtaChangelog() {
    try {
      const raw = localStorage.getItem('app_ota_changelog');
      if (!raw) return;
      const entry = JSON.parse(raw);
      if (!entry || entry.version !== APP_WEB_VERSION) return;
      localStorage.removeItem('app_ota_changelog');
      if (entry.channel === 'internal' && entry.notes) {
        setTimeout(() => {
          alert(`🧪 Internal Beta Updated (v${entry.version})\n\nWhat's Updated:\n${entry.notes}`);
        }, 450);
      } else {
        this.showPushToast('App Updated', `Updated to v${entry.version} with performance and stability improvements.`, {});
      }
    } catch {
      try { localStorage.removeItem('app_ota_changelog'); } catch {}
    }
  }

  async checkForUpdates(manual = false) {
    let channelLabel = 'stable';
    let lastData = null;
    try {
      const res = await fetch(`${this.apiBase}/api/app/version?current=${APP_VERSION}`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      lastData = data;
      if (data?.channel) channelLabel = data.channel;
      if (data && data.hasUpdate && this.isNewerVersion(data.latestVersion, APP_VERSION)) {
        const directUrl = data.fallbackApkUrl || `${this.apiBase}/downloads/attendance-latest.apk`;
        const isPrivateGitHub = data.apkDownloadUrl && data.apkDownloadUrl.includes('github.com/githubuser45566/attendance-checkin');
        const serverUrl = data.apkDownloadUrl && !isPrivateGitHub
          ? data.apkDownloadUrl
          : directUrl;
        this.latestApkUrl = serverUrl;
        const notesEl = document.getElementById('update-modal-notes');
        document.getElementById('update-modal-title').innerText = data.channel === 'internal'
          ? `🧪 Internal Beta v${data.latestVersion} Available!`
          : `New Update v${data.latestVersion} Available!`;
        if (notesEl) {
          notesEl.style.textAlign = data.channel === 'internal' ? 'left' : 'center';
          notesEl.innerText = data.channel === 'internal'
            ? (data.releaseNotes || `Internal beta v${data.latestVersion} is ready for testing.`)
            : 'A new version of Smart Attendance is available with performance and stability improvements.';
        }
        document.getElementById('update-version-tag').innerText = `Version: v${data.latestVersion}`;
        document.getElementById('update-progress-wrap').style.display = 'none';
        document.getElementById('update-error-box').style.display = 'none';
        if (manual) this.closeSettings();
        document.getElementById('modal-update').style.display = 'flex';
        return;
      }
    } catch {
      if (manual) {
        alert('⚠️ Could not reach update server.');
        return;
      }
    }
    const otaApplied = await this.checkOtaWebUpdate(manual);
    if (manual && !otaApplied) {
      if (channelLabel === 'internal' && lastData?.releaseNotes) {
        alert(`✅ Up to date (v${APP_WEB_VERSION}, channel: internal)\n\nWhat's in this Beta:\n${lastData.releaseNotes}`);
      } else {
        alert(`✅ You are already on the latest version (v${APP_WEB_VERSION}).`);
      }
    }
  }

  async checkOtaWebUpdate(manual = false) {
    if (this._otaChecking) return false;
    const updater = window.Capacitor?.Plugins?.InAppUpdater;
    if (!updater || typeof updater.installWebBundle !== 'function') return false;

    this._otaChecking = true;
    try {
      const res = await fetch(`${this.apiBase}/ota/www-manifest.json`, {
        headers: this.getAuthHeaders()
      });
      if (!res.ok) return false;
      const manifest = await res.json();
      if (!manifest || !manifest.webVersion) return false;
      if (!this.isNewerVersion(manifest.webVersion, APP_WEB_VERSION)) return false;
      if (Number(manifest.minNativeVersionCode || 0) > NATIVE_VERSION_CODE) return false;
      const failKey = `app_ota_fail_count:${manifest.webVersion}`;
      const failCount = manual ? 0 : (parseInt(localStorage.getItem(failKey) || '0', 10) || 0);
      if (failCount >= 3) return false;

      const bundleUrl = manifest.bundleUrl || `${this.apiBase}/ota/www-bundle.zip`;
      this.logDiag('info', 'OTA_WEB', `Applying web update ${APP_WEB_VERSION} -> ${manifest.webVersion}`);
      try {
        try {
          localStorage.setItem('app_ota_changelog', JSON.stringify({
            version: manifest.webVersion,
            channel: manifest.channel || 'stable',
            notes: manifest.notes || ''
          }));
        } catch {}
        await updater.installWebBundle({
          url: bundleUrl,
          version: manifest.webVersion,
          sha256: manifest.sha256 || ''
        });
        localStorage.removeItem(failKey);
        return true;
      } catch (otaErr) {
        try { localStorage.removeItem('app_ota_changelog'); } catch {}
        localStorage.setItem(failKey, String(failCount + 1));
        throw otaErr;
      }
    } catch (err) {
      this.logDiag('warn', 'OTA_WEB', err?.message || 'OTA check skipped');
      return false;
    } finally {
      this._otaChecking = false;
    }
  }

  isNewerVersion(remoteVer, localVer) {
    const parse = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
    const a = parse(remoteVer);
    const b = parse(localVer);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const av = a[i] || 0;
      const bv = b[i] || 0;
      if (av > bv) return true;
      if (av < bv) return false;
    }
    return false;
  }

  closeUpdateModal() {
    document.getElementById('modal-update').style.display = 'none';
  }

  async startUpdateDownload() {
    const url = this.latestApkUrl || `${this.apiBase}/downloads/attendance-latest.apk`;
    const updater = window.Capacitor?.Plugins?.InAppUpdater;
    const errBox = document.getElementById('update-error-box');
    const progWrap = document.getElementById('update-progress-wrap');
    const progText = document.getElementById('update-progress-text');
    const progBar = document.getElementById('update-progress-bar');
    const btnNow = document.getElementById('btn-update-now');
    const btnLater = document.getElementById('btn-update-later');

    if (errBox) errBox.style.display = 'none';

    if (updater && typeof updater.downloadAndInstall === 'function') {
      let listener = null;
      try {
        if (btnNow) {
          btnNow.disabled = true;
          btnNow.innerText = '⏳ Downloading...';
        }
        if (btnLater) btnLater.disabled = true;
        if (progWrap) progWrap.style.display = 'block';
        if (progText) progText.innerText = 'Connecting to update server...';
        if (progBar) progBar.style.width = '0%';

        if (typeof updater.addListener === 'function') {
          listener = await updater.addListener('updateProgress', ev => {
            const pct = Math.max(0, Math.min(100, Number(ev?.percent || 0)));
            if (progBar) progBar.style.width = `${pct}%`;
            if (progText) progText.innerText = pct < 100 ? `Downloading update... ${pct}%` : 'Opening installer...';
          });
        }

        const result = await updater.downloadAndInstall({ url });
        if (result && result.needsPermission) {
          if (errBox) {
            errBox.innerText = result.message || 'Allow Install Unknown Apps for Smart Attendance, then tap Update Now again.';
            errBox.style.display = 'block';
          }
          if (progWrap) progWrap.style.display = 'none';
        }
      } catch (err) {
        this.logDiag('error', 'UPDATER', err?.message || 'Update install failed');
        if (errBox) {
          errBox.innerText = `⚠️ ${err?.message || 'Could not download update in app.'}`;
          errBox.style.display = 'block';
        }
      } finally {
        if (listener && typeof listener.remove === 'function') {
          try { await listener.remove(); } catch {}
        }
        if (btnNow) {
          btnNow.disabled = false;
          btnNow.innerText = '⬇️ Update Now';
        }
        if (btnLater) btnLater.disabled = false;
      }
      return;
    }

    window.open(url, '_system') || (window.location.href = url);
  }

  // --- ADMIN-ONLY SHIFT COMPLETION / CLOSURE WITH CUSTOM DATE & TIME ---
  openAdminCloseShiftModal(idx) {
    if (!this.isCurrentUserAdmin()) {
      alert('Only Admins are authorized to close or edit employee shifts.');
      return;
    }
    const shift = (this._adminClosableShifts || [])[idx];
    if (!shift) return;
    this._closingShiftTarget = shift;
    const isMissingLogin = shift.missingField === 'login' || (!shift.loginTime && Boolean(shift.logoutTime));

    const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
    const istToday = istNow.toISOString().slice(0, 10);
    const istTime = istNow.toISOString().slice(11, 16);

    let defaultTime = istTime;
    let defaultDate = shift.startDate || shift.endDate || istToday;
    if (isMissingLogin) {
      const outHm = (shift.logoutTime || '18:00').slice(0, 5);
      defaultTime = /^\d{2}:\d{2}$/.test(shift.scheduledStart || '') ? shift.scheduledStart : '09:00';
      defaultDate = shift.endDate || shift.startDate || istToday;
      if (/^\d{2}:\d{2}$/.test(outHm) && defaultTime > outHm) {
        const dt = new Date(`${defaultDate}T00:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() - 1);
        defaultDate = dt.toISOString().slice(0, 10);
      }
    } else {
      const loginHm = (shift.loginTime || '09:00').slice(0, 5);
      defaultTime = /^\d{2}:\d{2}$/.test(shift.scheduledEnd || '') ? shift.scheduledEnd : istTime;
      defaultDate = shift.startDate || istToday;
      if (/^\d{2}:\d{2}$/.test(defaultTime) && /^\d{2}:\d{2}$/.test(loginHm) && defaultTime < loginHm) {
        const dt = new Date(`${defaultDate}T00:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + 1);
        defaultDate = dt.toISOString().slice(0, 10);
      }
    }

    const titleEl = document.getElementById('admin-close-modal-title');
    const dateLabelEl = document.getElementById('admin-close-date-label');
    const timeLabelEl = document.getElementById('admin-close-time-label');
    const siteLabelEl = document.getElementById('admin-close-site-label');
    const bcastLabelEl = document.getElementById('admin-close-broadcast-label');
    const metaEl = document.getElementById('admin-close-meta');
    const dateEl = document.getElementById('admin-close-date');
    const timeEl = document.getElementById('admin-close-time');
    const siteEl = document.getElementById('admin-close-site');
    const reasonEl = document.getElementById('admin-close-reason');
    const broadcastEl = document.getElementById('admin-close-broadcast');
    const errEl = document.getElementById('admin-close-error');

    if (titleEl) titleEl.innerText = isMissingLogin ? '🕒 Fill Missing Log In' : '🕒 Close / Fill Log Out';
    if (dateLabelEl) dateLabelEl.innerText = isMissingLogin ? 'Login Date:' : 'Logout Date:';
    if (timeLabelEl) timeLabelEl.innerText = isMissingLogin ? 'Login Time:' : 'Logout Time:';
    if (siteLabelEl) siteLabelEl.innerText = isMissingLogin ? 'Login Site (optional):' : 'Logout Site (optional):';
    if (bcastLabelEl) bcastLabelEl.innerText = isMissingLogin ? '📢 Send shift completed broadcast to WhatsApp group' : '📢 Send punch-out broadcast to WhatsApp group';

    if (metaEl) {
      const geoObj = isMissingLogin ? (shift.logoutGeofence || shift.loginGeofence) : (shift.loginGeofence || shift.logoutGeofence);
      const site = geoObj?.siteName ? ` @ ${geoObj.siteName}` : '';
      if (isMissingLogin) {
        const outHm = (shift.logoutTime || '--:--').slice(0, 5);
        const sched = shift.scheduledStart ? ` • Scheduled Start: ${shift.scheduledStart}` : '';
        metaEl.innerHTML = `<strong>${this.escHtml(shift.name || shift.phone || 'Employee')}</strong>${this.escHtml(site)}<br>Logout Recorded: <strong>${this.escHtml(shift.endDate || istToday)} ${this.escHtml(outHm)}</strong>${this.escHtml(sched)}`;
      } else {
        const loginHm = (shift.loginTime || '09:00').slice(0, 5);
        const sched = shift.scheduledEnd ? ` • Scheduled End: ${shift.scheduledEnd}` : '';
        metaEl.innerHTML = `<strong>${this.escHtml(shift.name || shift.phone || 'Employee')}</strong>${this.escHtml(site)}<br>Login: <strong>${this.escHtml(shift.startDate || istToday)} ${this.escHtml(loginHm)}</strong>${this.escHtml(sched)}`;
      }
    }
    if (dateEl) dateEl.value = defaultDate;
    if (timeEl) timeEl.value = defaultTime;
    if (siteEl) {
      const siteOpts = Object.values(SITES).map(s => `<option value="${this.escHtml(s.id)}">${this.escHtml(s.shortName || s.name)}</option>`).join('');
      siteEl.innerHTML = `<option value="">Same as Recorded / Assigned Site</option>${siteOpts}`;
      const preselect = shift.loginGeofence?.siteKey || shift.logoutGeofence?.siteKey || shift.assignedSite || '';
      siteEl.value = SITES[preselect] ? preselect : '';
    }
    if (reasonEl) reasonEl.value = isMissingLogin ? 'Admin added missing login' : 'Admin closed (forgot punch out)';
    if (broadcastEl) broadcastEl.checked = true;
    if (errEl) {
      errEl.style.display = 'none';
      errEl.innerText = '';
    }

    this.updateAdminClosePreview();
    const modal = document.getElementById('modal-admin-close-shift');
    if (modal) modal.style.display = 'flex';
  }

  updateAdminClosePreview() {
    const previewEl = document.getElementById('admin-close-preview');
    const errEl = document.getElementById('admin-close-error');
    const shift = this._closingShiftTarget;
    if (!previewEl || !shift) return;

    const isMissingLogin = shift.missingField === 'login' || (!shift.loginTime && Boolean(shift.logoutTime));
    const inputDate = document.getElementById('admin-close-date')?.value || '';
    const inputTime = document.getElementById('admin-close-time')?.value || '';

    if (!inputDate || !inputTime) {
      previewEl.innerText = isMissingLogin ? 'Select login date and time.' : 'Select logout date and time.';
      return;
    }

    const loginDate = isMissingLogin ? inputDate : (shift.startDate || inputDate);
    const loginTime = isMissingLogin ? inputTime : (shift.loginTime || '00:00').slice(0, 5);
    const logoutDate = isMissingLogin ? (shift.endDate || shift.startDate || inputDate) : inputDate;
    const logoutTime = isMissingLogin ? (shift.logoutTime || '00:00').slice(0, 5) : inputTime;

    const t1 = Date.parse(`${loginDate}T${loginTime}:00+05:30`);
    const t2 = Date.parse(`${logoutDate}T${logoutTime}:00+05:30`);
    if (isNaN(t1) || isNaN(t2) || t2 < t1) {
      previewEl.style.background = '#FEF2F2';
      previewEl.style.color = '#B91C1C';
      previewEl.style.borderColor = '#FECACA';
      previewEl.innerText = '⚠️ Logout date/time cannot be earlier than login time.';
      return;
    }

    const mins = Math.round((t2 - t1) / 60000);
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    let tier = 'Full Day (8h+)';
    if (mins < 240) tier = 'No Pay (<4h)';
    else if (mins < 420) tier = 'Half Day (4h–7h)';
    else if (mins < 480) tier = 'Short Shift (<8h)';

    previewEl.style.background = '#EFF6FF';
    previewEl.style.color = '#1E40AF';
    previewEl.style.borderColor = '#BFDBFE';
    previewEl.innerText = `⏱️ Duration: ${hrs}h ${rem}m • ${tier}`;
    if (errEl) errEl.style.display = 'none';
  }

  closeAdminShiftModal() {
    const modal = document.getElementById('modal-admin-close-shift');
    if (modal) modal.style.display = 'none';
    this._closingShiftTarget = null;
  }

  async deleteAdminIncompleteShift(idx) {
    if (!this.isCurrentUserAdmin()) {
      alert('Unauthorized: Admin access required.');
      return;
    }
    const shift = (this._adminClosableShifts || [])[idx];
    if (!shift) return;
    const dStr = shift.startDate || shift.endDate || '';
    if (!confirm(`Remove incomplete shift for ${shift.name || shift.phone} (${dStr})?\nOnly use this for duplicate or accidental test entries.`)) {
      return;
    }
    try {
      const res = await fetch(`${this.apiBase}/api/admin/shifts/close`, {
        method: 'POST',
        headers: {
          ...this.getAuthHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          action: 'delete',
          shiftKey: shift.shiftKey || '',
          workerName: shift.name || '',
          phone: shift.phone || '',
          startDate: shift.startDate || '',
          endDate: shift.endDate || ''
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        alert(data.error || 'Failed to remove incomplete shift.');
        return;
      }
      this.showPushToast('Entry Removed', `Removed incomplete entry for ${shift.name || shift.phone} (${dStr})`, {});
      await this.loadAdminMuster();
    } catch {
      alert('Network error while removing incomplete entry.');
    }
  }

  async submitAdminCloseShift() {
    if (!this.isCurrentUserAdmin()) {
      alert('Unauthorized: Admin access required.');
      return;
    }
    const shift = this._closingShiftTarget;
    if (!shift) return;

    const isMissingLogin = shift.missingField === 'login' || (!shift.loginTime && Boolean(shift.logoutTime));
    const inputDate = (document.getElementById('admin-close-date')?.value || '').trim();
    const inputTime = (document.getElementById('admin-close-time')?.value || '').trim();
    const logoutSiteId = (document.getElementById('admin-close-site')?.value || '').trim();
    const reason = (document.getElementById('admin-close-reason')?.value || '').trim() || 'Admin Manual Close';
    const sendBroadcast = document.getElementById('admin-close-broadcast')?.checked !== false;
    const errEl = document.getElementById('admin-close-error');
    const btn = document.getElementById('btn-submit-admin-close');

    if (!inputDate || !inputTime) {
      if (errEl) {
        errEl.innerText = isMissingLogin ? 'Please select both login date and time.' : 'Please select both logout date and time.';
        errEl.style.display = 'block';
      }
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerText = '⏳ Saving...';
    }
    if (errEl) errEl.style.display = 'none';

    const payload = {
      shiftKey: shift.shiftKey || '',
      workerName: shift.name,
      phone: shift.phone || '',
      startDate: shift.startDate || '',
      endDate: shift.endDate || '',
      logoutSiteId,
      reason,
      sendBroadcast
    };
    if (isMissingLogin) {
      payload.loginDate = inputDate;
      payload.loginTime = inputTime;
    } else {
      payload.logoutDate = inputDate;
      payload.logoutTime = inputTime;
    }

    try {
      const res = await fetch(`${this.apiBase}/api/admin/shifts/close`, {
        method: 'POST',
        headers: {
          ...this.getAuthHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (errEl) {
          errEl.innerText = data.error || 'Failed to save shift.';
          errEl.style.display = 'block';
        }
        return;
      }

      const closed = data.shift || {};
      this.closeAdminShiftModal();
      const bcastNote = sendBroadcast ? ' • Group notified' : ' • Silent (no broadcast)';
      const timeShown = isMissingLogin
        ? `In ${(closed.loginTime || inputTime).slice(0, 5)}`
        : `Out ${(closed.logoutTime || inputTime).slice(0, 5)}`;
      this.showPushToast(
        'Shift Updated',
        `${closed.name || shift.name}: ${timeShown} (${closed.durationStr || 'Done'})${bcastNote}`,
        {}
      );
      await this.loadAdminMuster();
    } catch {
      if (errEl) {
        errEl.innerText = 'Network error. Please verify server connection and retry.';
        errEl.style.display = 'block';
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerText = '✅ Confirm Close Shift';
      }
    }
  }
}

const app = new AttendanceApp();
window.addEventListener('DOMContentLoaded', () => app.init());
