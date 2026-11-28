// Smart Attendance Native App Controller v1.0.2 (Permanent Static Domain)
// Features: Permanent Ngrok Tunnel, Group-Restricted Mobile OTP Login, In-App Admin Shift Console, Live Duty Timer, GPS Geofencing

const APP_VERSION = '1.0.2';
const PRIMARY_API = 'https://upbeat-greedily-rewire.ngrok-free.dev';
const LOCAL_API = 'http://192.168.1.41:5055';
const WA_TARGET_GROUP_JID = '120363424096526663@g.us';

// Workplace Sites Registry
const SITES = {
  'SW_Office': { id: 'SW_Office', name: 'SW Office, Chander Vihar', shortName: 'SW Office', lat: 28.6341896, lng: 77.2984507, radiusMeters: 120 },
  'Devasya': { id: 'Devasya', name: 'Devasya City Centre, Shahdara', shortName: 'Devasya City Centre', lat: 28.6552641, lng: 77.3000944, radiusMeters: 150 },
  'NPCL_KP4': { id: 'NPCL_KP4', name: 'NPCL KP-4, Greater Noida', shortName: 'NPCL KP-4', lat: 28.4875107, lng: 77.5333647, radiusMeters: 250 },
  'NPCL_KP1': { id: 'NPCL_KP1', name: 'NPCL KP-1, Greater Noida', shortName: 'NPCL KP-1', lat: 28.4683085, lng: 77.5050581, radiusMeters: 250 },
  'NPCL_KP2': { id: 'NPCL_KP2', name: 'NPCL KP-2, Greater Noida', shortName: 'NPCL KP-2', lat: 28.4601248, lng: 77.4924289, radiusMeters: 250 },
  'NPCL_KP3': { id: 'NPCL_KP3', name: 'NPCL KP-3, Greater Noida', shortName: 'NPCL KP-3', lat: 28.4775046, lng: 77.4858642, radiusMeters: 250 },
  'NPCL_Sigma4': { id: 'NPCL_Sigma4', name: 'NPCL Sigma-4, Greater Noida', shortName: 'NPCL Sigma-4', lat: 28.4525252, lng: 77.5600518, radiusMeters: 250 },
  'NPCL_Dadha': { id: 'NPCL_Dadha', name: 'NPCL Dadha / Kasna', shortName: 'NPCL Dadha', lat: 28.4525252, lng: 77.5600518, radiusMeters: 250 },
  'NPCL_Surajpur': { id: 'NPCL_Surajpur', name: 'NPCL Surajpur Substation', shortName: 'NPCL Surajpur', lat: 28.504950, lng: 77.461210, radiusMeters: 250 }
};

class AttendanceApp {
  constructor() {
    this.apiBase = PRIMARY_API;
    this.currentEmployee = null;
    this.deviceId = null;
    this.userCoords = null;
    this.activeSite = null;
    this.isInsideGeofence = false;
    this.activeShift = null;
    this.dutyTimerInterval = null;
    this.secretTapCount = 0;
    this.lastSecretTap = 0;
    this.adminToken = sessionStorage.getItem('app_admin_pin') || '';
  }

  async init() {
    this.loadDeviceIdentity();
    this.initClock();
    await this.resolveApiServer();

    // Check for existing authenticated session
    const savedSession = localStorage.getItem('app_auth_session');
    if (savedSession) {
      try {
        this.currentEmployee = JSON.parse(savedSession);
        this.applyTheme(this.currentEmployee.company || 'sw');
        this.renderDashboardHeader();
        this.showDashboard();
      } catch (e) {
        this.openOnboarding();
      }
    } else {
      this.openOnboarding();
    }

    // Restore active shift if logged in today
    this.restoreActiveShift();

    // Start high-accuracy GPS fix
    this.refreshLocation();

    // In-built auto update check
    this.checkForUpdates();
  }

