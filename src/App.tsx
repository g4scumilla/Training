import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ClipboardList,
  FileCheck2,
  FolderOpen,
  LogIn,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Settings2,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { AppsScriptView } from './components/AppsScriptView';
import { ConfirmModal } from './components/ConfirmModal';
import { DirectoryView } from './components/DirectoryView';
import { DriveGalleryView } from './components/DriveGalleryView';
import { G4SReportBuilderView } from './components/G4SReportBuilderView';
import { LogTrainingModal } from './components/LogTrainingModal';
import { RecordsView } from './components/RecordsView';
import { WorkspaceSetupModal } from './components/WorkspaceSetupModal';
import { googleSignIn, initAuth, logout } from './services/auth';
import {
  AuthExpiredError,
  listDriveImages,
  normalizeDirectoryEntries,
  normalizeTrainingRecords,
  parseGuardProfiles,
  parseTrainerProfiles,
  readSheetTable,
} from './services/googleApi';
import {
  loadLocalWorkspaceData,
  LocalPhotoItem,
  LocalTableKey,
  LocalWorkspaceData,
  saveLocalWorkspaceData,
  toDriveImageStubs,
} from './services/localStore';
import {
  ConfirmActionState,
  DirectoryEntry,
  DriveImageFile,
  GuardProfile,
  NormalizedTrainingRecord,
  SheetTableData,
  TrainerProfile,
  WorkspaceConfig,
} from './types/training';

type ActiveSection = 'records' | 'g4s_report' | 'directory' | 'pictures' | 'scripts';

const CONFIG_STORAGE_KEY = 'guardtrack_workspace_config_v1';

const EMPTY_TABLE: SheetTableData = { headers: [], rows: [] };

