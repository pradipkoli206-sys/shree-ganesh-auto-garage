import React, { useState } from 'react';
import {
  Save,
  Download,
  Upload,
  RefreshCw,
  Trash2,
  RotateCcw,
  Plus,
  ShieldAlert,
  FileText,
  Copy,
  Check,
  CloudDownload,
  Cloud,
  CloudOff,
  CheckCircle2,
  Store,
  ArrowRight,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { generateId } from '../db/database';
import type { FullBackupPayload, GarageSettings, LanguageMode } from '../types';
import { formatISTDateTime } from '../utils/timezone';
import { exportReadableBackupPDF } from '../utils/pdfExport';
import { GOOGLE_APPS_SCRIPT_CODE, GOOGLE_SHEET_TAB_NAMES } from '../utils/cloudSync';
import {
  formatFirebaseConfigSnippet,
  isValidBackupPayloadStructure,
  parseFirebaseConfigInput,
  sanitizeGarageFilenamePrefix,
} from '../utils/shopCloudConfig';

type SettingsTab = 'shop_setup' | 'garage' | 'quick_buttons' | 'backup_sync' | 'trash' | 'audit';

export const SettingsBackupView: React.FC = () => {
  const {
    data,
    notify,
    saveSettings,
    setActiveSection,
    shopCloudConfig,
    firebaseStatus,
    isFirstLaunchSetup,
    saveShopAndCloudSetup,
    isSyncingCloud,
    runExportBackup,
    runRestoreBackup,
    runCloudSync,
    fetchCloudRestoreBackup,
    restoreDeletedRecord,
    permanentlyDeleteRecord,
  } = useApp();

  const [tab, setTab] = useState<SettingsTab>('shop_setup');
  const [form, setForm] = useState<GarageSettings>(data.settings);
  const [setupGarageName, setSetupGarageName] = useState(
    shopCloudConfig?.garageName || (data.settings.garageName !== 'Auto Garage' ? data.settings.garageName : '')
  );
  const [setupOwnerName, setSetupOwnerName] = useState(
    shopCloudConfig?.ownerName ?? data.settings.ownerName ?? ''
  );
  const [setupAddress, setSetupAddress] = useState(shopCloudConfig?.address ?? data.settings.address ?? '');
  const [setupMobile, setSetupMobile] = useState(shopCloudConfig?.mobile ?? data.settings.mobile ?? '');
  const [setupUpiId, setSetupUpiId] = useState(shopCloudConfig?.upiId ?? data.settings.upiId ?? '');
  const [setupSheetsUrl, setSetupSheetsUrl] = useState(
    shopCloudConfig?.googleSheetsUrl ?? data.settings.cloudSyncWebhookUrl ?? ''
  );
  const [setupFirebaseSnippet, setSetupFirebaseSnippet] = useState(
    shopCloudConfig?.firebaseRawSnippet || formatFirebaseConfigSnippet(shopCloudConfig?.firebaseConfig)
  );
  const [connectingSetup, setConnectingSetup] = useState(false);

  // Quick repair button add (name + type only; price entered manually on POS)
  const [newBtnLabel, setNewBtnLabel] = useState('');
  const [newBtnType, setNewBtnType] = useState<'labour' | 'outside_work'>('labour');

  // Restore confirmation
  const [pendingRestore, setPendingRestore] = useState<FullBackupPayload | null>(null);
  const [restoreSource, setRestoreSource] = useState<'file' | 'sheets'>('file');
  const [syncing, setSyncing] = useState(false);
  const [restoringFromCloud, setRestoringFromCloud] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [exportingBackupPdf, setExportingBackupPdf] = useState(false);
  const [confirmPermDelete, setConfirmPermDelete] = useState<{
    store: 'customers' | 'products' | 'bills' | 'job_cards' | 'suppliers' | 'expenses';
    id: string;
    label: string;
  } | null>(null);

  React.useEffect(() => {
    setForm(data.settings);
  }, [data.settings]);

  React.useEffect(() => {
    if (!shopCloudConfig) return;
    setSetupGarageName(shopCloudConfig.garageName);
    setSetupOwnerName(shopCloudConfig.ownerName ?? '');
    setSetupAddress(shopCloudConfig.address);
    setSetupMobile(shopCloudConfig.mobile);
    setSetupUpiId(shopCloudConfig.upiId);
    setSetupSheetsUrl(shopCloudConfig.googleSheetsUrl);
    setSetupFirebaseSnippet(
      shopCloudConfig.firebaseRawSnippet || formatFirebaseConfigSnippet(shopCloudConfig.firebaseConfig)
    );
  }, [shopCloudConfig]);

  const parsedFirebasePreview = React.useMemo(
    () => parseFirebaseConfigInput(setupFirebaseSnippet),
    [setupFirebaseSnippet]
  );

  const handleSaveShopCloudSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectingSetup(true);
    try {
      await saveShopAndCloudSetup({
        garageName: setupGarageName,
        ownerName: setupOwnerName,
        address: setupAddress,
        mobile: setupMobile,
        upiId: setupUpiId,
        googleSheetsUrl: setupSheetsUrl,
        firebaseRawSnippet: setupFirebaseSnippet,
      });
    } finally {
      setConnectingSetup(false);
    }
  };

  const handleSaveGarageSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSettings(form);
  };

  const handleDownloadReadableBackupPdf = async () => {
    setExportingBackupPdf(true);
    try {
      await exportReadableBackupPDF(data);
      notify('success', 'Readable Backup PDF exported.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not export Readable Backup PDF.');
    } finally {
      setExportingBackupPdf(false);
    }
  };

  const handleDownloadBackup = async () => {
    const payload = await runExportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const prefix = sanitizeGarageFilenamePrefix(data.settings.garageName);
    a.download = `${prefix}_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBackupFilePick = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as FullBackupPayload;
        if (!isValidBackupPayloadStructure(parsed)) {
          notify('error', 'Invalid backup JSON file.');
          return;
        }
        setRestoreSource('file');
        setPendingRestore(parsed);
      } catch {
        notify('error', 'Could not parse JSON backup file.');
      }
    };
    reader.readAsText(file);
  };

  const handleCopyAppsScript = async () => {
    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = GOOGLE_APPS_SCRIPT_CODE;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedScript(true);
      notify('success', 'Google Apps Script copied to clipboard.');
      window.setTimeout(() => setCopiedScript(false), 2500);
    } else {
      notify('error', 'Could not copy automatically. Please select and copy the script manually.');
    }
  };

  const handleRestoreFromSheets = async () => {
    const url = form.cloudSyncWebhookUrl.trim();
    if (!url) {
      notify('error', 'Paste your Google Apps Script Web App URL first.');
      return;
    }
    setRestoringFromCloud(true);
    try {
      const backup = await fetchCloudRestoreBackup(url);
      setRestoreSource('sheets');
      setPendingRestore(backup);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to fetch backup from Google Sheets.');
    } finally {
      setRestoringFromCloud(false);
    }
  };

  // Soft-deleted records across stores
  const trashedItems = [
    ...data.customers
      .filter((c) => c.deletedAt)
      .map((c) => ({ store: 'customers' as const, id: c.id, label: c.name, deletedAt: c.deletedAt! })),
    ...data.products
      .filter((p) => p.deletedAt)
      .map((p) => ({ store: 'products' as const, id: p.id, label: p.name, deletedAt: p.deletedAt! })),
    ...data.bills
      .filter((b) => b.deletedAt)
      .map((b) => ({ store: 'bills' as const, id: b.id, label: `${b.billNumber} (${b.customerName})`, deletedAt: b.deletedAt! })),
    ...data.jobCards
      .filter((j) => j.deletedAt)
      .map((j) => ({ store: 'job_cards' as const, id: j.id, label: `${j.jobCardNumber} (${j.vehicleNumber})`, deletedAt: j.deletedAt! })),
    ...data.suppliers
      .filter((s) => s.deletedAt)
      .map((s) => ({ store: 'suppliers' as const, id: s.id, label: s.name, deletedAt: s.deletedAt! })),
    ...data.expenses
      .filter((e) => e.deletedAt)
      .map((e) => ({ store: 'expenses' as const, id: e.id, label: e.title, deletedAt: e.deletedAt! })),
  ];

  const pendingSyncCount = data.syncQueue.filter((s) => s.status === 'pending').length;
  const failedSyncCount = data.syncQueue.filter((s) => s.status === 'failed').length;

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap gap-1.5">
        {([
          ['shop_setup', 'Shop & Cloud Setup'],
          ['garage', 'Invoice & GST'],
          ['quick_buttons', 'Quick Repair & Units'],
          ['backup_sync', 'Backup & Cloud Sync'],
          ['trash', `Trash Recovery (${trashedItems.length})`],
          ['audit', `Audit Log (${data.auditLogs.length})`],
        ] as Array<[SettingsTab, string]>).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`h-9 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 0: SHOP & CLOUD SETUP (WHITE-LABEL CONFIGURATION) */}
      {tab === 'shop_setup' && (
        <form
          onSubmit={handleSaveShopCloudSetup}
          data-testid="shop-cloud-setup-form"
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
        >
          {isFirstLaunchSetup && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 text-xs text-amber-950">
              <strong className="font-bold">Welcome! First-Time Shop Setup</strong> — Enter your Garage Name, Address, Mobile, UPI ID, and optional Firebase / Google Sheets cloud settings below, then tap <strong>Save &amp; Connect</strong>.
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Shop &amp; Cloud Setup</h2>
                <p className="text-xs text-slate-500">
                  Saved securely in this device&apos;s browser storage and synced when cloud is connected.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="firebase-status-badge"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  firebaseStatus.connected
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {firebaseStatus.connected ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Firebase Connected</span>
                  </>
                ) : (
                  <>
                    <CloudOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Not Configured</span>
                  </>
                )}
              </span>
              {firebaseStatus.connected && firebaseStatus.projectId && (
                <span className="text-[11px] font-mono text-slate-500 bg-slate-50 border border-slate-200 px-2 py-1 rounded-md">
                  {firebaseStatus.projectId}
                </span>
              )}
            </div>
          </div>

          {/* Shop Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="setup-garage-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Garage Name <span className="text-red-600">*</span>
              </label>
              <input
                id="setup-garage-name"
                data-testid="setup-garage-name"
                type="text"
                required
                placeholder="e.g. Royal Auto Garage"
                value={setupGarageName}
                onChange={(e) => setSetupGarageName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label htmlFor="setup-mobile" className="block text-xs font-semibold text-slate-700 mb-1">
                Mobile Number
              </label>
              <input
                id="setup-mobile"
                data-testid="setup-mobile"
                type="tel"
                placeholder="e.g. 9876543210"
                value={setupMobile}
                onChange={(e) => setSetupMobile(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label htmlFor="setup-owner-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Owner Name
              </label>
              <input
                id="setup-owner-name"
                data-testid="setup-owner-name"
                type="text"
                placeholder="e.g. Rajesh Patil (shown as Prop. on bills)"
                value={setupOwnerName}
                onChange={(e) => setSetupOwnerName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label htmlFor="setup-address" className="block text-xs font-semibold text-slate-700 mb-1">
                Shop Address
              </label>
              <input
                id="setup-address"
                data-testid="setup-address"
                type="text"
                placeholder="e.g. Main Road, Near Auto Stand, City"
                value={setupAddress}
                onChange={(e) => setSetupAddress(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label htmlFor="setup-upi-id" className="block text-xs font-semibold text-slate-700 mb-1">
                UPI ID (used on bills &amp; dynamic UPI QR codes)
              </label>
              <input
                id="setup-upi-id"
                data-testid="setup-upi-id"
                type="text"
                placeholder="e.g. yourgarage@upi"
                value={setupUpiId}
                onChange={(e) => setSetupUpiId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label htmlFor="setup-sheets-url" className="block text-xs font-semibold text-slate-700 mb-1">
                Google Apps Script Web App URL (Google Sheets Auto-Sync)
              </label>
              <input
                id="setup-sheets-url"
                data-testid="setup-sheets-url"
                type="url"
                placeholder="https://script.google.com/macros/s/.../exec"
                value={setupSheetsUrl}
                onChange={(e) => setSetupSheetsUrl(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          {/* Firebase Config Paste Box */}
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="setup-firebase-snippet" className="block text-xs font-bold text-slate-800">
                Firebase Config (Optional — Live Cloud Firestore Sync)
              </label>
              <span className="text-[11px] text-slate-500">
                Paste raw <code className="font-mono">const firebaseConfig = &#123; ... &#125;;</code> or JSON
              </span>
            </div>

            <textarea
              id="setup-firebase-snippet"
              data-testid="setup-firebase-snippet"
              rows={8}
              value={setupFirebaseSnippet}
              onChange={(e) => setSetupFirebaseSnippet(e.target.value)}
              placeholder={`const firebaseConfig = {\n  apiKey: "...",\n  authDomain: "your-project.firebaseapp.com",\n  projectId: "your-project",\n  storageBucket: "your-project.firebasestorage.app",\n  messagingSenderId: "...",\n  appId: "...",\n  measurementId: "..."\n};`}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
            />

            {setupFirebaseSnippet.trim().length > 0 && (
              parsedFirebasePreview.ok && parsedFirebasePreview.config ? (
                <div
                  data-testid="firebase-parsed-preview"
                  className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1"
                >
                  <span className="font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Config parsed cleanly
                  </span>
                  <span className="font-mono text-[11px]">
                    projectId: <strong>{parsedFirebasePreview.config.projectId}</strong>
                  </span>
                  {parsedFirebasePreview.config.measurementId && (
                    <span className="font-mono text-[11px]">
                      measurementId: {parsedFirebasePreview.config.measurementId}
                    </span>
                  )}
                </div>
              ) : (
                <div
                  data-testid="firebase-parse-error"
                  className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
                >
                  {parsedFirebasePreview.error}
                </div>
              )
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              data-testid="save-connect-btn"
              disabled={connectingSetup}
              className="h-11 px-6 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{connectingSetup ? 'Saving & Connecting...' : 'Save & Connect'}</span>
            </button>

            {!isFirstLaunchSetup && (
              <button
                type="button"
                onClick={() => setActiveSection('dashboard')}
                className="h-11 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Open Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
      )}

      {/* TAB 1: INVOICE & GST SETTINGS */}
      {tab === 'garage' && (
        <form onSubmit={handleSaveGarageSettings} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Garage Name</label>
              <input type="text" value={form.garageName} onChange={(e) => setForm({ ...form, garageName: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number</label>
              <input type="tel" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Owner Name</label>
              <input type="text" placeholder="e.g. Rajesh Patil" value={form.ownerName ?? ''} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Garage Address</label>
              <input type="text" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">UPI ID (for Dynamic QR)</label>
              <input type="text" value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Language</label>
              <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value as LanguageMode })} className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm">
                <option value="en">English</option>
                <option value="mr">मराठी (Marathi)</option>
                <option value="mixed">Mixed (English + मराठी)</option>
              </select>
            </div>

            <div className="sm:col-span-2 pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 sm:col-span-3">
                <input
                  type="checkbox"
                  checked={form.gstEnabled}
                  onChange={(e) => setForm({ ...form, gstEnabled: e.target.checked })}
                  className="w-4 h-4"
                />
                <span>Garage is GST Registered (Enable GST default options)</span>
              </label>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
                <input type="text" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} placeholder="27AAAAA0000A1Z5" className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Bill Type</label>
                <select value={form.defaultBillType} onChange={(e) => setForm({ ...form, defaultBillType: e.target.value as 'non_gst' | 'gst' })} className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm">
                  <option value="non_gst">Non-GST / Cash Memo</option>
                  <option value="gst">GST Invoice</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default GST Slab %</label>
                <select value={form.defaultGstSlab} onChange={(e) => setForm({ ...form, defaultGstSlab: Number(e.target.value) })} className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono">
                  <option value={5}>5% (2.5% + 2.5%)</option>
                  <option value={18}>18% (9% + 9%)</option>
                  <option value={28}>28% (14% + 14%)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bill Number Prefix</label>
              <input type="text" value={form.billPrefix} onChange={(e) => setForm({ ...form, billPrefix: e.target.value.toUpperCase() })} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Default Print Layout</label>
              <select value={form.printLayout} onChange={(e) => setForm({ ...form, printLayout: e.target.value as GarageSettings['printLayout'] })} className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm">
                <option value="thermal_80">Thermal 80mm Receipt</option>
                <option value="thermal_58">Thermal 58mm Receipt</option>
                <option value="a4">A4 Detailed Invoice</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Footer Message</label>
              <textarea rows={2} value={form.invoiceFooter} onChange={(e) => setForm({ ...form, invoiceFooter: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 sm:col-span-2">
              <input
                type="checkbox"
                checked={form.allowNegativeStockOverride}
                onChange={(e) => setForm({ ...form, allowNegativeStockOverride: e.target.checked })}
                className="w-4 h-4"
              />
              <span>Allow Owner Override for Negative Stock during POS Billing</span>
            </label>
          </div>

          <button type="submit" className="h-11 px-6 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold flex items-center gap-2 cursor-pointer">
            <Save className="w-4 h-4" /> Save Garage Settings
          </button>
        </form>
      )}

      {/* TAB 2: QUICK REPAIR BUTTONS & UNITS */}
      {tab === 'quick_buttons' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Repair Quick Buttons (Labour & Outside Work)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Quick buttons store only the work name and type. Enter the actual amount manually when billing on POS.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newBtnLabel}
              onChange={(e) => setNewBtnLabel(e.target.value)}
              placeholder="Repair work name (e.g. Clutch Plate Replace)"
              className="flex-1 min-w-[180px] h-10 px-3 rounded-lg border border-slate-300 text-sm"
            />
            <select
              value={newBtnType}
              onChange={(e) => setNewBtnType(e.target.value as 'labour' | 'outside_work')}
              className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
            >
              <option value="labour">Labour</option>
              <option value="outside_work">Outside Work</option>
            </select>
            <button
              type="button"
              onClick={async () => {
                if (!newBtnLabel.trim()) return;
                const next = {
                  ...form,
                  repairQuickButtons: [
                    ...form.repairQuickButtons,
                    { id: generateId('rq'), label: newBtnLabel.trim(), rate: 0, type: newBtnType },
                  ],
                };
                setForm(next);
                await saveSettings(next);
                setNewBtnLabel('');
              }}
              className="h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Button
            </button>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {form.repairQuickButtons.map((btn) => (
              <div key={btn.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{btn.label}</span> ·{' '}
                  <span className="text-slate-500">
                    {btn.type === 'labour' ? 'Labour' : 'Outside Work'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const next = {
                      ...form,
                      repairQuickButtons: form.repairQuickButtons.filter((b) => b.id !== btn.id),
                    };
                    setForm(next);
                    await saveSettings(next);
                  }}
                  className="text-red-600 hover:underline cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: BACKUP, RESTORE & CLOUD SYNC */}
      {tab === 'backup_sync' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Manual Full Backup & Restore (All 20 Tables)</h3>
            <p className="text-xs text-slate-600">
              Exports customers, vehicles, products, bills, payments, job cards, purchases, suppliers, ledgers, expenses, stock movements, and settings into one JSON file — or export a clean phone-readable PDF summary.
            </p>
            {data.settings.lastBackupAt && (
              <p className="text-xs text-emerald-700 font-medium">
                Last Backup Exported: {formatISTDateTime(data.settings.lastBackupAt)}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="h-10 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Export Full Backup JSON
              </button>

              <button
                type="button"
                disabled={exportingBackupPdf}
                onClick={handleDownloadReadableBackupPdf}
                data-testid="export-readable-backup-pdf-btn"
                className="h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <FileText className="w-4 h-4" />{' '}
                {exportingBackupPdf ? 'Generating PDF...' : 'Export Readable Backup PDF'}
              </button>

              <label className="h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" /> Restore Backup JSON
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => handleBackupFilePick(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Cloud className="w-4 h-4 text-amber-600" />
                Automatic Google Sheets Cloud Sync &amp; Restore
              </h3>
              {(syncing || isSyncingCloud) && (
                <span className="text-[11px] font-semibold text-amber-700 flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" /> Syncing...
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              All records (Bills, Products &amp; Stock, Customers, Khata, Suppliers, Purchases, Job Cards, Expenses, Daily Closing, Payments &amp; Settings) automatically sync to your Google Sheet whenever added, edited, or deleted. Offline changes queue safely and sync automatically when internet returns.
            </p>

            <div>
              <label htmlFor="cloud-sync-url" className="block text-xs font-medium text-slate-700 mb-1">
                Google Apps Script Web App URL
              </label>
              <input
                id="cloud-sync-url"
                data-testid="cloud-sync-url-input"
                type="url"
                value={form.cloudSyncWebhookUrl}
                onChange={(e) => setForm({ ...form, cloudSyncWebhookUrl: e.target.value })}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono"
              />
            </div>

            <div className="text-xs p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  Status:{' '}
                  <strong className={data.settings.cloudSyncWebhookUrl ? 'text-emerald-700' : 'text-amber-700'}>
                    {data.settings.cloudSyncWebhookUrl
                      ? 'Connected · Auto-Sync Active'
                      : 'Not Configured (Local-Only Mode)'}
                  </strong>
                  <div className="text-slate-500 mt-0.5" data-testid="cloud-sync-queue-status">
                    Pending Queue: {pendingSyncCount} · Failed: {failedSyncCount}
                    {data.settings.lastSyncedAt && (
                      <> · Last Synced: {formatISTDateTime(data.settings.lastSyncedAt)}</>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  data-testid="save-cloud-url-btn"
                  onClick={() =>
                    saveSettings({
                      ...form,
                      cloudSyncWebhookUrl: form.cloudSyncWebhookUrl.trim(),
                      autoSyncEnabled: Boolean(form.cloudSyncWebhookUrl.trim()),
                    })
                  }
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Save URL
                </button>
                <button
                  type="button"
                  data-testid="sync-now-btn"
                  disabled={syncing || isSyncingCloud}
                  onClick={async () => {
                    setSyncing(true);
                    const url = form.cloudSyncWebhookUrl.trim();
                    if (url && url !== data.settings.cloudSyncWebhookUrl) {
                      await saveSettings({ ...form, cloudSyncWebhookUrl: url, autoSyncEnabled: true });
                    }
                    await runCloudSync(url);
                    setSyncing(false);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing || isSyncingCloud ? 'animate-spin' : ''}`} />
                  Sync Now
                </button>
                <button
                  type="button"
                  data-testid="restore-from-sheets-btn"
                  disabled={restoringFromCloud || syncing || isSyncingCloud}
                  onClick={handleRestoreFromSheets}
                  className="h-9 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <CloudDownload className="w-3.5 h-3.5" />
                  {restoringFromCloud ? 'Loading Backup...' : 'Restore All Data from Google Sheets'}
                </button>
              </div>
            </div>
          </div>

          {/* Ready-to-use Google Apps Script & Step-by-Step Setup Instructions */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Google Sheets Setup Guide &amp; Ready-to-Use Apps Script
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Automatically creates separate tabs ({GOOGLE_SHEET_TAB_NAMES.join(', ')}) and supports 1-click full restore on any new phone.
                </p>
              </div>
              <button
                type="button"
                data-testid="copy-apps-script-btn"
                onClick={handleCopyAppsScript}
                className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedScript ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" /> Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy Apps Script
                  </>
                )}
              </button>
            </div>

            <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <li>
                Open <strong>Google Sheets</strong> and create a new blank spreadsheet (name it{' '}
                <em>{data.settings.garageName ? `${data.settings.garageName} Backup` : 'Auto Garage Backup'}</em>).
              </li>
              <li>
                In the top menu, click <strong>Extensions → Apps Script</strong>, delete any existing starter code, and paste the script below (use the <strong>Copy Apps Script</strong> button).
              </li>
              <li>
                Click <strong>Save</strong>, then click <strong>Deploy → New deployment → Select type: Web app</strong>. Set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>, then click <strong>Deploy</strong> and authorize permissions.
              </li>
              <li>
                Copy the generated <strong>Web App URL</strong> (ends with <code className="font-mono">/exec</code>), paste it in the box above, and tap <strong>Save URL</strong> or <strong>Sync Now</strong>. On a new phone, paste the same URL and tap <strong>Restore All Data from Google Sheets</strong>.
              </li>
            </ol>

            <div className="relative">
              <pre
                data-testid="apps-script-code"
                className="max-h-72 overflow-auto rounded-xl bg-slate-950 text-slate-100 p-4 text-[11px] leading-relaxed font-mono border border-slate-800 select-all"
              >
                {GOOGLE_APPS_SCRIPT_CODE}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: TRASH / DELETED DATA RECOVERY */}
      {tab === 'trash' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">Trash / Recycle Bin (Soft-Deleted Records)</h3>
            <p className="text-xs text-slate-500">
              Owner can restore soft-deleted records anytime. Permanent deletion requires explicit confirmation.
            </p>
          </div>
          {trashedItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">Trash is empty.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {trashedItems.map((item) => (
                <div key={`${item.store}-${item.id}`} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{item.label}</div>
                    <div className="text-slate-500 capitalize">
                      {item.store.replace(/_/g, ' ')} · Deleted {formatISTDateTime(item.deletedAt)}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => restoreDeletedRecord(item.store, item.id, item.label)}
                      className="h-8 px-3 rounded-lg bg-emerald-600 text-white font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmPermDelete(item)}
                      className="h-8 px-3 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Forever
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: AUDIT LOG */}
      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 font-bold text-sm text-slate-900">
            Audit Trail (Who Changed What & When)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Timestamp (IST)</th>
                  <th className="px-4 py-2.5">User / Role</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.auditLogs.slice(0, 100).map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2 whitespace-nowrap font-mono">{formatISTDateTime(log.timestamp)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{log.userName} ({log.userRole})</td>
                    <td className="px-4 py-2 uppercase font-semibold">{log.action} · {log.entity}</td>
                    <td className="px-4 py-2">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Restore Confirmation Dialog */}
      {pendingRestore && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Backup Restore"
          data-testid="confirm-restore-modal"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center gap-2 text-amber-700 font-bold text-base">
              <ShieldAlert className="w-5 h-5" />{' '}
              {restoreSource === 'sheets' ? 'Confirm Restore from Google Sheets' : 'Confirm Full Restore'}
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {restoreSource === 'sheets' ? 'Google Sheets backup' : 'Backup'} saved on{' '}
              <strong>{formatISTDateTime(pendingRestore.exportedAt)}</strong> contains{' '}
              <strong>{pendingRestore.data.bills?.length ?? 0}</strong> bills,{' '}
              <strong>{pendingRestore.data.products?.length ?? 0}</strong> products,{' '}
              <strong>{pendingRestore.data.customers?.length ?? 0}</strong> customers,{' '}
              <strong>{pendingRestore.data.purchases?.length ?? 0}</strong> purchases,{' '}
              <strong>{pendingRestore.data.job_cards?.length ?? 0}</strong> job cards, and{' '}
              <strong>{pendingRestore.data.expenses?.length ?? 0}</strong> expenses (plus all stock movements, ledgers, payments &amp; settings). Restoring will replace current local data on this device.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-restore-btn"
                onClick={async () => {
                  await runRestoreBackup(pendingRestore);
                  setPendingRestore(null);
                }}
                className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Restore
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Safeguard Dialog */}
      {confirmPermDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Confirm Permanent Delete">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="text-base font-bold text-red-700">Permanent Deletion Safeguard</div>
            <p className="text-xs text-slate-600">
              Are you sure you want to permanently erase <strong>{confirmPermDelete.label}</strong>? This cannot be undone unless you have an exported backup JSON.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmPermDelete(null)} className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  await permanentlyDeleteRecord(confirmPermDelete.store, confirmPermDelete.id, confirmPermDelete.label);
                  setConfirmPermDelete(null);
                }}
                className="h-10 px-4 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
              >
                Permanently Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
