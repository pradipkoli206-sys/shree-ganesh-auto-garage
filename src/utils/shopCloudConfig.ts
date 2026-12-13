export const SHOP_CLOUD_CONFIG_STORAGE_KEY = 'garage_shop_cloud_config_v1';
export const WHITE_LABEL_APP_NAME = 'Auto Garage Manager';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  measurementId?: string;
}

export interface ShopCloudConfig {
  garageName: string;
  ownerName?: string;
  address: string;
  mobile: string;
  upiId: string;
  googleSheetsUrl: string;
  firebaseConfig: FirebaseWebConfig | null;
  firebaseRawSnippet?: string;
  updatedAt: string;
}

export interface FirebaseConfigParseResult {
  ok: boolean;
  config: FirebaseWebConfig | null;
  error?: string;
}

const FIREBASE_KEYS = [
  'apiKey',
  'authDomain',
  'projectId',
  'storageBucket',
  'messagingSenderId',
  'appId',
  'measurementId',
] as const;

const REQUIRED_FIREBASE_KEYS: Array<keyof FirebaseWebConfig> = [
  'apiKey',
  'authDomain',
  'projectId',
  'appId',
];

export function isFirebaseConfigComplete(
  config: Partial<FirebaseWebConfig> | null | undefined
): config is FirebaseWebConfig {
  if (!config || typeof config !== 'object') return false;
  return REQUIRED_FIREBASE_KEYS.every((key) => {
    const val = config[key];
    return typeof val === 'string' && val.trim().length > 0;
  });
}

function normalizeParsedRecord(raw: Record<string, unknown>): FirebaseConfigParseResult {
  const extracted: Partial<FirebaseWebConfig> = {};
  for (const key of FIREBASE_KEYS) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim()) {
      extracted[key] = val.trim();
    }
  }

  const missing = REQUIRED_FIREBASE_KEYS.filter((k) => !extracted[k]);
  if (missing.length > 0) {
    return {
      ok: false,
      config: null,
      error: `Missing required Firebase field(s): ${missing.join(', ')}.`,
    };
  }

  return {
    ok: true,
    config: extracted as FirebaseWebConfig,
  };
}

/**
 * Parses either a raw Firebase Console JS snippet:
 *   const firebaseConfig = { apiKey: "...", authDomain: "...", ... };
 * or a plain JSON object into a typed FirebaseWebConfig.
 * Returns { ok: true, config: null } for empty input so Firebase remains optional.
 */
export function parseFirebaseConfigInput(rawInput: string | null | undefined): FirebaseConfigParseResult {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) {
    return { ok: true, config: null };
  }

  // 1. Try direct JSON parse first
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return normalizeParsedRecord(parsed as Record<string, unknown>);
      }
    } catch {
      // Fall through to JS snippet extraction
    }
  }

  // 2. Strip JS line/block comments and extract known Firebase config key/value pairs
  // Works with `const firebaseConfig = { ... };`, single/double/backtick quotes, trailing commas, imports, etc.
  const withoutComments = trimmed
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');

  const extracted: Record<string, string> = {};
  for (const key of FIREBASE_KEYS) {
    const regex = new RegExp(
      `(?:["'\`]?${key}["'\`]?)\\s*:\\s*(?:"([^"]*)"|'([^']*)'|\`([^\`]*)\`)`,
      'i'
    );
    const match = withoutComments.match(regex);
    if (match) {
      const value = (match[1] ?? match[2] ?? match[3] ?? '').trim();
      if (value) {
        extracted[key] = value;
      }
    }
  }

  if (Object.keys(extracted).length === 0) {
    return {
      ok: false,
      config: null,
      error:
        'Could not read Firebase config. Paste the full `const firebaseConfig = { ... };` snippet or JSON from Firebase Console.',
    };
  }

  return normalizeParsedRecord(extracted);
}

export function formatFirebaseConfigSnippet(config: FirebaseWebConfig | null | undefined): string {
  if (!config || !isFirebaseConfigComplete(config)) return '';
  const ordered: Record<string, string> = {};
  for (const key of FIREBASE_KEYS) {
    const val = config[key];
    if (typeof val === 'string' && val.trim()) {
      ordered[key] = val.trim();
    }
  }
  return `const firebaseConfig = ${JSON.stringify(ordered, null, 2)};`;
}

export function loadShopCloudConfigFromStorage(): ShopCloudConfig | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(SHOP_CLOUD_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ShopCloudConfig>;
    if (!parsed || typeof parsed !== 'object') return null;

    const validFirebase = isFirebaseConfigComplete(parsed.firebaseConfig)
      ? parsed.firebaseConfig
      : null;

    return {
      garageName: typeof parsed.garageName === 'string' ? parsed.garageName.trim() : '',
      ownerName: typeof parsed.ownerName === 'string' ? parsed.ownerName.trim() : '',
      address: typeof parsed.address === 'string' ? parsed.address.trim() : '',
      mobile: typeof parsed.mobile === 'string' ? parsed.mobile.trim() : '',
      upiId: typeof parsed.upiId === 'string' ? parsed.upiId.trim() : '',
      googleSheetsUrl:
        typeof parsed.googleSheetsUrl === 'string' ? parsed.googleSheetsUrl.trim() : '',
      firebaseConfig: validFirebase,
      firebaseRawSnippet:
        typeof parsed.firebaseRawSnippet === 'string'
          ? parsed.firebaseRawSnippet
          : formatFirebaseConfigSnippet(validFirebase),
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveShopCloudConfigToStorage(config: ShopCloudConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SHOP_CLOUD_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function hasSavedShopCloudConfig(): boolean {
  const cfg = loadShopCloudConfigFromStorage();
  return Boolean(cfg && cfg.garageName.trim().length > 0);
}

/**
 * Converts a configurable garage name into a clean, safe filename prefix for PDFs and JSON backups.
 */
export function sanitizeGarageFilenamePrefix(garageName: string | null | undefined): string {
  const cleaned = (garageName ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'Auto_Garage';
}

/**
 * Structural validation for FullBackupPayload so both new white-label backups
 * and any existing legacy backups restore cleanly without hardcoding a specific shop name.
 */
export function isValidBackupPayloadStructure(candidate: unknown): boolean {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) return false;
  const data = obj.data as Record<string, unknown>;
  return (
    Array.isArray(data.bills) &&
    Array.isArray(data.products) &&
    Array.isArray(data.customers)
  );
}

/**
 * Formats the bill header contact line with Owner Name beside Mobile Number when filled:
 * - Owner Name + Mobile: `Prop. [Owner Name] | Mob: [Mobile Number]`
 * - Owner Name only: `Prop. [Owner Name]`
 * - Mobile only (Owner Name blank): `Mob: [Mobile Number]`
 */
export function formatOwnerMobileLine(
  ownerName: string | null | undefined,
  mobile: string | null | undefined,
  emptyMobileFallback = '-'
): string {
  const cleanOwner = (ownerName ?? '').trim();
  const cleanMobile = (mobile ?? '').trim();
  if (cleanOwner) {
    return cleanMobile ? `Prop. ${cleanOwner} | Mob: ${cleanMobile}` : `Prop. ${cleanOwner}`;
  }
  return `Mob: ${cleanMobile || emptyMobileFallback}`;
}
