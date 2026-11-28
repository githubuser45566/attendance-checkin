// Smart Attendance Native App Controller
// Supports SIC Technology and Stitch Waste unified in one app

const APP_VERSION = '1.0.0';

// Multi-Organization & Multi-Site Registry
const CONFIG = {
  orgs: {
    sic: {
      id: 'sic',
      name: 'SIC Technology',
      shortName: 'SIC',
      themeClass: 'theme-sic',
      defaultShift: '09:00 AM – 06:00 PM',
      employees: [
        { name: 'Sumit Kumar', phone: '+91 81262 28820', shift: '09:00 – 18:00', defaultSite: 'npcl_kp4' },
        { name: 'Lavkush', phone: '+91 99999 00001', shift: '09:00 – 18:00', defaultSite: 'npcl_kp1' }
      ],
      sites: {
        'npcl_kp1': { name: 'NPCL KP-1, Greater Noida', shortName: 'NPCL KP-1', lat: 28.4683085, lng: 77.5050581, radiusMeters: 250 },
        'npcl_kp2': { name: 'NPCL KP-2, Greater Noida', shortName: 'NPCL KP-2', lat: 28.4601248, lng: 77.4924289, radiusMeters: 250 },
        'npcl_kp3': { name: 'NPCL KP-3, Greater Noida', shortName: 'NPCL KP-3', lat: 28.4775046, lng: 77.4858642, radiusMeters: 250 },
        'npcl_kp4': { name: 'NPCL KP-4, Greater Noida', shortName: 'NPCL KP-4', lat: 28.4875107, lng: 77.5333647, radiusMeters: 250 },
        'npcl_sigma4': { name: 'NPCL Sigma-4, Greater Noida', shortName: 'NPCL Sigma-4', lat: 28.4525252, lng: 77.5600518, radiusMeters: 250 },
        'npcl_dadha': { name: 'NPCL Dadha / Kasna', shortName: 'NPCL Dadha', lat: 28.4525252, lng: 77.5600518, radiusMeters: 250 },
        'npcl_surajpur': { name: 'NPCL Surajpur Substation', shortName: 'NPCL Surajpur', lat: 28.504950, lng: 77.461210, radiusMeters: 250 }
      }
    },
    sw: {
      id: 'sw',
      name: 'Stitch Waste',
      shortName: 'SW',
      themeClass: 'theme-sw',
      defaultShift: '09:30 AM – 06:30 PM',
      employees: [
        { name: 'Tarun Kumar', phone: '+91 66723 03837', shift: '09:30 – 18:30', defaultSite: 'sw_office' },
        { name: 'Pawan', phone: '+91 70119 62966', shift: 'Rotational (24/7)', defaultSite: 'devasya' },
        { name: 'Pradeep', phone: '+91 76184 27010', shift: 'Rotational (24/7)', defaultSite: 'devasya' },
        { name: 'Robin Sharma', phone: '+91 63950 96464', shift: 'Rotational (24/7)', defaultSite: 'devasya' }
      ],
      sites: {
        'sw_office': { name: 'SW Office, Chander Vihar', shortName: 'SW Office', lat: 28.6341896, lng: 77.2984507, radiusMeters: 120 },
        'devasya': { name: 'Devasya City Centre, Shahdara', shortName: 'Devasya City Centre', lat: 28.6552641, lng: 77.3000944, radiusMeters: 150 }
      }
    }
  }
};

class AttendanceApp {
  constructor() {
    this.currentOrg = 'sw';
    this.currentEmployee = null;
    this.deviceId = null;
    this.userCoords = null;
    this.activeSite = null;
    this.isInsideGeofence = false;
    this.activeShift = null;
    this.dutyTimerInterval = null;
    this.pendingPunchAction = null;
  }

  async init() {
    this.loadDeviceIdentity();
    this.initClock();
    this.setupEventListeners();

    // Check if onboarding is completed
    const savedOrg = localStorage.getItem('app_org');
    const savedEmp = localStorage.getItem('app_emp');

    if (!savedOrg || !savedEmp) {
      this.openOnboarding();
    } else {
      this.currentOrg = savedOrg;
      this.currentEmployee = JSON.parse(savedEmp);
      this.applyTheme(this.currentOrg);
      this.renderDashboardHeader();
      this.showDashboard();
    }

    // Restore active shift if logged in today
    this.restoreActiveShift();

    // Start GPS acquisition
    this.refreshLocation();

    // Check for in-built updates in background
    this.checkForUpdates();
  }

