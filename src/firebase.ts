import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  doc,
  enableIndexedDbPersistence,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type Firestore,
} from 'firebase/firestore';
import {
  isFirebaseConfigComplete,
  loadShopCloudConfigFromStorage,
  type FirebaseWebConfig,
} from './utils/shopCloudConfig';

export interface FirebaseRuntimeStatus {
  connected: boolean;
  projectId: string | null;
  error?: string;
}

let activeApp: FirebaseApp | null = null;
let activeDb: Firestore | null = null;
let activeConfigKey: string | null = null;
let runtimeStatus: FirebaseRuntimeStatus = {
  connected: false,
  projectId: null,
};
let appSequence = 0;

function createFirestoreInstance(app: FirebaseApp): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    const instance = getFirestore(app);
    enableIndexedDbPersistence(instance).catch((err: { code?: string }) => {
      if (err?.code !== 'failed-precondition' && err?.code !== 'unimplemented') {
        console.warn('Firestore offline persistence fallback notice:', err);
      }
    });
    return instance;
  }
}

function initSyncWithConfig(config: FirebaseWebConfig): FirebaseRuntimeStatus {
  const key = JSON.stringify(config);
  if (activeDb && activeConfigKey === key) {
    return runtimeStatus;
  }

  appSequence += 1;
  const appName = appSequence === 1 ? '[DEFAULT]' : `garage_cloud_${appSequence}`;
  const app =
    appName === '[DEFAULT]' ? initializeApp(config) : initializeApp(config, appName);
  const db = createFirestoreInstance(app);

  activeApp = app;
  activeDb = db;
  activeConfigKey = key;
  runtimeStatus = {
    connected: true,
    projectId: config.projectId,
  };
  return runtimeStatus;
}

// Auto-initialize on startup ONLY if user previously saved a valid Firebase config in localStorage
const savedInitial = loadShopCloudConfigFromStorage();
if (savedInitial?.firebaseConfig && isFirebaseConfigComplete(savedInitial.firebaseConfig)) {
  try {
    initSyncWithConfig(savedInitial.firebaseConfig);
  } catch (err) {
    runtimeStatus = {
      connected: false,
      projectId: null,
      error: err instanceof Error ? err.message : 'Failed to initialize saved Firebase config.',
    };
  }
}

export function getActiveFirestore(): Firestore | null {
  return activeDb;
}

export function getFirebaseRuntimeStatus(): FirebaseRuntimeStatus {
  return runtimeStatus;
}

/**
 * Dynamically connects, reconnects, or disconnects Firebase & Cloud Firestore
 * based on the user's configuration saved in Shop & Cloud Setup.
 */
export async function initializeDynamicFirebase(
  config: FirebaseWebConfig | null
): Promise<FirebaseRuntimeStatus> {
  if (!config || !isFirebaseConfigComplete(config)) {
    const prevDb = activeDb;
    const prevApp = activeApp;
    activeDb = null;
    activeApp = null;
    activeConfigKey = null;
    runtimeStatus = { connected: false, projectId: null };

    if (prevDb) {
      try {
        await terminate(prevDb);
      } catch {
        // Ignore teardown errors
      }
    }
    if (prevApp) {
      try {
        await deleteApp(prevApp);
      } catch {
        // Ignore teardown errors
      }
    }
    return runtimeStatus;
  }

  const nextKey = JSON.stringify(config);
  if (activeDb && activeConfigKey === nextKey) {
    return runtimeStatus;
  }

  // Tear down previous Firebase app cleanly if switching projects
  const prevDb = activeDb;
  const prevApp = activeApp;
  activeDb = null;
  activeApp = null;
  activeConfigKey = null;

  if (prevDb) {
    try {
      await terminate(prevDb);
    } catch {
      // Ignore teardown errors
    }
  }
  if (prevApp) {
    try {
      await deleteApp(prevApp);
    } catch {
      // Ignore teardown errors
    }
  }

  try {
    const status = initSyncWithConfig(config);
    void testFirestoreConnection();
    return status;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not initialize Firebase.';
    runtimeStatus = {
      connected: false,
      projectId: null,
      error: message,
    };
    return runtimeStatus;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId: string;
      email: string | null;
    }>;
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: null,
      email: null,
      emailVerified: null,
      isAnonymous: null,
      tenantId: null,
      providerInfo: [],
    },
  };
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.warn('Firestore Sync Error:', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  const db = getActiveFirestore();
  if (!db) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore is currently offline; local offline persistence is active.');
    }
    return false;
  }
}
