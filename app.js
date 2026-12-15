/**
 * ============================================================================
 * وحدة التحكم الرئيسية (Application Controller & UI Engine)
 * - تعتمد بالكامل على Firebase Authentication (لا توجد أي كلمات مرور في الكود)
 * - تتيح تغيير كلمة المرور من داخل التطبيق وتحديث التشفير السحابي تلقائياً
 * - تعزل بشكل صارم بين قسم مشاريع العرض وقسم مشاريع العملاء
 * ============================================================================
 */
import {
  auth,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential
} from "./firebase-config.js";
import { CryptoVault } from "./crypto.js";
import { StorageService } from "./storage.js";

document.addEventListener('DOMContentLoaded', () => {
  const vault = new CryptoVault();
  const storage = new StorageService(vault);

  const state = {
    activeWorkspace: 'portfolio',
    portfolioProjects: [],
    clientProjects: [],
    pendingDelete: null
  };

  function escapeHTML(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function isValidProjectUrl(urlString) {
    if (!urlString || typeof urlString !== 'string') return false;
    const trimmed = urlString.trim();
    try {
      const parsed = new URL(trimmed);
      const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
      const hasValidHost = parsed.hostname.includes('.') && parsed.hostname.length >= 4;
      return isHttp && hasValidHost;
    } catch (_) {
      return false;
    }
  }

  function formatArabicDate(isoString) {
    if (!isoString) return '';
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(isoString));
  }

  function buildWhatsAppUrl(phone) {
    const digitsOnly = phone.replace(/[^\d]/g, '');
    return `https://wa.me/${digitsOnly}`;
  }

  function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icon = type === 'success' ? '✅' : type === 'error' ? '⚠️' : 'ℹ️';
    toast.innerHTML = `<span>${icon}</span><span>${escapeHTML(message)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-20px)';
      setTimeout(() => toast.remove(), 250);
    }, 3400);
  }

  function updateSyncBadge(statusText, isSyncing = false) {
    const dot = document.querySelector('#sync-indicator .status-dot');
    const textEl = document.getElementById('sync-text');
    textEl.textContent = statusText;
    if (isSyncing) {
      dot.classList.add('syncing');
    } else {
      dot.classList.remove('syncing');
    }
  }

  function translateFirebaseAuthError(code) {
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'البريد الإلكتروني أو كلمة المرور غير صحيحة. تأكد من إدخال بيانات الحساب المسجل في Firebase.';
      case 'auth/invalid-email':
        return 'صيغة البريد الإلكتروني غير صحيحة.';
      case 'auth/too-many-requests':
        return 'تم حظر المحاولات مؤقتاً بسبب تكرار الإدخال الخاطئ. حاول لاحقاً.';
      case 'auth/network-request-failed':
        return 'تعذر الاتصال بخوادم Firebase. تأكد من اتصالك بالإنترنت.';
      default:
        return 'فشل تسجيل الدخول. تأكد من تفعيل Email/Password في إعدادات Firebase Authentication.';
    }
  }

  const vaultForm = document.getElementById('vault-form');
  const emailInput = document.getElementById('owner-email');
  const masterPasswordInput = document.getElementById('master-password');
  const vaultError = document.getElementById('vault-error');
  const togglePwdBtn = document.getElementById('toggle-password-btn');

  togglePwdBtn.addEventListener('click', () => {
    const isPassword = masterPasswordInput.type === 'password';
    masterPasswordInput.type = isPassword ? 'text' : 'password';
    togglePwdBtn.textContent = isPassword ? '🙈' : '👁️';
  });

  vaultForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    vaultError.classList.add('hidden');

    const email = emailInput.value.trim();
    const password = masterPasswordInput.value;

    if (!email || !password) {
      vaultError.textContent = 'يرجى إدخال البريد الإلكتروني وكلمة المرور المسجلة في Firebase.';
      vaultError.classList.remove('hidden');
      return;
    }

    const unlockBtn = document.getElementById('unlock-vault-btn');
    unlockBtn.disabled = true;
    unlockBtn.innerHTML = '<span>جاري التحقق من Firebase وفك التشفير...</span>';

    try {
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      const user = userCredential.user;

      await vault.deriveKeyFromSession(user.uid, password);
      storage.setUserUid(user.uid);

      try {
        state.portfolioProjects = await storage.loadWorkspaceData('portfolio');
        state.clientProjects = await storage.loadWorkspaceData('clients');
      } catch (decryptErr) {
        vaultError.textContent =
          'تم تسجيل الدخول في Firebase، لكن تعذر فك تشفير البيانات القديمة لأن كلمة المرور تغيرت من خارج التطبيق. استخدم كلمة المرور السابقة لفك التشفير ثم غيّرها من داخل التطبيق.';
        vaultError.classList.remove('hidden');
        await signOut(auth);
        vault.lock();
        return;
      }

      document.getElementById('logged-user-email').textContent = user.email;
      emailInput.value = '';
      masterPasswordInput.value = '';
      document.getElementById('vault-screen').classList.add('hidden');
      document.getElementById('app-shell').classList.remove('hidden');

      renderPortfolioSection();
      renderClientsSection();
      showToast('تم تسجيل الدخول عبر Firebase وفك تشفير الخزنة بنجاح');
    } catch (err) {
      console.error(err);
      vaultError.textContent = translateFirebaseAuthError(err.code);
      vaultError.classList.remove('hidden');
    } finally {
      unlockBtn.disabled = false;
      unlockBtn.innerHTML = '<span>تسجيل الدخول وفك التشفير</span><span class="btn-icon">🔐</span>';
    }
  });

  document.getElementById('lock-vault-btn').addEventListener('click', async () => {
    await signOut(auth);
    vault.lock();
    state.portfolioProjects = [];
    state.clientProjects = [];
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('vault-screen').classList.remove('hidden');
    showToast('تم تسجيل الخروج وقفل الخزنة بنجاح', 'info');
  });

  const openChangePwdBtn = document.getElementById('open-change-pwd-btn');
  const changePwdForm = document.getElementById('change-password-form');
  const changePwdError = document.getElementById('change-pwd-error');

  openChangePwdBtn.addEventListener('click', () => {
    changePwdForm.reset();
    changePwdError.classList.add('hidden');
    openModal('change-password-modal');
  });

  changePwdForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    changePwdError.classList.add('hidden');

    const currentPwd = document.getElementById('current-pwd-verify').value;
    const newPwd = document.getElementById('new-pwd-input').value;
    const confirmNewPwd = document.getElementById('confirm-new-pwd-input').value;

    if (!currentPwd || !newPwd || newPwd.length < 6) {
      changePwdError.textContent = 'يجب أن تكون كلمة المرور الجديدة 6 أحرف على الأقل.';
      changePwdError.classList.remove('hidden');
      return;
    }

    if (newPwd !== confirmNewPwd) {
      changePwdError.textContent = 'كلمة المرور الجديدة وتأكيدها غير متطابقين.';
      changePwdError.classList.remove('hidden');
      return;
    }

    const user = auth.currentUser;
    if (!user) return;

    const saveBtn = document.getElementById('save-new-pwd-btn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'جاري التحديث وإعادة التشفير...';

    try {
      const credential = EmailAuthProvider.credential(user.email, currentPwd);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPwd);

      await vault.deriveKeyFromSession(user.uid, newPwd);
      await persistPortfolioState();
      await persistClientsState();

      closeModal('change-password-modal');
      showToast('تم تحديث كلمة المرور في Firebase وإعادة تشفير جميع بياناتك بنجاح');
    } catch (err) {
      console.error(err);
      if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        changePwdError.textContent = 'كلمة المرور الحالية غير صحيحة.';
      } else {
        changePwdError.textContent = 'تعذر تحديث كلمة المرور. تأكد من اتصالك بالإنترنت.';
      }
      changePwdError.classList.remove('hidden');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'تحديث كلمة المرور وإعادة التشفير';
    }
  });

  document.querySelectorAll('.workspace-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const targetWorkspace = tabBtn.dataset.workspace;
      state.activeWorkspace = targetWorkspace;

      document.querySelectorAll('.workspace-tab').forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tabBtn.classList.add('active');
      tabBtn.setAttribute('aria-selected', 'true');

      document.getElementById('section-portfolio').classList.toggle('hidden', targetWorkspace !== 'portfolio');
      document.getElementById('section-clients').classList.toggle('hidden', targetWorkspace !== 'clients');
    });
  });

  document.querySelectorAll('.sub-tabs').forEach((tabGroup) => {
    const buttons = tabGroup.querySelectorAll('.sub-tab');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const parentSection = btn.closest('.workspace-view');
        buttons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');

        parentSection.querySelectorAll('.tab-pane').forEach((pane) => {
          pane.classList.add('hidden');
        });
        document.getElementById(btn.dataset.target).classList.remove('hidden');
      });
    });
  });

  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  themeToggleBtn.addEventListener('click', () => {
    const htmlEl = document.documentElement;
    const currentTheme = htmlEl.getAttribute('data-theme');
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    htmlEl.setAttribute('data-theme', nextTheme);
    themeToggleBtn.textContent = nextTheme === 'dark' ? '☀️' : '🌙';
  });

  function openModal(modalId) {
    document.getElementById(modalId).classList.remove('hidden');
  }

  function closeModal(modalId) {
    document.getElementById(modalId).classList.add('hidden');
  }

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal(btn.dataset.closeModal);
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        backdrop.classList.add('hidden');
      }
    });
  });

  const openPortfolioModalBtn = document.getElementById('open-portfolio-modal-btn');
  const portfolioForm = document.getElementById('portfolio-form');
  const portfolioSearchInput = document.getElementById('portfolio-search');

  openPortfolioModalBtn.addEventListener('click', () => {
    portfolioForm.reset();
    document.getElementById('portfolio-edit-id').value = '';
    document.getElementById('portfolio-modal-title').textContent = 'إضافة مشروع عرض جديد';
    document.getElementById('portfolio-form-error').classList.add('hidden');
    openModal('portfolio-modal');
  });

  portfolioForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('portfolio-form-error');
    errorEl.classList.add('hidden');

    const editId = document.getElementById('portfolio-edit-id').value;
    const name = document.getElementById('portfolio-name').value.trim();
    const details = document.getElementById('portfolio-details').value.trim();

    if (!name || !details) {
      errorEl.textContent = 'جميع الحقول مطلوبة: يرجى إدخال اسم المشروع وتفاصيله.';
      errorEl.classList.remove('hidden');
      return;
    }

    if (editId) {
      const idx = state.portfolioProjects.findIndex((p) => p.id === editId);
      if (idx !== -1) {
        state.portfolioProjects[idx].name = name;
        state.portfolioProjects[idx].details = details;
      }
    } else {
      const newProject = {
        id: `port_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        details,
        status: 'in_progress',
        repoUrl: '',
        createdAt: new Date().toISOString(),
        completedAt: null
      };
      state.portfolioProjects.unshift(newProject);
    }

    await persistPortfolioState();
    renderPortfolioSection();
    closeModal('portfolio-modal');
    showToast(editId ? 'تم تحديث مشروع العرض' : 'تم حفظ المشروع في قائمة قيد التنفيذ');
  });

  portfolioSearchInput.addEventListener('input', () => renderPortfolioSection());

  async function persistPortfolioState() {
    updateSyncBadge('جاري التشفير والرفع لـ Firebase...', true);
    const res = await storage.saveWorkspaceData('portfolio', state.portfolioProjects);
    updateSyncBadge(res.mode === 'cloud' ? 'متزامن ومشفر سحابياً' : 'محفوظ محلياً (بانتظار الإنترنت)', false);
  }

  function renderPortfolioSection() {
    const query = portfolioSearchInput.value.trim().toLowerCase();
    const filtered = state.portfolioProjects.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        p.details.toLowerCase().includes(query)
    );

    const inProgress = filtered.filter((p) => p.status === 'in_progress');
    const completed = filtered.filter((p) => p.status === 'completed');

    document.getElementById('portfolio-inprogress-count').textContent =
      state.portfolioProjects.filter((p) => p.status === 'in_progress').length;
    document.getElementById('portfolio-completed-count').textContent =
      state.portfolioProjects.filter((p) => p.status === 'completed').length;

    const inProgressGrid = document.getElementById('portfolio-inprogress-grid');
    const completedGrid = document.getElementById('portfolio-completed-grid');

    if (inProgress.length === 0) {
      inProgressGrid.innerHTML = `
        <div class="empty-state">
          <span class="empty-state-icon">🚀</span>
          <p>لا توجد مشاريع عرض قيد التنفيذ حالياً. ابدأ بإضافة مشروع جديد لبناء معرض أعمالك!</p>
        </div>`;
    } else {
      inProgressGrid.innerHTML = inProgress
        .map(
          (project) => `
        <article class="project-card in-progress">
          <div>
            <div class="card-top">
              <h3 class="card-title">${escapeHTML(project.name)}</h3>
              <span class="status-badge pending">قيد التنفيذ</span>
            </div>
            <p class="card-details" style="margin-top: 0.85rem;">${escapeHTML(project.details)}</p>
          </div>

          <div>
            <div class="card-dates" style="margin-bottom: 0.75rem;">
              <span>📅 تاريخ الإنشاء: ${formatArabicDate(project.createdAt)}</span>
            </div>
            <div class="card-footer">
              <button type="button" class="btn btn-success btn-sm" data-action="complete-portfolio" data-id="${project.id}">
                <span>تم الانتهاء من المشروع</span>
                <span>✓</span>
              </button>
              <div class="card-icon-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-action="edit-portfolio" data-id="${project.id}" title="تعديل">✏️</button>
                <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-portfolio" data-id="${project.id}" title="حذف">🗑️</button>
              </div>
            </div>
          </div>
        </article>`
        )
        .join('');
    }

    if (completed.length === 0) {
      completedGrid.innerHTML = `
        <div class="empty-state">
          <span class="empty-state-icon">🏆</span>
          <p>لا توجد مشاريع عرض مكتملة بعد. عند إتمام أي مشروع وإرفاق رابط GitHub سيظهر هنا.</p>
        </div>`;
    } else {
      completedGrid.innerHTML = completed
        .map(
          (project) => `
        <article class="project-card completed">
          <div>
            <div class="card-top">
              <h3 class="card-title">${escapeHTML(project.name)}</h3>
              <span class="status-badge done">مكتمل وجاهز</span>
            </div>
            <p class="card-details" style="margin-top: 0.85rem;">${escapeHTML(project.details)}</p>
          </div>

          <div>
            <div class="card-dates" style="margin-bottom: 0.75rem;">
              <span>📅 الإنشاء: ${formatArabicDate(project.createdAt)}</span>
              <span>🏁 الإنجاز: ${formatArabicDate(project.completedAt)}</span>
            </div>
            <div class="card-footer">
              <a href="${escapeHTML(project.repoUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
                <span>فتح رابط GitHub / المعاينة</span>
                <span>↗</span>
              </a>
              <div class="card-icon-actions">
                <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-portfolio" data-id="${project.id}" title="حذف">🗑️</button>
              </div>
            </div>
          </div>
        </article>`
        )
        .join('');
    }
  }

  const openClientModalBtn = document.getElementById('open-client-modal-btn');
  const clientForm = document.getElementById('client-form');
  const clientsSearchInput = document.getElementById('clients-search');

  openClientModalBtn.addEventListener('click', () => {
    clientForm.reset();
    document.getElementById('client-edit-id').value = '';
    document.getElementById('client-modal-title').textContent = 'إضافة مشروع عميل جديد';
    document.getElementById('client-form-error').classList.add('hidden');
    openModal('client-modal');
  });

  clientForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('client-form-error');
    errorEl.classList.add('hidden');

    const editId = document.getElementById('client-edit-id').value;
    const projectName = document.getElementById('client-project-name').value.trim();
    const clientName = document.getElementById('client-name').value.trim();
    const clientPhone = document.getElementById('client-phone').value.trim();
    const details = document.getElementById('client-details').value.trim();

    if (!projectName || !clientName || !clientPhone || !details) {
      errorEl.textContent = 'جميع الحقول إلزامية لضمان عدم نسيان أي تفصيل يخص العميل.';
      errorEl.classList.remove('hidden');
      return;
    }

    if (editId) {
      const idx = state.clientProjects.findIndex((c) => c.id === editId);
      if (idx !== -1) {
        state.clientProjects[idx].projectName = projectName;
        state.clientProjects[idx].clientName = clientName;
        state.clientProjects[idx].clientPhone = clientPhone;
        state.clientProjects[idx].details = details;
      }
    } else {
      const newClientProject = {
        id: `cli_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        projectName,
        clientName,
        clientPhone,
        details,
        status: 'in_progress',
        repoUrl: '',
        createdAt: new Date().toISOString(),
        completedAt: null
      };
      state.clientProjects.unshift(newClientProject);
    }

    await persistClientsState();
    renderClientsSection();
    closeModal('client-modal');
    showToast(editId ? 'تم تحديث بيانات مشروع العميل' : 'تم حفظ مشروع العميل في قائمة قيد التنفيذ');
  });

  clientsSearchInput.addEventListener('input', () => renderClientsSection());

  async function persistClientsState() {
    updateSyncBadge('جاري التشفير والرفع لـ Firebase...', true);
    const res = await storage.saveWorkspaceData('clients', state.clientProjects);
    updateSyncBadge(res.mode === 'cloud' ? 'متزامن ومشفر سحابياً' : 'محفوظ محلياً (بانتظار الإنترنت)', false);
  }

  function renderClientsSection() {
    const query = clientsSearchInput.value.trim().toLowerCase();
    const filtered = state.clientProjects.filter(
      (c) =>
        c.projectName.toLowerCase().includes(query) ||
        c.clientName.toLowerCase().includes(query) ||
        c.clientPhone.toLowerCase().includes(query) ||
        c.details.toLowerCase().includes(query)
    );

    const inProgress = filtered.filter((c) => c.status === 'in_progress');
    const completed = filtered.filter((c) => c.status === 'completed');

    document.getElementById('clients-inprogress-count').textContent =
      state.clientProjects.filter((c) => c.status === 'in_progress').length;
    document.getElementById('clients-completed-count').textContent =
      state.clientProjects.filter((c) => c.status === 'completed').length;

    const inProgressGrid = document.getElementById('clients-inprogress-grid');
    const completedGrid = document.getElementById('clients-completed-grid');

    if (inProgress.length === 0) {
      inProgressGrid.innerHTML = `
        <div class="empty-state">
          <span class="empty-state-icon">💼</span>
          <p>لا توجد مشاريع عملاء قيد التنفيذ حالياً. أضف مشروع عميل جديد لتوثيق متطلباته بدقة.</p>
        </div>`;
    } else {
      inProgressGrid.innerHTML = inProgress
        .map(
          (item) => `
        <article class="project-card in-progress">
          <div>
            <div class="card-top">
              <h3 class="card-title">${escapeHTML(item.projectName)}</h3>
              <span class="status-badge pending">قيد التنفيذ</span>
            </div>

            <div class="client-meta-box" style="margin-top: 0.85rem;">
              <div class="client-meta-row">
                <span>👤 العميل: <strong>${escapeHTML(item.clientName)}</strong></span>
              </div>
              <div class="client-meta-row">
                <span>📱 الهاتف: <strong dir="ltr">${escapeHTML(item.clientPhone)}</strong></span>
                <div class="client-actions-inline">
                  <button type="button" class="copy-chip" data-copy-phone="${escapeHTML(item.clientPhone)}">نسخ</button>
                  <a href="${buildWhatsAppUrl(item.clientPhone)}" target="_blank" rel="noopener noreferrer" class="whatsapp-chip">واتساب ↗</a>
                </div>
              </div>
            </div>

            <p class="card-details" style="margin-top: 0.75rem;">${escapeHTML(item.details)}</p>
          </div>

          <div>
            <div class="card-dates" style="margin-bottom: 0.75rem;">
              <span>📅 تاريخ استلام الطلب: ${formatArabicDate(item.createdAt)}</span>
            </div>
            <div class="card-footer">
              <button type="button" class="btn btn-success btn-sm" data-action="complete-client" data-id="${item.id}">
                <span>تم الانتهاء من المشروع</span>
                <span>✓</span>
              </button>
              <div class="card-icon-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-action="edit-client" data-id="${item.id}" title="تعديل">✏️</button>
                <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-client" data-id="${item.id}" title="حذف">🗑️</button>
              </div>
            </div>
          </div>
        </article>`
        )
        .join('');
    }

    if (completed.length === 0) {
      completedGrid.innerHTML = `
        <div class="empty-state">
          <span class="empty-state-icon">📦</span>
          <p>أرشيف مشاريع العملاء المكتملة فارغ حالياً.</p>
        </div>`;
    } else {
      completedGrid.innerHTML = completed
        .map(
          (item) => `
        <article class="project-card completed">
          <div>
            <div class="card-top">
              <h3 class="card-title">${escapeHTML(item.projectName)}</h3>
              <span class="status-badge done">تم التسليم</span>
            </div>

            <div class="client-meta-box" style="margin-top: 0.85rem;">
              <div class="client-meta-row">
                <span>👤 العميل: <strong>${escapeHTML(item.clientName)}</strong></span>
              </div>
              <div class="client-meta-row">
                <span>📱 الهاتف: <strong dir="ltr">${escapeHTML(item.clientPhone)}</strong></span>
                <div class="client-actions-inline">
                  <button type="button" class="copy-chip" data-copy-phone="${escapeHTML(item.clientPhone)}">نسخ</button>
                  <a href="${buildWhatsAppUrl(item.clientPhone)}" target="_blank" rel="noopener noreferrer" class="whatsapp-chip">واتساب ↗</a>
                </div>
              </div>
            </div>

            <p class="card-details" style="margin-top: 0.75rem;">${escapeHTML(item.details)}</p>
          </div>

          <div>
            <div class="card-dates" style="margin-bottom: 0.75rem;">
              <span>📅 الاستلام: ${formatArabicDate(item.createdAt)}</span>
              <span>🏁 التسليم: ${formatArabicDate(item.completedAt)}</span>
            </div>
            <div class="card-footer">
              <a href="${escapeHTML(item.repoUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
                <span>رابط المشروع النهائي / GitHub</span>
                <span>↗</span>
              </a>
              <div class="card-icon-actions">
                <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete-client" data-id="${item.id}" title="حذف">🗑️</button>
              </div>
            </div>
          </div>
        </article>`
        )
        .join('');
    }
  }

  const completeForm = document.getElementById('complete-form');
  const projectRepoUrlInput = document.getElementById('project-repo-url');
  const completeFormError = document.getElementById('complete-form-error');

  function triggerCompletionModal(workspace, projectId) {
    completeForm.reset();
    completeFormError.classList.add('hidden');
    document.getElementById('complete-workspace-type').value = workspace;
    document.getElementById('complete-project-id').value = projectId;

    const labelEl = document.getElementById('complete-url-label');
    labelEl.innerHTML =
      workspace === 'portfolio'
        ? 'رابط المشروع على GitHub أو رابط المعاينة <span class="required">*</span>'
        : 'رابط المشروع النهائي / GitHub <span class="required">*</span>';

    openModal('complete-modal');
    setTimeout(() => projectRepoUrlInput.focus(), 100);
  }

  completeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    completeFormError.classList.add('hidden');

    const workspace = document.getElementById('complete-workspace-type').value;
    const projectId = document.getElementById('complete-project-id').value;
    const urlValue = projectRepoUrlInput.value.trim();

    if (!isValidProjectUrl(urlValue)) {
      completeFormError.textContent =
        'رابط غير صالح! يجب إدخال رابط صحيح يبدأ بـ https:// (مثال: https://github.com/user/repo) قبل إتمام المشروع.';
      completeFormError.classList.remove('hidden');
      projectRepoUrlInput.focus();
      return;
    }

    if (workspace === 'portfolio') {
      const idx = state.portfolioProjects.findIndex((p) => p.id === projectId);
      if (idx !== -1) {
        state.portfolioProjects[idx].status = 'completed';
        state.portfolioProjects[idx].repoUrl = urlValue;
        state.portfolioProjects[idx].completedAt = new Date().toISOString();
        await persistPortfolioState();
        renderPortfolioSection();
      }
    } else if (workspace === 'clients') {
      const idx = state.clientProjects.findIndex((c) => c.id === projectId);
      if (idx !== -1) {
        state.clientProjects[idx].status = 'completed';
        state.clientProjects[idx].repoUrl = urlValue;
        state.clientProjects[idx].completedAt = new Date().toISOString();
        await persistClientsState();
        renderClientsSection();
      }
    }

    closeModal('complete-modal');
    showToast('تم إرفاق الرابط ونقل المشروع إلى قائمة المكتملة بنجاح');
  });

  document.querySelector('.main-container').addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy-phone]');
    if (copyBtn) {
      const phone = copyBtn.dataset.copyPhone;
      navigator.clipboard.writeText(phone).then(() => {
        showToast(`تم نسخ الرقم: ${phone}`);
      });
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn) return;

    const action = actionBtn.dataset.action;
    const id = actionBtn.dataset.id;

    if (action === 'complete-portfolio') {
      triggerCompletionModal('portfolio', id);
    } else if (action === 'edit-portfolio') {
      const item = state.portfolioProjects.find((p) => p.id === id);
      if (!item) return;
      document.getElementById('portfolio-edit-id').value = item.id;
      document.getElementById('portfolio-name').value = item.name;
      document.getElementById('portfolio-details').value = item.details;
      document.getElementById('portfolio-modal-title').textContent = 'تعديل مشروع العرض';
      document.getElementById('portfolio-form-error').classList.add('hidden');
      openModal('portfolio-modal');
    } else if (action === 'delete-portfolio') {
      state.pendingDelete = { workspace: 'portfolio', id };
      openModal('confirm-delete-modal');
    }

    if (action === 'complete-client') {
      triggerCompletionModal('clients', id);
    } else if (action === 'edit-client') {
      const item = state.clientProjects.find((c) => c.id === id);
      if (!item) return;
      document.getElementById('client-edit-id').value = item.id;
      document.getElementById('client-project-name').value = item.projectName;
      document.getElementById('client-name').value = item.clientName;
      document.getElementById('client-phone').value = item.clientPhone;
      document.getElementById('client-details').value = item.details;
      document.getElementById('client-modal-title').textContent = 'تعديل بيانات مشروع العميل';
      document.getElementById('client-form-error').classList.add('hidden');
      openModal('client-modal');
    } else if (action === 'delete-client') {
      state.pendingDelete = { workspace: 'clients', id };
      openModal('confirm-delete-modal');
    }
  });

  document.getElementById('execute-delete-btn').addEventListener('click', async () => {
    if (!state.pendingDelete) return;
    const { workspace, id } = state.pendingDelete;

    if (workspace === 'portfolio') {
      state.portfolioProjects = state.portfolioProjects.filter((p) => p.id !== id);
      await persistPortfolioState();
      renderPortfolioSection();
    } else if (workspace === 'clients') {
      state.clientProjects = state.clientProjects.filter((c) => c.id !== id);
      await persistClientsState();
      renderClientsSection();
    }

    state.pendingDelete = null;
    closeModal('confirm-delete-modal');
    showToast('تم حذف المشروع نهائياً من الخزنة', 'info');
  });
});