export default function App() {
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingConnectSetup, setPendingConnectSetup] = useState(false);

  const [config, setConfig] = useState<WorkspaceConfig | null>(() => {
    try {
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as WorkspaceConfig) : null;
    } catch {
      return null;
    }
  });

  const [localData, setLocalData] = useState<LocalWorkspaceData>(() => loadLocalWorkspaceData());

  const [activeSection, setActiveSection] = useState<ActiveSection>('records');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [initialPhotoForLog, setInitialPhotoForLog] = useState<DriveImageFile | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null);

  const [loadingData, setLoadingData] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [recordsTable, setRecordsTable] = useState<SheetTableData>(EMPTY_TABLE);
  const [guardsTable, setGuardsTable] = useState<SheetTableData>(EMPTY_TABLE);
  const [clientsTable, setClientsTable] = useState<SheetTableData>(EMPTY_TABLE);
  const [trainersTable, setTrainersTable] = useState<SheetTableData>(EMPTY_TABLE);
  const [topicsTable, setTopicsTable] = useState<SheetTableData>(EMPTY_TABLE);
  const [driveImages, setDriveImages] = useState<DriveImageFile[]>([]);

  const isGoogleAuthed = !needsAuth;
  const isGoogleConnected = isGoogleAuthed && Boolean(config?.spreadsheetId);

  const updateLocalData = useCallback(
    (updater: (prev: LocalWorkspaceData) => LocalWorkspaceData) => {
      setLocalData((prev) => {
        const next = updater(prev);
        saveLocalWorkspaceData(next);
        return next;
      });
    },
    []
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser) => {
        setUser(authedUser);
        setNeedsAuth(false);
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

  const syncWorkspaceData = useCallback(async (activeConfig: WorkspaceConfig | null) => {
    if (!activeConfig?.spreadsheetId || !activeConfig.tabMapping.records) {
      return;
    }

    setLoadingData(true);
    setSyncError(null);
    try {
      const [recRes, gRes, cRes, trRes, topRes, imgRes] = await Promise.all([
        readSheetTable(activeConfig.spreadsheetId, activeConfig.tabMapping.records),
        activeConfig.tabMapping.guards
          ? readSheetTable(activeConfig.spreadsheetId, activeConfig.tabMapping.guards)
          : Promise.resolve(EMPTY_TABLE),
        activeConfig.tabMapping.clients
          ? readSheetTable(activeConfig.spreadsheetId, activeConfig.tabMapping.clients)
          : Promise.resolve(EMPTY_TABLE),
        activeConfig.tabMapping.trainers
          ? readSheetTable(activeConfig.spreadsheetId, activeConfig.tabMapping.trainers)
          : Promise.resolve(EMPTY_TABLE),
        activeConfig.tabMapping.topics
          ? readSheetTable(activeConfig.spreadsheetId, activeConfig.tabMapping.topics)
          : Promise.resolve(EMPTY_TABLE),
        listDriveImages(activeConfig.driveFolderId || undefined),
      ]);

      setRecordsTable(recRes);
      setGuardsTable(gRes);
      setClientsTable(cRes);
      setTrainersTable(trRes);
      setTopicsTable(topRes);
      setDriveImages(imgRes);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        setNeedsAuth(true);
        setAuthError(err.message);
      } else {
        setSyncError(err instanceof Error ? err.message : 'Failed to sync Google Workspace data.');
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!needsAuth) {
      if (config?.spreadsheetId) {
        syncWorkspaceData(config);
      } else if (pendingConnectSetup) {
        setSetupOpen(true);
        setPendingConnectSetup(false);
      }
    }
  }, [needsAuth, config, pendingConnectSetup, syncWorkspaceData]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    setPendingConnectSetup(true);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setNeedsAuth(false);
        if (!config?.spreadsheetId) {
          setSetupOpen(true);
          setPendingConnectSetup(false);
        }
      } else {
        setPendingConnectSetup(false);
      }
    } catch (err) {
      setPendingConnectSetup(false);
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setNeedsAuth(true);
    setSetupOpen(false);
  };

  const handleSaveConfig = (nextConfig: WorkspaceConfig) => {
    setConfig(nextConfig);
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(nextConfig));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleLocalAppendRows = useCallback(
    (tableKey: LocalTableKey, newRows: string[][]) => {
      updateLocalData((prev) => ({
        ...prev,
        [tableKey]: {
          ...prev[tableKey],
          rows: [...prev[tableKey].rows, ...newRows],
        },
      }));
    },
    [updateLocalData]
  );

  const handleLocalBulkImport = useCallback(
    (tableKey: LocalTableKey, rows: string[][], replaceWithFirstRowAsHeaders: boolean) => {
      if (rows.length === 0) return;
      updateLocalData((prev) => {
        if (replaceWithFirstRowAsHeaders) {
          const [headers, ...dataRows] = rows;
          return {
            ...prev,
            [tableKey]: {
              headers,
              rows: dataRows,
            },
          };
        }
        return {
          ...prev,
          [tableKey]: {
            ...prev[tableKey],
            rows: [...prev[tableKey].rows, ...rows],
          },
        };
      });
    },
    [updateLocalData]
  );

  const handleLocalDeleteRow = useCallback(
    (tableKey: LocalTableKey, rowZeroIndex: number) => {
      updateLocalData((prev) => ({
        ...prev,
        [tableKey]: {
          ...prev[tableKey],
          rows: prev[tableKey].rows.filter((_, idx) => idx !== rowZeroIndex),
        },
      }));
    },
    [updateLocalData]
  );

  const handleLocalUpdateRow = useCallback(
    (tableKey: LocalTableKey, rowZeroIndex: number, updatedRow: string[]) => {
      updateLocalData((prev) => ({
        ...prev,
        [tableKey]: {
          ...prev[tableKey],
          rows: prev[tableKey].rows.map((r, idx) => (idx === rowZeroIndex ? updatedRow : r)),
        },
      }));
    },
    [updateLocalData]
  );

  const handleLocalSavePhoto = useCallback(
    async (file: File): Promise<DriveImageFile> => {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const item: LocalPhotoItem = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type || 'image/jpeg',
        modifiedTime: new Date().toISOString(),
        dataUrl,
      };
      updateLocalData((prev) => ({
        ...prev,
        photos: [item, ...prev.photos],
      }));
      return {
        id: item.id,
        name: item.name,
        mimeType: item.mimeType,
        modifiedTime: item.modifiedTime,
        webViewLink: item.dataUrl,
      };
    },
    [updateLocalData]
  );

  const handleLocalDeletePhoto = useCallback(
    (photoId: string) => {
      updateLocalData((prev) => ({
        ...prev,
        photos: prev.photos.filter((p) => p.id !== photoId),
      }));
    },
    [updateLocalData]
  );

  const activeRecordsTable = isGoogleConnected ? recordsTable : localData.records;
  const activeGuardsTable = isGoogleConnected ? guardsTable : localData.guards;
  const activeClientsTable = isGoogleConnected ? clientsTable : localData.clients;
  const activeTrainersTable = isGoogleConnected ? trainersTable : localData.trainers;
  const activeTopicsTable = isGoogleConnected ? topicsTable : localData.topics;
  const activeDriveImages = useMemo(
    () => (isGoogleConnected ? driveImages : toDriveImageStubs(localData.photos)),
    [isGoogleConnected, driveImages, localData.photos]
  );

  const normalizedRecords: NormalizedTrainingRecord[] = useMemo(
    () => normalizeTrainingRecords(activeRecordsTable),
    [activeRecordsTable]
  );

  const guardProfiles: GuardProfile[] = useMemo(
    () => parseGuardProfiles(activeGuardsTable),
    [activeGuardsTable]
  );

  const trainerProfiles: TrainerProfile[] = useMemo(
    () => parseTrainerProfiles(activeTrainersTable),
    [activeTrainersTable]
  );

  const directoryEntries: Record<'guards' | 'clients' | 'trainers' | 'topics', DirectoryEntry[]> =
    useMemo(
      () => ({
        guards: normalizeDirectoryEntries(activeGuardsTable),
        clients: normalizeDirectoryEntries(activeClientsTable),
        trainers: normalizeDirectoryEntries(activeTrainersTable),
        topics: normalizeDirectoryEntries(activeTopicsTable),
      }),
      [activeGuardsTable, activeClientsTable, activeTrainersTable, activeTopicsTable]
    );

  const directoryTables = useMemo(
    () => ({
      guards: activeGuardsTable,
      clients: activeClientsTable,
      trainers: activeTrainersTable,
      topics: activeTopicsTable,
    }),
    [activeGuardsTable, activeClientsTable, activeTrainersTable, activeTopicsTable]
  );

  const headersByTab = useMemo(() => {
    if (isGoogleConnected && config) {
      return {
        [config.tabMapping.records]: recordsTable.headers,
        ...(config.tabMapping.guards ? { [config.tabMapping.guards]: guardsTable.headers } : {}),
        ...(config.tabMapping.clients ? { [config.tabMapping.clients]: clientsTable.headers } : {}),
        ...(config.tabMapping.trainers ? { [config.tabMapping.trainers]: trainersTable.headers } : {}),
        ...(config.tabMapping.topics ? { [config.tabMapping.topics]: topicsTable.headers } : {}),
      };
    }
    return {
      Training_Records: localData.records.headers,
      Guards: localData.guards.headers,
      Clients: localData.clients.headers,
      Trainers: localData.trainers.headers,
      Topics: localData.topics.headers,
    };
  }, [isGoogleConnected, config, recordsTable, guardsTable, clientsTable, trainersTable, topicsTable, localData]);

  const navItems: { id: ActiveSection; label: string; icon: React.ReactNode }[] = [
    { id: 'records', label: 'Training Records', icon: <ClipboardList className="h-4 w-4" /> },
    { id: 'g4s_report', label: 'G4S Session Report', icon: <FileCheck2 className="h-4 w-4" /> },
    { id: 'directory', label: 'Guards & Lists', icon: <Users className="h-4 w-4" /> },
    {
      id: 'pictures',
      label: isGoogleConnected ? 'Drive Pictures' : 'Training Pictures',
      icon: <FolderOpen className="h-4 w-4" />,
    },
    { id: 'scripts', label: 'Apps Script & AI', icon: <Terminal className="h-4 w-4" /> },
  ];

  const sectionTitle =
    navItems.find((n) => n.id === activeSection)?.label || 'Training Records';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <span className="text-base font-semibold tracking-tight text-slate-900">
            GuardTrack
          </span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          {isGoogleConnected && config ? (
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-slate-400">Connected Sheet</p>
              <p className="truncate text-xs font-medium text-slate-800" title={config.spreadsheetTitle}>
                {config.spreadsheetTitle}
              </p>
              <button
                type="button"
                onClick={() => setSetupOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
              >
                <Settings2 className="h-3 w-3" />
                Change sheet or tabs
              </button>
            </div>
          ) : isGoogleAuthed ? (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-400">Google Signed In</p>
              <button
                type="button"
                onClick={() => setSetupOpen(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Select Google Spreadsheet
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Local Workspace (No Sign-In)</p>
                <p className="text-[11px] text-slate-400">Saved in this browser</p>
              </div>
              <button
                type="button"
                onClick={handleLogin}
                disabled={isLoggingIn}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <LogIn className="h-3.5 w-3.5 text-blue-700" />
                {isLoggingIn ? 'Connecting...' : 'Connect Google'}
              </button>
            </div>
          )}

          {isGoogleAuthed && (
            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-900">
                  {user?.displayName || 'Workspace User'}
                </p>
                <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-64 flex-col bg-white border-r border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <span className="text-base font-semibold text-slate-900">GuardTrack</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1 text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 px-3 py-4">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-xs font-medium ${
                    activeSection === item.id
                      ? 'bg-blue-50 text-blue-800'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
            <div className="border-t border-slate-200 p-4 space-y-2">
              {isGoogleAuthed ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setSetupOpen(true);
                    }}
                    className="flex w-full items-center gap-2 text-xs font-medium text-blue-700"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Sheet & Drive Setup
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 text-xs text-slate-600"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleLogin();
                  }}
                  className="flex w-full items-center gap-2 text-xs font-medium text-blue-700"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Connect Google
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 truncate">
                {isGoogleConnected && config ? config.spreadsheetTitle : 'Local Workspace'}
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <h1 className="font-semibold text-slate-900 truncate">{sectionTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isGoogleConnected && config ? (
              <button
                type="button"
                onClick={() => syncWorkspaceData(config)}
                disabled={loadingData}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                Sync
              </button>
            ) : isGoogleAuthed ? (
              <button
                type="button"
                onClick={() => setSetupOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Select Sheet
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLogin}
                disabled={isLoggingIn}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5 text-blue-700" />
                {isLoggingIn ? 'Connecting...' : 'Connect Google'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setInitialPhotoForLog(null);
                setLogModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Training
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-6">
          {authError && (
            <div className="mb-5 flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="font-medium underline ml-4 shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {syncError && (
            <div className="mb-5 flex items-center justify-between rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              <span>{syncError}</span>
              <button
                type="button"
                onClick={() => setSetupOpen(true)}
                className="font-medium underline ml-4 shrink-0"
              >
                Check Sheet Mapping
              </button>
            </div>
          )}

          {activeSection === 'records' && (
            <RecordsView
              config={isGoogleConnected ? config : null}
              isGoogleConnected={isGoogleConnected}
              onConnectGoogle={isGoogleAuthed ? () => setSetupOpen(true) : handleLogin}
              records={normalizedRecords}
              recordHeaders={activeRecordsTable.headers}
              guardProfiles={guardProfiles}
              trainerProfiles={trainerProfiles}
              guardsCount={directoryEntries.guards.length}
              clientsCount={directoryEntries.clients.length}
              trainersCount={directoryEntries.trainers.length}
              topicsCount={directoryEntries.topics.length}
              loading={loadingData}
              onRefresh={() => syncWorkspaceData(config)}
              onOpenLogModal={() => {
                setInitialPhotoForLog(null);
                setLogModalOpen(true);
              }}
              requestConfirmation={(action) => setConfirmAction(action)}
              onLocalBulkImportRecords={(rows, replace) =>
                handleLocalBulkImport('records', rows, replace)
              }
              onLocalUpdateRecord={(idx, updatedRow) =>
                handleLocalUpdateRow('records', idx, updatedRow)
              }
              onLocalDeleteRecord={(idx) => handleLocalDeleteRow('records', idx)}
            />
          )}

          {activeSection === 'g4s_report' && (
            <G4SReportBuilderView
              config={isGoogleConnected ? config : null}
              isGoogleConnected={isGoogleConnected}
              onConnectGoogle={isGoogleAuthed ? () => setSetupOpen(true) : handleLogin}
              recordHeaders={activeRecordsTable.headers}
              guards={guardProfiles}
              clients={directoryEntries.clients.map((c) => c.name)}
              trainers={trainerProfiles}
              topics={directoryEntries.topics.map((t) => t.name)}
              requestConfirmation={(action) => setConfirmAction(action)}
              onSyncSheet={() => syncWorkspaceData(config)}
              onLocalAppendRecords={(rows) => handleLocalAppendRows('records', rows)}
            />
          )}

          {activeSection === 'directory' && (
            <DirectoryView
              config={isGoogleConnected ? config : null}
              isGoogleConnected={isGoogleConnected}
              tables={directoryTables}
              entries={directoryEntries}
              onOpenSetup={() => setSetupOpen(true)}
              onConnectGoogle={isGoogleAuthed ? () => setSetupOpen(true) : handleLogin}
              requestConfirmation={(action) => setConfirmAction(action)}
              onRefresh={() => syncWorkspaceData(config)}
              onLocalAppendRow={(key, row) => handleLocalAppendRows(key, [row])}
              onLocalBulkImport={handleLocalBulkImport}
              onLocalUpdateRow={handleLocalUpdateRow}
              onLocalDeleteRow={handleLocalDeleteRow}
            />
          )}

          {activeSection === 'pictures' && (
            <DriveGalleryView
              config={isGoogleConnected ? config : null}
              isGoogleConnected={isGoogleConnected}
              images={activeDriveImages}
              records={normalizedRecords}
              loading={loadingData}
              onRefresh={() => syncWorkspaceData(config)}
              onOpenSetup={() => setSetupOpen(true)}
              onConnectGoogle={isGoogleAuthed ? () => setSetupOpen(true) : handleLogin}
              onExtractAndLogPhoto={(photo) => {
                setInitialPhotoForLog(photo);
                setLogModalOpen(true);
              }}
              requestConfirmation={(action) => setConfirmAction(action)}
              onLocalUploadPhoto={async (file) => {
                await handleLocalSavePhoto(file);
              }}
              onLocalDeletePhoto={handleLocalDeletePhoto}
            />
          )}

          {activeSection === 'scripts' && (
            <AppsScriptView
              config={isGoogleConnected ? config : null}
              headersByTab={headersByTab}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      {isGoogleAuthed && (
        <WorkspaceSetupModal
          isOpen={setupOpen}
          initialConfig={config}
          onClose={() => setSetupOpen(false)}
          onSaveConfig={handleSaveConfig}
          requestConfirmation={(action) => setConfirmAction(action)}
          canClose={true}
        />
      )}

      <LogTrainingModal
        isOpen={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        config={isGoogleConnected ? config : null}
        isGoogleConnected={isGoogleConnected}
        recordHeaders={activeRecordsTable.headers}
        guardsList={directoryEntries.guards.map((g) => g.name)}
        guardProfiles={guardProfiles}
        clientsList={directoryEntries.clients.map((c) => c.name)}
        trainersList={directoryEntries.trainers.map((t) => t.name)}
        topicsList={directoryEntries.topics.map((t) => t.name)}
        driveImages={activeDriveImages}
        initialPhoto={initialPhotoForLog}
        requestConfirmation={(action) => setConfirmAction(action)}
        onSuccess={() => syncWorkspaceData(config)}
        onLocalSaveRecords={(rows) => handleLocalAppendRows('records', rows)}
        onLocalSavePhoto={handleLocalSavePhoto}
      />

      <ConfirmModal
        action={confirmAction}
        onClose={() => setConfirmAction(null)}
      />
    </div>
  );
}