  // --- API SERVER RESOLUTION (Permanent Ngrok Static Domain + LAN Fallback) ---
  async resolveApiServer() {
    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`${PRIMARY_API}/api/app/version`, {
        headers: { 'ngrok-skip-browser-warning': 'true' },
        signal: controller.signal
      });
      clearTimeout(id);
      if (res.ok) {
        this.apiBase = PRIMARY_API;
        console.log('🌐 Connected to Ngrok Permanent Static API:', this.apiBase);
        return;
      }
    } catch (e) {
      // Primary tunnel timed out, check LAN fallback
    }

    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${LOCAL_API}/api/app/version`, {
        headers: { 'ngrok-skip-browser-warning': 'true' },
        signal: controller.signal
      });
      clearTimeout(id);
      if (res.ok) {
        this.apiBase = LOCAL_API;
        console.log('🏢 Connected to Office LAN Local API:', this.apiBase);
      }
    } catch (e) {}
  }

  // --- HARDWARE DEVICE BINDING IDENTITY ---
  loadDeviceIdentity() {
    let id = localStorage.getItem('app_device_id');
    if (!id) {
      id = 'DEV_' + Math.random().toString(36).substring(2, 10).toUpperCase() + Date.now().toString(36).toUpperCase();
      localStorage.setItem('app_device_id', id);
    }
    this.deviceId = id;
    const devEl = document.getElementById('dash-device-id');
    if (devEl) devEl.innerText = `Device: ${this.deviceId.slice(0, 12)}`;
    const verEl = document.getElementById('dash-app-version');
    if (verEl) verEl.innerText = `v${APP_VERSION} (Pilot)`;
  }

  // --- THEME & DASHBOARD RENDERING ---
  applyTheme(orgKey) {
    document.body.className = orgKey === 'sic' ? 'theme-sic' : 'theme-sw';
  }

  renderDashboardHeader() {
    if (!this.currentEmployee) return;
    const orgBadge = document.getElementById('dash-org-badge');
    const empName = document.getElementById('dash-emp-name');
    const shiftWin = document.getElementById('dash-shift-window');

    const isSic = this.currentEmployee.company === 'sic';
    orgBadge.innerText = isSic ? 'SIC Technology' : 'Stitch Waste';
    orgBadge.className = isSic ? 'org-indicator badge-sic' : 'org-indicator badge-sw';

    empName.innerText = this.currentEmployee.name;
    const shiftStart = this.currentEmployee.shiftStart || '09:00';
    const shiftEnd = this.currentEmployee.shiftEnd || '18:00';
    shiftWin.innerText = `Shift: ${shiftStart} – ${shiftEnd}`;

    // Update settings modal labels
    const sOrg = document.getElementById('settings-current-org');
    if (sOrg) sOrg.innerText = isSic ? 'SIC Technology' : 'Stitch Waste';
    const sEmp = document.getElementById('settings-current-emp');
    if (sEmp) sEmp.innerText = this.currentEmployee.name;
    const sPhone = document.getElementById('settings-current-phone');
    if (sPhone) sPhone.innerText = `+91 ${this.currentEmployee.phone}`;
    const sShift = document.getElementById('settings-current-shift');
    if (sShift) sShift.innerText = `${shiftStart} – ${shiftEnd}`;
  }

  showDashboard() {
    document.getElementById('screen-onboarding').style.display = 'none';
    document.getElementById('screen-dashboard').style.display = 'flex';
  }

  openOnboarding() {
    document.getElementById('screen-dashboard').style.display = 'none';
    document.getElementById('screen-onboarding').style.display = 'flex';
    this.resetAuthStep();
  }

  // --- TWO-STEP WHATSAPP GROUP RESTRICTED OTP LOGIN ---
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
    btn.innerText = '⏳ Verifying WhatsApp Group...';

    try {
      const res = await fetch(`${this.apiBase}/api/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({ phone, deviceId: this.deviceId })
      });

      const data = await res.json();

      if (res.ok && data.success) {
        // Transition to OTP Input
        document.getElementById('auth-step-phone').style.display = 'none';
        document.getElementById('auth-step-otp').style.display = 'block';
        document.getElementById('otp-phone-label').innerText = `We sent a 6-digit verification code to WhatsApp: +91 ${phone}`;
        document.getElementById('input-auth-otp').focus();
      } else {
        // Access Denied / Group Restriction error
        errBox.innerText = data.error || 'Access Denied: Mobile number is not in the Attendance WhatsApp group.';
        errBox.style.display = 'block';
      }
    } catch (err) {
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

    if (!otp || otp.length < 6) {
      errBox.innerText = '⚠️ Please enter the full 6-digit OTP code sent to your WhatsApp.';
      errBox.style.display = 'block';
      return;
    }

    btn.disabled = true;
    btn.innerText = '⏳ Verifying Code...';

    try {
      const res = await fetch(`${this.apiBase}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({ phone, otp, deviceId: this.deviceId })
      });

      const data = await res.json();

      if (res.ok && data.success && data.employee) {
        this.currentEmployee = data.employee;
        localStorage.setItem('app_auth_session', JSON.stringify(this.currentEmployee));
        this.applyTheme(this.currentEmployee.company || 'sw');
        this.renderDashboardHeader();
        this.showDashboard();
      } else {
        errBox.innerText = data.error || 'Invalid or expired OTP code. Please try again.';
        errBox.style.display = 'block';
      }
    } catch (err) {
      errBox.innerText = '⚠️ Server connection error. Please try again.';
      errBox.style.display = 'block';
    } finally {
      btn.disabled = false;
      btn.innerText = '🔐 Verify & Start Duty (सत्यापित करें)';
    }
  }

  logoutEmployee() {
    if (this.activeShift) {
      if (!confirm('You have an active shift running! Are you sure you want to log out of your profile?')) return;
      this.stopDutyTimer();
    }
    localStorage.removeItem('app_auth_session');
    this.currentEmployee = null;
    this.closeSettings();
    this.openOnboarding();
  }

  // --- LIVE CLOCK ---
  initClock() {
    const updateTime = () => {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('en-GB', { hour12: false });
      const dateStr = now.toLocaleDateString('en-GB', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
      const clockEl = document.getElementById('dash-live-clock');
      const dateEl = document.getElementById('dash-live-date');
      if (clockEl) clockEl.innerText = timeStr;
      if (dateEl) dateEl.innerText = dateStr;
    };
    setInterval(updateTime, 1000);
    updateTime();
  }

  // --- HARDWARE GPS & GEOFENCING ---
  refreshLocation() {
    const badge = document.getElementById('geofence-badge');
    const title = document.getElementById('geo-title');
    const desc = document.getElementById('geo-distance');

    badge.className = 'geofence-badge badge-warning';
    badge.innerText = '⏳ ACQUIRING GPS FIX';
    desc.innerText = 'Querying hardware GPS satellites...';

    if (!navigator.geolocation) {
      badge.className = 'geofence-badge badge-danger';
      badge.innerText = '❌ GPS UNAVAILABLE';
      desc.innerText = 'Location services are disabled on this device.';
      return;
    }

    navigator.geolocation.getCurrentPosition(
      pos => {
        this.userCoords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          acc: Math.round(pos.coords.accuracy)
        };
        this.evaluateGeofence();
      },
      err => {
        badge.className = 'geofence-badge badge-danger';
        badge.innerText = '❌ GPS PERMISSION DENIED';
        desc.innerText = 'Please enable precise location permission for Smart Attendance in device settings.';
        this.isInsideGeofence = false;
        this.updateButtonStates();
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  evaluateGeofence() {
    const badge = document.getElementById('geofence-badge');
    const title = document.getElementById('geo-title');
    const desc = document.getElementById('geo-distance');

    if (!this.userCoords) return;

    let nearestSite = null;
    let minDistance = Infinity;

    for (const siteKey of Object.keys(SITES)) {
      const site = SITES[siteKey];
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

    if (this.isInsideGeofence) {
      badge.className = 'geofence-badge badge-success';
      badge.innerText = '🟢 PLANT BOUNDARY VERIFIED';
      title.innerText = `Verified On-Site: ${nearestSite.shortName}`;
      desc.innerText = `कार्यस्थल सीमा के भीतर (~${distStr} away, limit: ${allowedRadius}m). Hardware GPS verified.`;
    } else {
      badge.className = 'geofence-badge badge-danger';
      badge.innerText = '🔴 OUTSIDE WORKPLACE AREA';
      title.innerText = `Outside: ${nearestSite ? nearestSite.shortName : 'Workplace'}`;
      desc.innerText = `You are ${distStr} away from site. Punch is strictly restricted within ${allowedRadius}m radius.`;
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
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
  }

  // --- SHIFT DURATION & POLICY ZONES ---
  restoreActiveShift() {
    const raw = localStorage.getItem('app_active_shift');
    if (!raw) return;

    try {
      const shift = JSON.parse(raw);
      const todayStr = new Date().toISOString().slice(0, 10);
      if (shift.date === todayStr) {
        this.activeShift = shift;
        this.startDutyTimer();
      } else {
        localStorage.removeItem('app_active_shift');
      }
    } catch (e) {}

    this.updateButtonStates();
  }

  startDutyTimer() {
    if (this.dutyTimerInterval) clearInterval(this.dutyTimerInterval);

    document.getElementById('duty-inactive-view').style.display = 'none';
    document.getElementById('duty-active-view').style.display = 'block';
    document.getElementById('dash-duty-badge').className = 'duty-status-badge active';
    document.getElementById('dash-duty-badge').innerText = '🟢 DUTY ACTIVE';
    document.getElementById('dash-login-meta').innerText = `Punched in at: ${this.activeShift.loginTimeStr} (${this.activeShift.siteName})`;

    const updateTimer = () => {
      if (!this.activeShift) return;

      const diffMs = Date.now() - this.activeShift.loginTimestamp;
      const totalSec = Math.floor(diffMs / 1000);
      const hours = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = totalSec % 60;

      const pad = n => String(n).padStart(2, '0');
      document.getElementById('dash-elapsed-timer').innerText = `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;

      const diffHours = diffMs / (1000 * 60 * 60);
      const progressPercent = Math.min(100, Math.round((diffHours / 8.0) * 100));
      document.getElementById('duty-progress-fill').style.width = `${progressPercent}%`;

      const tierPill = document.getElementById('dash-tier-pill');
      if (diffHours < 4.0) {
        tierPill.className = 'current-tier-pill tier-nopay';
        tierPill.innerText = '🔴 Under 4h: No Pay Zone (शून्य वेतन)';
        document.getElementById('duty-progress-fill').style.background = '#DC2626';
      } else if (diffHours < 7.0) {
        tierPill.className = 'current-tier-pill tier-halfday';
        tierPill.innerText = '🟡 4h – 7h: Half Day Zone (हाफ डे)';
        document.getElementById('duty-progress-fill').style.background = '#D97706';
      } else if (diffHours < 8.0) {
        tierPill.className = 'current-tier-pill tier-early';
        tierPill.innerText = '🟠 7h – 8h: Early Logout Warning Zone';
        document.getElementById('duty-progress-fill').style.background = '#EA580C';
      } else {
        tierPill.className = 'current-tier-pill tier-full';
        tierPill.innerText = '🟢 8h+: Full Shift Complete (पूरा दिन)';
        document.getElementById('duty-progress-fill').style.background = '#059669';
      }
    };

    this.dutyTimerInterval = setInterval(updateTimer, 1000);
    updateTimer();
  }

  stopDutyTimer() {
    if (this.dutyTimerInterval) clearInterval(this.dutyTimerInterval);
    this.dutyTimerInterval = null;
    this.activeShift = null;
    localStorage.removeItem('app_active_shift');

    document.getElementById('duty-inactive-view').style.display = 'block';
    document.getElementById('duty-active-view').style.display = 'none';
    document.getElementById('dash-duty-badge').className = 'duty-status-badge';
    document.getElementById('dash-duty-badge').innerText = '⚪ NOT PUNCHED IN';
    this.updateButtonStates();
  }

  updateButtonStates() {
    const btnIn = document.getElementById('btn-punch-in');
    const btnOut = document.getElementById('btn-punch-out');

    if (this.activeShift) {
      btnIn.disabled = true;
      btnOut.disabled = !this.isInsideGeofence;
    } else {
      btnIn.disabled = !this.isInsideGeofence;
      btnOut.disabled = true;
    }
  }

  // --- PUNCH ACTIONS & WHATSAPP BROADCAST ---
  requestPunch(action) {
    if (!this.isInsideGeofence) {
      alert('You must be within the authorized workplace site boundary to punch attendance!');
      return;
    }

    if (action === 'LOGIN') {
      this.executePunch('LOGIN');
      return;
    }

    if (action === 'LOGOUT') {
      if (!this.activeShift) {
        alert('No active shift found. Please punch in first.');
        return;
      }

      const diffMs = Date.now() - this.activeShift.loginTimestamp;
      const diffHours = diffMs / (1000 * 60 * 60);
      const diffMin = Math.round(diffMs / 60000);
      const hoursStr = `${Math.floor(diffMin / 60)}h ${diffMin % 60}m`;

      if (diffHours < 4.0) {
        this.openWarningModal({
          icon: '🚨',
          iconClass: 'danger',
          title: 'चेतावनी: 4 घंटे से कम ड्यूटी (No Pay Warning)',
          message: 'आप लॉगिन के 4 घंटे के भीतर लॉगआउट कर रहे हैं। 4 घंटे से कम ड्यूटी पर <strong>कोई वेतन नहीं (NO PAY / ABSENT)</strong> मान्य होगा। क्या आप फिर भी लॉगआउट करना चाहते हैं?',
          elapsed: hoursStr,
          tier: 'Policy: No Pay / Absent (शून्य वेतन)',
          confirmText: 'लॉगआउट करें (No Pay)'
        });
      } else if (diffHours < 7.0) {
        this.openWarningModal({
          icon: '⚠️',
          iconClass: '',
          title: 'हाफ डे सूचना (Half Day Notice)',
          message: 'आपकी ड्यूटी 4 घंटे से अधिक किंतु 7 घंटे से कम हुई है। इस समय लॉगआउट करने पर <strong>हाफ डे (HALF DAY)</strong> गिना जाएगा।',
          elapsed: hoursStr,
          tier: 'Policy: Half Day (0.5 वेतन)',
          confirmText: 'हाफ डे लॉगआउट करें'
        });
      } else if (diffHours < 8.0) {
        this.openWarningModal({
          icon: '⏱️',
          iconClass: '',
          title: 'समय पूर्व लॉगआउट (Early Logout Reminder)',
          message: 'आपकी शिफ्ट लगभग पूरी होने वाली है। कृपया अपनी पूरी निर्धारित शिफ्ट समाप्त करके ही लॉगआउट करें।',
          elapsed: hoursStr,
          tier: 'Policy: Early Logout (समय पूर्व)',
          confirmText: 'लॉगआउट जारी रखें'
        });
      } else {
        this.openWarningModal({
          icon: '✅',
          iconClass: '',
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

  async executePunch(action) {
    const payload = {
      action,
      company: this.currentEmployee.company,
      employeeName: this.currentEmployee.name,
      phone: this.currentEmployee.phone,
      deviceId: this.deviceId,
      siteName: this.activeSite.name,
      lat: this.userCoords.lat,
      lng: this.userCoords.lng,
      timestamp: new Date().toISOString()
    };

    let serverSuccess = false;

    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 4000);
      const response = await fetch(`${this.apiBase}/api/attendance/punch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(id);

      if (response.ok) {
        serverSuccess = true;
      }
    } catch (err) {
      console.warn('Backend server unreachable:', err.message);
    }

    if (action === 'LOGIN') {
      const now = new Date();
      this.activeShift = {
        date: now.toISOString().slice(0, 10),
        loginTimestamp: now.getTime(),
        loginTimeStr: now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        siteName: this.activeSite.shortName
      };
      localStorage.setItem('app_active_shift', JSON.stringify(this.activeShift));
      this.startDutyTimer();

      if (serverSuccess) {
        alert(`✅ PUNCH IN Recorded!\nName: ${this.currentEmployee.name}\nSite: ${this.activeSite.shortName}\nTime: ${this.activeShift.loginTimeStr}\n\nBroadcast sent to WhatsApp group!`);
      } else {
        // Dual-channel failsafe: Offer WhatsApp deep link to ensure attendance reaches group
        if (confirm(`✅ Punch In saved locally, but server was unreachable.\n\nWould you like to send check-in directly to the WhatsApp attendance group?`)) {
          const mapLink = `https://maps.google.com/?q=${this.userCoords.lat},${this.userCoords.lng}`;
          const msg = `Login ${this.activeSite.shortName}\n${mapLink}`;
          window.location.href = `whatsapp://send?text=${encodeURIComponent(msg)}`;
        }
      }
    } else if (action === 'LOGOUT') {
      this.stopDutyTimer();
      if (serverSuccess) {
        alert(`🏁 PUNCH OUT Recorded!\nGreat work today, ${this.currentEmployee.name}!\n\nBroadcast sent to WhatsApp group.`);
      } else {
        if (confirm(`🏁 Punch Out saved locally, but server was unreachable.\n\nWould you like to send logout notice directly to the WhatsApp group?`)) {
          const mapLink = `https://maps.google.com/?q=${this.userCoords.lat},${this.userCoords.lng}`;
          const msg = `Logout ${this.activeSite.shortName}\n${mapLink}`;
          window.location.href = `whatsapp://send?text=${encodeURIComponent(msg)}`;
        }
      }
    }

    this.updateButtonStates();
  }

  // --- HIDDEN ADMIN CONSOLE (5-Tap Trigger & PIN Authentication) ---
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

  promptAdminAccess() {
    this.closeSettings();
    const pin = prompt('🔒 Admin Access Required\nEnter Admin PIN (एडमिन पिन दर्ज करें):');
    if (!pin) return;

    this.adminToken = pin.trim();
    sessionStorage.setItem('app_admin_pin', this.adminToken);
    this.openAdminModal();
  }

  async openAdminModal() {
    document.getElementById('modal-admin').style.display = 'flex';
    await this.loadAdminRoster();
  }

  closeAdminModal() {
    document.getElementById('modal-admin').style.display = 'none';
  }

  async loadAdminRoster() {
    const listEl = document.getElementById('admin-roster-list');
    listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px;">Loading employees from server...</p>';

    try {
      const res = await fetch(`${this.apiBase}/api/admin/employees`, {
        headers: { 'Authorization': 'Bearer ' + this.adminToken }
      });

      if (!res.ok) {
        listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px;">❌ Incorrect Admin PIN. Access denied.</p>';
        return;
      }

      const data = await res.json();
      const employees = data.employees || [];

      if (!employees.length) {
        listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px;">No employees configured in roster.</p>';
        return;
      }

      listEl.innerHTML = employees.map(emp => {
        const compBadge = emp.company === 'sic' ? 'SIC Technology' : 'Stitch Waste';
        const groupBadge = emp.inWhatsAppGroup ? '🟢 In Group' : '🔴 Not in Group';
        const boundInfo = emp.boundDeviceId ? `${emp.boundDeviceId.slice(0, 10)}...` : 'Unbound';

        return `
          <div class="admin-emp-card">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
              <div>
                <strong style="font-size: 14px; color: var(--text);">${emp.name}</strong>
                <div style="font-family: monospace; font-size: 12px; color: var(--text-muted); margin-top: 2px;">+91 ${emp.phone}</div>
              </div>
              <span style="font-size: 11px; font-weight: 600; padding: 2px 6px; border-radius: 4px; background: rgba(59,130,246,0.1); color: #2563EB;">${compBadge}</span>
            </div>
            <div style="margin-top: 8px; font-size: 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 4px;">
              <div>⏰ Shift: <strong>${emp.shiftStart} – ${emp.shiftEnd}</strong></div>
              <div>📍 Site: <strong>${emp.assignedSite || '-'}</strong></div>
              <div>📱 Device: <span style="font-family: monospace;">${boundInfo}</span></div>
              <div>WA Status: <strong>${groupBadge}</strong></div>
            </div>
            <div style="margin-top: 10px; display: flex; gap: 6px;">
              <button type="button" class="btn-secondary" onclick="app.editAdminShift('${emp.phone}', '${emp.shiftStart}', '${emp.shiftEnd}')" style="padding: 4px 8px; font-size: 11px;">
                ✏️ Edit Shift
              </button>
              ${emp.boundDeviceId ? `
                <button type="button" class="btn-secondary" onclick="app.unlinkAdminDevice('${emp.phone}')" style="padding: 4px 8px; font-size: 11px; color: var(--danger);">
                  🔄 Unlink Device
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');
    } catch (e) {
      listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px;">Failed to load roster. Check server connection.</p>';
    }
  }

  async editAdminShift(phone, currentStart, currentEnd) {
    const newStart = prompt(`Enter Shift Start Time for ${phone} (HH:MM):`, currentStart || '09:00');
    if (!newStart) return;
    const newEnd = prompt(`Enter Shift End Time for ${phone} (HH:MM):`, currentEnd || '18:00');
    if (!newEnd) return;

    try {
      const res = await fetch(`${this.apiBase}/api/admin/employees`, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + this.adminToken,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ phone, shiftStart: newStart.trim(), shiftEnd: newEnd.trim() })
      });
      if (res.ok) {
        alert('✅ Shift updated successfully!');
        this.loadAdminRoster();
      }
    } catch (e) {
      alert('Error updating shift.');
    }
  }

  async unlinkAdminDevice(phone) {
    if (!confirm(`Are you sure you want to unlink the hardware device for +91 ${phone}? The employee can log in on a new phone.`)) return;

    try {
      const res = await fetch(`${this.apiBase}/api/admin/reset-device`, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + this.adminToken,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ phone })
      });
      if (res.ok) {
        alert('✅ Device unlinked! Employee can now log in on a new device.');
        this.loadAdminRoster();
      }
    } catch (e) {
      alert('Error unlinking device.');
    }
  }

  // --- SETTINGS & UPDATER ---
  openSettings() {
    document.getElementById('modal-settings').style.display = 'flex';
  }

  closeSettings() {
    document.getElementById('modal-settings').style.display = 'none';
  }

  async checkForUpdates() {
    try {
      const res = await fetch(`${this.apiBase}/api/app/version?current=${APP_VERSION}`, {
        headers: { 'ngrok-skip-browser-warning': 'true' }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.hasUpdate && data.latestVersion !== APP_VERSION) {
        this.latestApkUrl = data.apkDownloadUrl || `${this.apiBase}/downloads/attendance-latest.apk`;
        document.getElementById('update-modal-title').innerText = `New Update v${data.latestVersion} Available!`;
        document.getElementById('update-modal-notes').innerText = data.releaseNotes || 'New features and improvements.';
        document.getElementById('update-version-tag').innerText = `Version: v${data.latestVersion}`;
        document.getElementById('modal-update').style.display = 'flex';
      }
    } catch (e) {}
  }

  closeUpdateModal() {
    document.getElementById('modal-update').style.display = 'none';
  }

  startUpdateDownload() {
    const url = this.latestApkUrl || `${this.apiBase}/downloads/attendance-latest.apk`;
    window.open(url, '_system') || (window.location.href = url);
  }
}

// Global App Instance
const app = new AttendanceApp();
window.addEventListener('DOMContentLoaded', () => app.init());