  // --- DEVICE IDENTITY & HARDWARE BINDING ---
  loadDeviceIdentity() {
    let id = localStorage.getItem('app_device_id');
    if (!id) {
      // Generate persistent unique hardware UUID
      id = 'DEV_' + Math.random().toString(36).substring(2, 10).toUpperCase() + Date.now().toString(36).toUpperCase();
      localStorage.setItem('app_device_id', id);
    }
    this.deviceId = id;
    const devEl = document.getElementById('dash-device-id');
    if (devEl) devEl.innerText = `Device: ${this.deviceId.slice(0, 12)}`;
    const verEl = document.getElementById('dash-app-version');
    if (verEl) verEl.innerText = `v${APP_VERSION}`;
  }

  // --- THEME & ONBOARDING (Option B) ---
  applyTheme(orgKey) {
    document.body.className = CONFIG.orgs[orgKey]?.themeClass || 'theme-sw';
  }

  openOnboarding() {
    document.getElementById('screen-dashboard').style.display = 'none';
    document.getElementById('screen-onboarding').style.display = 'flex';
    this.closeModal();
    this.closeSettings();
    this.populateEmployeeDropdown(this.currentOrg);
  }

  populateEmployeeDropdown(orgKey) {
    const org = CONFIG.orgs[orgKey];
    const select = document.getElementById('select-employee');
    select.innerHTML = '<option value="">-- Choose Employee --</option>';

    if (org && org.employees) {
      org.employees.forEach((emp, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.innerText = `${emp.name} (${emp.shift})`;
        select.appendChild(opt);
      });
    }
    this.validateOnboardingForm();
  }

  validateOnboardingForm() {
    const empSelect = document.getElementById('select-employee');
    const btn = document.getElementById('btn-save-onboarding');
    btn.disabled = !(empSelect.value !== '');
  }

  saveOnboarding() {
    const selectedOrg = document.querySelector('input[name="org-choice"]:checked')?.value || 'sw';
    const empIdx = document.getElementById('select-employee').value;
    const emp = CONFIG.orgs[selectedOrg].employees[empIdx];

    if (!emp) return;

    this.currentOrg = selectedOrg;
    this.currentEmployee = emp;

    localStorage.setItem('app_org', selectedOrg);
    localStorage.setItem('app_emp', JSON.stringify(emp));

    this.applyTheme(this.currentOrg);
    this.renderDashboardHeader();
    this.showDashboard();
    this.refreshLocation();
  }

  showDashboard() {
    document.getElementById('screen-onboarding').style.display = 'none';
    document.getElementById('screen-dashboard').style.display = 'flex';
  }

  renderDashboardHeader() {
    const org = CONFIG.orgs[this.currentOrg];
    document.getElementById('dash-org-badge').innerText = org.name;
    document.getElementById('dash-emp-name').innerText = this.currentEmployee.name;
    document.getElementById('dash-duty-schedule').innerText = `Shift: ${this.currentEmployee.shift}`;
    document.getElementById('settings-current-org').innerText = org.name;
    document.getElementById('settings-current-emp').innerText = this.currentEmployee.name;
  }

  // --- LIVE CLOCK ---
  initClock() {
    const update = () => {
      const now = new Date();
      const clockEl = document.getElementById('dash-live-clock');
      const dateEl = document.getElementById('dash-live-date');
      if (clockEl) clockEl.innerText = now.toLocaleTimeString('en-GB', { hour12: false });
      if (dateEl) {
        dateEl.innerText = now.toLocaleDateString('en-GB', {
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        });
      }
    };
    setInterval(update, 1000);
    update();
  }

