import {
  BookOpen,
  ClipboardList,
  Cpu,
  FolderHeart,
  Lock,
  Settings,
  Stethoscope,
} from 'lucide-react';
import type {
  ActivityHistoryEntry,
  AdminHardwareConfig,
  CaregiverSubTab,
  DeviceConnectionStatus,
  FeelingMood,
  GeneralAppSettings,
  MedicalRecordProfile,
  PurifierLevel,
  SmartHealthState,
  SosContact,
  SyncStatusState,
  UserRole,
} from '../../types/health';
import {
  createDefaultAdminHardwareConfig,
  createDefaultGeneralSettings,
} from '../../utils/healthLogic';
import { canPerformAdminAction } from '../../utils/telemetryModeLogic';
import { WebActivityHistorySection } from './WebActivityHistorySection';
import { WebDoctorAiSection } from './WebDoctorAiSection';
import { WebHealthRecordSection } from './WebHealthRecordSection';
import {
  type NewCustomDocPayload,
  WebMedicalDocsSection,
} from './WebMedicalDocsSection';
import { WebSettingsSection } from './WebSettingsSection';

interface WebCaregiverHubProps {
  activeSubTab: CaregiverSubTab;
  onSelectSubTab: (tab: CaregiverSubTab) => void;
  state: SmartHealthState;
  darkMode: boolean;
  userRole?: UserRole | null;
  fontSize: number;
  deviceStatus: DeviceConnectionStatus;
  syncStatus: SyncStatusState;
  activityHistory: ActivityHistoryEntry[];
  onToggleDarkMode: () => void;
  onChangeFontSize: (nextSize: number) => void;
  onSaveMedicalRecord: (record: MedicalRecordProfile) => Promise<void>;
  onSendFeeling: (mood: FeelingMood | 'Ghi chú', note?: string) => Promise<void>;
  onTriggerPoorHealthAlert: (reason: string, note?: string) => Promise<void>;
  onAddCustomDoc: (payload: NewCustomDocPayload) => Promise<void>;
  onDeleteCustomDoc: (id: string) => Promise<void>;
  onSaveGeneralSettings: (next: GeneralAppSettings) => Promise<void>;
  onSaveSosContacts: (contacts: SosContact[]) => Promise<void>;
  onSaveAdminHardwareConfig: (
    next: AdminHardwareConfig,
    commandAction?: {
      type:
        | 'SYNC_CONFIG'
        | 'CHECK_SENSORS'
        | 'MOTOR_TEST'
        | 'CALIBRATE_SERVO'
        | 'CLEAR_ERRORS';
      motorLevel?: PurifierLevel;
      wifiPassword?: string;
    }
  ) => Promise<void>;
  onOpenAuth: () => void;
}

const HUB_TABS: Array<{
  id: CaregiverSubTab;
  label: string;
  adminOnly?: boolean;
}> = [
  { id: 'health-record', label: 'Hồ sơ sức khỏe' },
  { id: 'assistant', label: 'Trợ lý sức khỏe' },
  { id: 'docs', label: 'Tài liệu y tế' },
  { id: 'general-settings', label: 'Cài đặt thông thường' },
  { id: 'advanced-settings', label: 'Cài đặt nâng cao', adminOnly: true },
];

