// Smart Attendance Native App Controller v1.0.3 (Dedicated Admin App & Roster Authentication)
// Features: Role-Based Routing (Admin/Employee), Roster OTP Login, Live Duty Timer, GPS Geofencing, Auto-Update

const APP_VERSION = '1.0.3';
const PRIMARY_API = 'https://upbeat-greedily-rewire.ngrok-free.dev';
const LOCAL_API = 'http://192.168.1.41:5055';
const WA_TARGET_GROUP_JID = '120363424096526663@g.us';
const ADMIN_PHONES = ['9334057028', '9958360040'];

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
    this.adminToken = sessionStorage.getItem('app_admin_pin') || '2026';
    this.cachedRoster = [];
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
        const isAdmin = this.currentEmployee.role === 'admin' || ADMIN_PHONES.includes(this.currentEmployee.phone);
        if (isAdmin) {
          this.adminToken = this.currentEmployee.adminToken || sessionStorage.getItem('app_admin_pin') || '2026';
          sessionStorage.setItem('app_admin_pin', this.adminToken);
          this.showAdminDashboard();
        } else {
          this.applyTheme(this.currentEmployee.company || 'sw');
          this.renderDashboardHeader();
          this.showDashboard();
        }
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
    } catch (e) {}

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
    if (verEl) verEl.innerText = `v${APP_VERSION}`;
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

    empName.innerText = this.currentEmployee.name || 'Staff Member';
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
    document.getElementById('screen-admin-dashboard').style.display = 'none';
    document.getElementById('screen-dashboard').style.display = 'flex';

    const isAdmin = this.currentEmployee && (this.currentEmployee.role === 'admin' || ADMIN_PHONES.includes(this.currentEmployee.phone));
    const banner = document.getElementById('admin-punch-banner');
    if (banner) banner.style.display = isAdmin ? 'flex' : 'none';
    const settingsAdminOpt = document.getElementById('settings-admin-option');
    if (settingsAdminOpt) settingsAdminOpt.style.display = isAdmin ? 'block' : 'none';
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

    this.loadAdminDashboardRoster();
  }

  switchToEmployeePunchView() {
    if (this.currentEmployee) {
      this.applyTheme(this.currentEmployee.company || 'sw');
      this.renderDashboardHeader();
    }
    this.showDashboard();
  }

  openOnboarding() {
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
        // Access Denied (not in roster)
        errBox.innerText = data.error || 'Access Denied: Mobile number is not registered in the employee roster.';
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

    if (!otp || otp.length < 4) {
      errBox.innerText = '⚠️ Please enter the verification code sent to your WhatsApp (or Admin PIN).';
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
        const isAdmin = data.role === 'admin' || data.isAdmin || ADMIN_PHONES.includes(phone);
        this.currentEmployee = {
          ...data.employee,
          role: isAdmin ? 'admin' : 'employee',
          adminToken: data.adminToken || '2026'
        };

        localStorage.setItem('app_auth_session', JSON.stringify(this.currentEmployee));

        if (isAdmin) {
          this.adminToken = this.currentEmployee.adminToken;
          sessionStorage.setItem('app_admin_pin', this.adminToken);
          this.showAdminDashboard();
        } else {
          this.applyTheme(this.currentEmployee.company || 'sw');
          this.renderDashboardHeader();
          this.showDashboard();
        }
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

  // --- DEDICATED ADMIN DASHBOARD LOGIC ---
  async loadAdminDashboardRoster() {
    const listEl = document.getElementById('admin-dashboard-roster-list');
    const countEl = document.getElementById('admin-roster-count');
    const statEmp = document.getElementById('stat-total-emp');
    const statDev = document.getElementById('stat-bound-devices');

    if (listEl) listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 16px 0;">Loading roster from server...</p>';

    try {
      const res = await fetch(`${this.apiBase}/api/admin/employees`, {
        headers: {
          'Authorization': 'Bearer ' + (this.adminToken || '2026'),
          'ngrok-skip-browser-warning': 'true'
        }
      });

      if (!res.ok) {
        if (listEl) listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px; text-align: center;">❌ Unauthorized or server error. Check Admin PIN.</p>';
        return;
      }

      const data = await res.json();
      const employees = data.employees || [];
      this.cachedRoster = employees;

      const totalEmployees = employees.length;
      const boundCount = employees.filter(e => Boolean(e.boundDeviceId)).length;

      if (statEmp) statEmp.innerText = String(totalEmployees);
      if (statDev) statDev.innerText = String(boundCount);
      if (countEl) countEl.innerText = `${totalEmployees} Registered`;

      if (!employees.length) {
        if (listEl) listEl.innerHTML = '<p style="color: var(--text-muted); font-size: 13px; text-align: center;">No employees configured in roster.</p>';
        return;
      }

      listEl.innerHTML = employees.map(emp => {
        const isAdmin = ADMIN_PHONES.includes(emp.phone) || emp.role === 'admin';
        const isSic = emp.company === 'sic';
        const compBadge = isAdmin ? '👑 Admin' : (isSic ? 'SIC Technology' : 'Stitch Waste');
        const badgeClass = isAdmin ? 'badge-admin-role' : (isSic ? 'badge-sic-tag' : 'badge-sw-tag');
        const boundInfo = emp.boundDeviceId ? `${emp.boundDeviceId.slice(0, 10)}...` : 'Unbound';

        return `
          <div class="admin-emp-card">
            <div class="admin-emp-header">
              <div>
                <div class="admin-emp-name">${emp.name}</div>
                <div class="admin-emp-phone">+91 ${emp.phone}</div>
              </div>
              <span class="badge-tag ${badgeClass}">${compBadge}</span>
            </div>
            <div class="admin-meta-grid">
              <div>⏰ Shift: <strong>${emp.shiftStart || '09:00'} – ${emp.shiftEnd || '18:00'}</strong></div>
              <div>📍 Site: <strong>${emp.assignedSite || 'SW_Office'}</strong></div>
              <div>📱 Bound: <span style="font-family: monospace;">${boundInfo}</span></div>
              <div>WA Status: <strong>${emp.inWhatsAppGroup ? '🟢 In Group' : '⚪ Bot Broadcast'}</strong></div>
            </div>
            <div class="admin-card-actions">
              <button type="button" class="btn-admin-action" onclick="app.openEditShiftModal('${emp.phone}')">
                ✏️ Edit Shift
              </button>
              ${emp.boundDeviceId ? `
                <button type="button" class="btn-admin-action danger" onclick="app.unlinkAdminDevice('${emp.phone}')">
                  🔄 Unlink Device
                </button>
              ` : ''}
              ${!isAdmin ? `
                <button type="button" class="btn-admin-action danger" onclick="app.deleteAdminEmployee('${emp.phone}', '${emp.name.replace(/'/g, "\\'")}')">
                  🗑️ Delete
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');
    } catch (e) {
      if (listEl) listEl.innerHTML = '<p style="color: var(--danger); font-size: 13px; text-align: center;">Failed to load roster. Check server connection.</p>';
    }
  }

  // --- MODAL: ADD EMPLOYEE ---
  openAddEmployeeModal() {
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
        headers: {
          'Authorization': 'Bearer ' + (this.adminToken || '2026'),
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true'
        },
        body: JSON.stringify({
          name,
          phone,
          company,
          shiftStart,
          shiftEnd,
          assignedSite,
          active: true
        })
      });

      if (res.ok) {
        alert(`✅ Employee ${name} (+91 ${phone}) successfully registered in roster!`);
        this.closeAddEmployeeModal();
        this.loadAdminDashboardRoster();
      } else {
        const data = await res.json();
        errBox.innerText = data.error || 'Failed to save employee. Check admin permissions.';
        errBox.style.display = 'block';
      }
    } catch (e) {
      errBox.innerText = '⚠️ Server connection error while saving employee.';
      errBox.style.display = 'block';
    }
  }

  // --- MODAL: EDIT EMPLOYEE SHIFT & SITE ---
  openEditShiftModal(phone) {
    const emp = this.cachedRoster.find(e => e.phone === phone);
    if (!emp) return;

    document.getElementById('edit-shift-phone').value = emp.phone;
    document.getElementById('edit-shift-name').value = emp.name;
    document.getElementById('edit-shift-company').value = emp.company || 'sw';
    document.getElementById('edit-shift-start').value = emp.shiftStart || '09:00';
    document.getElementById('edit-shift-end').value = emp.shiftEnd || '18:00';
    document.getElementById('edit-shift-site').value = emp.assignedSite || 'SW_Office';
    document.getElementById('edit-shift-subtitle').innerText = `Configuring hours for ${emp.name} (+91 ${emp.phone})`;
    document.getElementById('edit-shift-error').style.display = 'none';

    document.getElementById('modal-edit-shift').style.display = 'flex';
  }

  closeEditShiftModal() {
    document.getElementById('modal-edit-shift').style.display = 'none';
  }

  async saveShiftEdit() {
    const phone = document.getElementById('edit-shift-phone').value;
    const name = document.getElementById('edit-shift-name').value;
    const company = document.getElementById('edit-shift-company').value;
    const shiftStart = (document.getElementById('edit-shift-start').value || '09:00').trim();
    const shiftEnd = (document.getElementById('edit-shift-end').value || '18:00').trim();
    const assignedSite = document.getElementById('edit-shift-site').value;
    const errBox = document.getElementById('edit-shift-error');

    errBox.style.display = 'none';

    try {
      const res = await fetch(`${this.apiBase}/api/admin/employees`, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + (this.adminToken || '2026'),
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true'
        },
        body: JSON.stringify({
          phone,
          name,
          company,
          shiftStart,
          shiftEnd,
          assignedSite,
          active: true
        })
      });

      if (res.ok) {
        alert(`✅ Shift updated successfully for ${name} (${shiftStart} – ${shiftEnd})!`);
        this.closeEditShiftModal();
        this.loadAdminDashboardRoster();
      } else {
        const data = await res.json();
        errBox.innerText = data.error || 'Failed to update shift.';
        errBox.style.display = 'block';
      }
    } catch (e) {
      errBox.innerText = '⚠️ Server connection error while updating shift.';
      errBox.style.display = 'block';
    }
  }

  async unlinkAdminDevice(phone) {
    if (!confirm(`Are you sure you want to unlink the hardware device for +91 ${phone}? The employee can log in on a new phone.`)) return;

    try {
      const res = await fetch(`${this.apiBase}/api/admin/reset-device`, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + (this.adminToken || '2026'),
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true'
        },
        body: JSON.stringify({ phone })
      });

      if (res.ok) {
        alert(`✅ Device unlinked! Employee +91 ${phone} can now bind a new device.`);
        this.loadAdminDashboardRoster();
      } else {
        alert('Failed to unlink device. Please check server authorization.');
      }
    } catch (e) {
      alert('Error unlinking device. Check internet connection.');
    }
  }

  async deleteAdminEmployee(phone, name) {
    if (!confirm(`⚠️ Are you sure you want to DELETE ${name} (+91 ${phone}) from the attendance roster? They will no longer be able to log in or punch attendance.`)) return;

    try {
      const res = await fetch(`${this.apiBase}/api/admin/delete-employee`, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + (this.adminToken || '2026'),
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true'
        },
        body: JSON.stringify({ phone })
      });

      if (res.ok) {
        alert(`🗑️ Employee ${name} (+91 ${phone}) has been removed from the roster.`);
        this.loadAdminDashboardRoster();
      } else {
        alert('Failed to delete employee from server.');
      }
    } catch (e) {
      alert('Error deleting employee. Check internet connection.');
    }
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

    if (!badge || !desc) return;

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

    if (!this.userCoords || !badge) return;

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
      if (title) title.innerText = `Verified On-Site: ${nearestSite.shortName}`;
      desc.innerText = `कार्यस्थल सीमा के भीतर (~${distStr} away, limit: ${allowedRadius}m). Hardware GPS verified.`;
    } else {
      badge.className = 'geofence-badge badge-danger';
      badge.innerText = '🔴 OUTSIDE WORKPLACE AREA';
      if (title) title.innerText = `Outside: ${nearestSite ? nearestSite.shortName : 'Workplace'}`;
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

    const inactView = document.getElementById('duty-inactive-view');
    const actView = document.getElementById('duty-active-view');
    const dutyBadge = document.getElementById('dash-duty-badge');
    const loginMeta = document.getElementById('dash-login-meta');

    if (inactView) inactView.style.display = 'none';
    if (actView) actView.style.display = 'block';
    if (dutyBadge) {
      dutyBadge.className = 'duty-status-badge active';
      dutyBadge.innerText = '🟢 DUTY ACTIVE';
    }
    if (loginMeta && this.activeShift) {
      loginMeta.innerText = `Punched in at: ${this.activeShift.loginTimeStr} (${this.activeShift.siteName})`;
    }

    const updateTimer = () => {
      if (!this.activeShift) return;

      const diffMs = Date.now() - this.activeShift.loginTimestamp;
      const totalSec = Math.floor(diffMs / 1000);
      const hours = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = totalSec % 60;

      const pad = n => String(n).padStart(2, '0');
      const timerEl = document.getElementById('dash-elapsed-timer');
      if (timerEl) timerEl.innerText = `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;

      const diffHours = diffMs / (1000 * 60 * 60);
      const progressPercent = Math.min(100, Math.round((diffHours / 8.0) * 100));
      const progFill = document.getElementById('duty-progress-fill');
      if (progFill) progFill.style.width = `${progressPercent}%`;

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
  }

  stopDutyTimer() {
    if (this.dutyTimerInterval) clearInterval(this.dutyTimerInterval);
    this.dutyTimerInterval = null;
    this.activeShift = null;
    localStorage.removeItem('app_active_shift');

    const inactView = document.getElementById('duty-inactive-view');
    const actView = document.getElementById('duty-active-view');
    const dutyBadge = document.getElementById('dash-duty-badge');

    if (inactView) inactView.style.display = 'block';
    if (actView) actView.style.display = 'none';
    if (dutyBadge) {
      dutyBadge.className = 'duty-status-badge';
      dutyBadge.innerText = '⚪ NOT PUNCHED IN';
    }
    this.updateButtonStates();
  }

  updateButtonStates() {
    const btnIn = document.getElementById('btn-punch-in');
    const btnOut = document.getElementById('btn-punch-out');

    if (!btnIn || !btnOut) return;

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
          title: 'चेतावनी: 4 घंटे से कम ड्यूटी (No Pay Warning)',
          message: 'आप लॉगिन के 4 घंटे के भीतर लॉगआउट कर रहे हैं। 4 घंटे से कम ड्यूटी पर <strong>कोई वेतन नहीं (NO PAY / ABSENT)</strong> मान्य होगा। क्या आप फिर भी लॉगआउट करना चाहते हैं?',
          elapsed: hoursStr,
          tier: 'Policy: No Pay / Absent (शून्य वेतन)',
          confirmText: 'लॉगआउट करें (No Pay)'
        });
      } else if (diffHours < 7.0) {
        this.openWarningModal({
          icon: '⚠️',
          title: 'हाफ डे सूचना (Half Day Notice)',
          message: 'आपकी ड्यूटी 4 घंटे से अधिक किंतु 7 घंटे से कम हुई है। इस समय लॉगआउट करने पर <strong>हाफ डे (HALF DAY)</strong> गिना जाएगा।',
          elapsed: hoursStr,
          tier: 'Policy: Half Day (0.5 वेतन)',
          confirmText: 'हाफ डे लॉगआउट करें'
        });
      } else if (diffHours < 8.0) {
        this.openWarningModal({
          icon: '⏱️',
          title: 'समय पूर्व लॉगआउट (Early Logout Reminder)',
          message: 'आपकी शिफ्ट लगभग पूरी होने वाली है। कृपया अपनी पूरी निर्धारित शिफ्ट समाप्त करके ही लॉगआउट करें।',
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

  async executePunch(action) {
    const payload = {
      action,
      company: this.currentEmployee.company || 'sw',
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
    this.showAdminDashboard();
  }

  // Legacy Admin Modal fallback
  async openAdminModal() {
    document.getElementById('modal-admin').style.display = 'flex';
    await this.loadAdminRoster();
  }

  closeAdminModal() {
    document.getElementById('modal-admin').style.display = 'none';
  }

  async loadAdminRoster() {
    return this.loadAdminDashboardRoster();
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