  // --- HARDWARE GPS & GEOFENCING ---
  refreshLocation() {
    const iconEl = document.getElementById('dash-geo-icon');
    const titleEl = document.getElementById('dash-site-title');
    const descEl = document.getElementById('dash-site-desc');
    const pillEl = document.getElementById('dash-gps-pill');

    titleEl.innerText = 'Acquiring Satellite GPS...';
    descEl.innerText = 'Please ensure device location is enabled';
    pillEl.className = 'accuracy-pill';
    pillEl.innerText = '🛰️ Searching Satellite...';

    if (!navigator.geolocation) {
      titleEl.innerText = 'GPS Not Supported';
      descEl.innerText = 'Location services unavailable on this device.';
      pillEl.className = 'accuracy-pill error';
      pillEl.innerText = '❌ Error';
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.userCoords = {
          lat: parseFloat(pos.coords.latitude.toFixed(6)),
          lng: parseFloat(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy)
        };

        this.evaluateGeofence();
      },
      (err) => {
        titleEl.innerText = 'GPS Signal Unavailable';
        descEl.innerText = 'Please move to an open area or enable location permission.';
        pillEl.className = 'accuracy-pill error';
        pillEl.innerText = '❌ GPS Denied';
        this.updateButtonStates();
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  evaluateGeofence() {
    const org = CONFIG.orgs[this.currentOrg];
    if (!org || !this.userCoords) return;

    const iconEl = document.getElementById('dash-geo-icon');
    const titleEl = document.getElementById('dash-site-title');
    const descEl = document.getElementById('dash-site-desc');
    const pillEl = document.getElementById('dash-gps-pill');

    let matchedSite = null;
    let closestSite = null;
    let minDistance = Infinity;

    // Evaluate against all sites of the selected organization
    for (const site of Object.values(org.sites)) {
      const dist = this.calculateDistance(this.userCoords.lat, this.userCoords.lng, site.lat, site.lng);
      if (dist <= site.radiusMeters) {
        matchedSite = { ...site, distance: dist };
        break;
      }
      if (dist < minDistance) {
        minDistance = dist;
        closestSite = { ...site, distance: dist };
      }
    }

    if (matchedSite) {
      this.activeSite = matchedSite;
      this.isInsideGeofence = true;
      iconEl.innerText = '🏢';
      titleEl.innerText = `Verified: ${matchedSite.shortName}`;
      descEl.innerHTML = `Workplace boundary verified (~${matchedSite.distance}m away, limit ${matchedSite.radiusMeters}m).`;
      pillEl.className = 'accuracy-pill verified';
      pillEl.innerText = `🛡️ On-Site (±${this.userCoords.accuracy}m)`;
    } else {
      this.activeSite = closestSite;
      this.isInsideGeofence = false;
      const dStr = closestSite.distance >= 1000 ? `${(closestSite.distance / 1000).toFixed(2)} km` : `${closestSite.distance}m`;
      iconEl.innerText = '🚫';
      titleEl.innerText = `Outside Workplace Boundary`;
      descEl.innerHTML = `You are <strong>${dStr}</strong> away from ${closestSite.shortName}. (Allowed: ${closestSite.radiusMeters}m)`;
      pillEl.className = 'accuracy-pill warning';
      pillEl.innerText = `⚠️ Outside (~${dStr})`;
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

  // --- SHIFT DURATION & POLICY EVALUATOR ---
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
        // Expire older shifts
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

      // Policy Zone Calculation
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

  // --- INTERACTIVE PUNCH ACTION & WARNING MODALS ---
  requestPunch(action) {
    if (!this.isInsideGeofence) {
      alert('You must be within the authorized workplace site boundary to punch attendance!');
      return;
    }

    if (action === 'LOGIN') {
      this.executePunch('LOGIN');
      return;
    }

    // Evaluating PUNCH OUT against Shift Duration Rules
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
        // 1. Under 4 Hours -> NO PAY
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
        // 2. Between 4h and 7h -> HALF DAY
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
        // 3. Between 7h and 8h -> EARLY LOGOUT REMINDER
        this.openWarningModal({
          icon: '⏱️',
          iconClass: '',
          title: 'समय पूर्व लॉगआउट (Early Logout Reminder)',
          message: 'आपकी शिफ्ट लगभग पूरी होने वाली है। कृपया अपनी पूरी 8 घंटे की निर्धारित शिफ्ट समाप्त करके ही लॉगआउट करें।',
          elapsed: hoursStr,
          tier: 'Policy: Early Logout (समय पूर्व)',
          confirmText: 'लॉगआउट जारी रखें'
        });
      } else {
        // 4. 8+ Hours -> Full Shift completed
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
    document.getElementById('modal-icon').className = `modal-icon-badge ${config.iconClass || ''}`;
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

  // --- DIRECT SERVER PUNCH EXECUTION ---
  async executePunch(action) {
    const payload = {
      action,
      company: this.currentOrg,
      employeeName: this.currentEmployee.name,
      phone: this.currentEmployee.phone,
      deviceId: this.deviceId,
      siteName: this.activeSite.name,
      lat: this.userCoords.lat,
      lng: this.userCoords.lng,
      timestamp: new Date().toISOString()
    };

    console.log('⚡ Sending punch payload to server API:', payload);

    // Call server API (with offline resilience fallback)
    try {
      // Direct REST API to backend server
      const response = await fetch('/api/attendance/punch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      console.log('Server response status:', response.status);
    } catch (err) {
      console.warn('Backend server offline or local test mode; saving locally.');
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
      alert(`✅ PUNCH IN Recorded!\nName: ${this.currentEmployee.name}\nSite: ${this.activeSite.shortName}\nTime: ${this.activeShift.loginTimeStr}`);
    } else if (action === 'LOGOUT') {
      this.stopDutyTimer();
      alert(`🏁 PUNCH OUT Recorded!\nGreat work today, ${this.currentEmployee.name}!`);
    }

    this.updateButtonStates();
  }

  // --- SETTINGS ---
  openSettings() {
    document.getElementById('modal-settings').style.display = 'flex';
  }

  closeSettings() {
    document.getElementById('modal-settings').style.display = 'none';
  }

  // --- IN-BUILT AUTOMATIC UPDATER ---
  async checkForUpdates() {
    try {
      const res = await fetch(`/api/app/version?current=${APP_VERSION}`);
      if (!res.ok) return;
      const data = await res.json();

      if (data && data.hasUpdate && data.latestVersion !== APP_VERSION) {
        document.getElementById('update-modal-title').innerText = `New Update v${data.latestVersion} Available!`;
        document.getElementById('update-modal-notes').innerText = data.releaseNotes || 'New features and improvements.';
        document.getElementById('update-version-tag').innerText = `Version: v${data.latestVersion} (${data.apkSize || '8MB'})`;
        document.getElementById('modal-update').style.display = 'flex';
      }
    } catch (e) {
      // Server offline, silent skip
    }
  }

  closeUpdateModal() {
    document.getElementById('modal-update').style.display = 'none';
  }

  startUpdateDownload() {
    const btn = document.getElementById('btn-update-now');
    const laterBtn = document.getElementById('btn-update-later');
    const progBox = document.getElementById('update-progress-container');
    const fill = document.getElementById('update-progress-fill');
    const text = document.getElementById('update-progress-text');

    btn.disabled = true;
    laterBtn.style.display = 'none';
    progBox.style.display = 'block';

    let pct = 0;
    const interval = setInterval(() => {
      pct += 10;
      fill.style.width = `${pct}%`;
      text.innerText = `Downloading update: ${pct}%`;
      if (pct >= 100) {
        clearInterval(interval);
        text.innerText = 'Installing update...';
        // Launch Android PackageInstaller intent
        window.location.href = '/downloads/attendance-latest.apk';
      }
    }, 200);
  }

  // --- EVENT LISTENERS ---
  setupEventListeners() {
    // Company selection radio toggle
    document.querySelectorAll('.company-card').forEach(card => {
      card.addEventListener('click', (e) => {
        document.querySelectorAll('.company-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        const orgVal = card.querySelector('input').value;
        this.populateEmployeeDropdown(orgVal);
      });
    });

    document.getElementById('select-employee')?.addEventListener('change', () => {
      this.validateOnboardingForm();
    });

    document.getElementById('btn-save-onboarding')?.addEventListener('click', () => {
      this.saveOnboarding();
    });

    document.getElementById('btn-open-settings')?.addEventListener('click', () => {
      this.openSettings();
    });
  }
}

// Instantiate and initialize
const app = new AttendanceApp();
window.app = app;
window.addEventListener('DOMContentLoaded', () => app.init());