export function WebCaregiverHub({
  activeSubTab,
  onSelectSubTab,
  state,
  darkMode,
  userRole,
  fontSize,
  deviceStatus,
  syncStatus,
  activityHistory,
  onToggleDarkMode,
  onChangeFontSize,
  onSaveMedicalRecord,
  onSendFeeling,
  onTriggerPoorHealthAlert,
  onAddCustomDoc,
  onDeleteCustomDoc,
  onSaveGeneralSettings,
  onSaveSosContacts,
  onSaveAdminHardwareConfig,
  onOpenAuth,
}: WebCaregiverHubProps) {
  const isAdmin = canPerformAdminAction(userRole);

  const getTabIcon = (id: CaregiverSubTab) => {
    switch (id) {
      case 'health-record':
        return ClipboardList;
      case 'assistant':
        return Stethoscope;
      case 'docs':
        return BookOpen;
      case 'general-settings':
        return Settings;
      case 'advanced-settings':
        return Cpu;
    }
  };

  return (
    <section
      id="cham-soc-va-cai-dat"
      aria-label="Khu vực Chăm sóc & Cài đặt"
      className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6"
    >
      {/* Hub Header & Accessible Sub-Tab Bar */}
      <div
        className={`rounded-[24px] border p-5 sm:p-6 shadow-sm flex flex-col gap-4 ${
          darkMode
            ? 'bg-slate-900 border-slate-700 text-white'
            : 'bg-white border-slate-200 text-[#0F172A]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[0.88rem] font-bold text-[#0D9488] flex items-center gap-1.5">
              <FolderHeart className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Khu vực Chăm sóc Gia đình &amp; Thiết lập Hệ thống</span>
            </p>
            <h1 className="text-[1.65rem] sm:text-[1.85rem] font-extrabold tracking-tight">
              Chăm sóc &amp; Cài đặt
            </h1>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Các mục chăm sóc và cài đặt"
          className="flex flex-wrap items-center gap-2"
        >
          {HUB_TABS.map((tab) => {
            const Icon = getTabIcon(tab.id);
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectSubTab(tab.id)}
                className={`min-h-[44px] px-4 py-2 rounded-xl font-extrabold text-[0.9rem] flex items-center gap-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0D9488] text-white shadow-sm'
                    : darkMode
                      ? 'bg-slate-800 border border-slate-700 text-slate-200 hover:border-[#0D9488]'
                      : 'bg-[#F8FAFC] border border-slate-200 text-[#334155] hover:border-[#0D9488]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.adminOnly && !isAdmin && (
                  <Lock className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-Tab Panel */}
      {activeSubTab === 'health-record' && (
        <div className="flex flex-col gap-8">
          <WebHealthRecordSection
            state={state}
            darkMode={darkMode}
            onSaveMedicalRecord={onSaveMedicalRecord}
            onSendFeeling={onSendFeeling}
            onTriggerPoorHealthAlert={onTriggerPoorHealthAlert}
          />
          <WebActivityHistorySection darkMode={darkMode} entries={activityHistory} />
        </div>
      )}

      {activeSubTab === 'assistant' && (
        <WebDoctorAiSection
          darkMode={darkMode}
          deviceStatus={deviceStatus}
          environment={state.environment}
          purifier={state.purifier}
          doses={state.doses}
        />
      )}

      {activeSubTab === 'docs' && (
        <WebMedicalDocsSection
          darkMode={darkMode}
          customDocs={state.customDocs ?? []}
          onAddCustomDoc={onAddCustomDoc}
          onDeleteCustomDoc={onDeleteCustomDoc}
        />
      )}

      {activeSubTab === 'general-settings' && (
        <WebSettingsSection
          mode="general"
          darkMode={darkMode}
          userRole={userRole}
          fontSize={fontSize}
          generalSettings={state.generalSettings ?? createDefaultGeneralSettings()}
          adminHardwareConfig={
            state.adminHardwareConfig ?? createDefaultAdminHardwareConfig()
          }
          sosContacts={state.sosContacts}
          deviceStatus={deviceStatus}
          syncStatus={syncStatus}
          onToggleDarkMode={onToggleDarkMode}
          onChangeFontSize={onChangeFontSize}
          onSaveGeneralSettings={onSaveGeneralSettings}
          onSaveSosContacts={onSaveSosContacts}
          onSaveAdminHardwareConfig={onSaveAdminHardwareConfig}
          onOpenAuth={onOpenAuth}
        />
      )}

      {activeSubTab === 'advanced-settings' && (
        <WebSettingsSection
          mode="advanced"
          darkMode={darkMode}
          userRole={userRole}
          fontSize={fontSize}
          generalSettings={state.generalSettings ?? createDefaultGeneralSettings()}
          adminHardwareConfig={
            state.adminHardwareConfig ?? createDefaultAdminHardwareConfig()
          }
          sosContacts={state.sosContacts}
          deviceStatus={deviceStatus}
          syncStatus={syncStatus}
          onToggleDarkMode={onToggleDarkMode}
          onChangeFontSize={onChangeFontSize}
          onSaveGeneralSettings={onSaveGeneralSettings}
          onSaveSosContacts={onSaveSosContacts}
          onSaveAdminHardwareConfig={onSaveAdminHardwareConfig}
          onOpenAuth={onOpenAuth}
        />
      )}
    </section>
  );
}
