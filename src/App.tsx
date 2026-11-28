import {
  BellRing,
  Check,
  Lightbulb,
  MessageSquareText,
  Pill,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SosOverlay } from './components/SosOverlay';
import { WebAuthModal } from './components/web/WebAuthModal';
import { WebCaregiverHub } from './components/web/WebCaregiverHub';
import { WebAlertCenterSection } from './components/web/WebAlertCenterSection';
import { WebFooter } from './components/web/WebFooter';
import { WebHeader } from './components/web/WebHeader';
import { WebHeroSection } from './components/web/WebHeroSection';
import { WebFamilySmsAlertModal } from './components/web/WebFamilySmsAlertModal';
import { type NewCustomDocPayload } from './components/web/WebMedicalDocsSection';
import { WebMedicationFourTraysSection } from './components/web/WebMedicationFourTraysSection';
import { WebSensorsAndAutoPurifierSection } from './components/web/WebSensorsAndAutoPurifierSection';
import { WebSosEmergencySection } from './components/web/WebSosEmergencySection';
import {
  clearHardwareAlertOnRtdb,
  subscribeRtdbAlerts,
  subscribeRtdbDeviceConfig,
  subscribeRtdbPillBox,
  subscribeRtdbSensors,
  updateHardwareAlertStatusOnRtdb,
  writeAdminHardwareConfigToRtdb,
  writeFanCommandToRtdb,
  writeHardwareAlertToRtdb,
  writeHistoryLogToRtdb,
  writePillBoxToRtdb,
} from './services/firebaseRtdbService';
import {
  acknowledgeAlert,
  addCustomDocItem,
  clearTrayIr,
  deleteCustomDocItem,
  fetchHealthState,
  logoutSession,
  notifyPoorHealthAlert,
  openTrayDose,
  postSosEvent,
  resetAllTrays,
  saveHealthSettings,
  submitFeeling,
  triggerTrayAlarm,
} from './services/smartHealthClient';
import type {
  ActivityEventType,
  ActivityHistoryEntry,
  AdminHardwareConfig,
  AlertCategory,
  AlertCenterItem,
  AlertStatus,
  AppView,
  AuthUser,
  CaregiverSubTab,
  DispenseHistoryEntry,
  EmergencyMedicalCard,
  EnvironmentHistoryPoint,
  EnvironmentReading,
  FamilyHealthAlert,
  FanMode,
  FeelingMood,
  GeneralAppSettings,
  HardwareAlertState,
  MedicalRecordProfile,
  MedicationDispenseState,
  MedicationDose,
  PurifierLevel,
  SmartHealthState,
  SosContact,
  SyncStatusState,
} from './types/health';
import {
  buildSmsHref,
  computeAutoPurifierState,
  createDefaultAdminHardwareConfig,
  createDefaultGeneralSettings,
  createSeedSmartHealthState,
  findDueTrayAlarms,
  formatClockTime,
} from './utils/healthLogic';
import {
  getSpeechVolumeScalar,
  setSpeechAlertsEnabled,
  setSpeechVolumePercent,
  speakVietnamese,
  stopSpeaking,
} from './utils/speech';
import {
  ALERT_CATEGORY_LABELS,
  applyIrDetectionToDoses,
  canPerformAdminAction,
  canPerformCaregiverAction,
  DEFAULT_DEVICE_ID,
  evaluateEsp32ConnectionStatus,
  evaluateOverdueDoses,
  FAN_LEVEL_NAMES,
  formatDateKey,
  isSensorAnomaly,
  resolveEffectiveDispenseState,
} from './utils/telemetryModeLogic';

const FONT_STORAGE_KEY = 'smart_healthcare_web_font_size';
const DARK_MODE_KEY = 'smart_healthcare_dark_mode';

function playAlertChime(volumeScalar: number = getSpeechVolumeScalar()) {
  if (typeof window === 'undefined' || volumeScalar <= 0) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(Math.max(0.01, 0.1 * volumeScalar), ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 450);
  } catch {
    // Ignore autoplay restrictions
  }
}

function triggerBrowserWebNotification(
  title: string,
  body: string,
  enabled: boolean
) {
  if (!enabled || typeof window === 'undefined' || !('Notification' in window)) {
    return;
  }
  try {
    if (window.Notification.permission === 'granted') {
      new window.Notification(title, { body });
    }
  } catch {
    // Ignore notification restrictions
  }
}

const ACTIVITY_TYPE_LABELS: Record<ActivityEventType, string> = {
  environment: 'Môi trường',
  dispense: 'Phát thuốc',
  fan: 'Tốc độ quạt',
  alert: 'Cảnh báo',
};

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [caregiverTab, setCaregiverTab] =
    useState<CaregiverSubTab>('health-record');

  // Session token kept strictly in React memory
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(DARK_MODE_KEY) === 'true';
  });

  const [sosOpen, setSosOpen] = useState(false);
  const [activeSmsModalAlert, setActiveSmsModalAlert] =
    useState<FamilyHealthAlert | null>(null);

  const [fontSize, setFontSize] = useState<number>(() => {
    if (typeof window === 'undefined') return 16;
    const saved = Number(window.localStorage.getItem(FONT_STORAGE_KEY));
    return saved >= 15 && saved <= 22 ? saved : 16;
  });

  // Persisted portal state + real-time device SMART_HEALTHCARE_01 telemetry
  const [healthState, setHealthState] = useState<SmartHealthState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [hasLiveSensorData, setHasLiveSensorData] = useState(false);
  const [explicitEsp32Online, setExplicitEsp32Online] = useState<boolean | null>(
    null
  );
  const [fanMode, setFanMode] = useState<FanMode>('auto');
  const [sensorHistory, setSensorHistory] = useState<EnvironmentHistoryPoint[]>(
    []
  );
  const [alerts, setAlerts] = useState<AlertCenterItem[]>([]);
  const [dispenseHistory, setDispenseHistory] = useState<
    DispenseHistoryEntry[]
  >([]);
  const [activityHistory, setActivityHistory] = useState<
    ActivityHistoryEntry[]
  >([]);
  const [clockTickMs, setClockTickMs] = useState(() => Date.now());

  const [rtdbError, setRtdbError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>({
    status: 'idle',
    message: 'Đang chờ đồng bộ Firebase',
    updatedAt: '--:--',
  });
  const [hardwareAlert, setHardwareAlert] = useState<HardwareAlertState>({
    isAlert: false,
    message: '',
  });

  const dosesRef = useRef<MedicationDose[]>([]);
  const generalSettingsRef = useRef<GeneralAppSettings>(
    createDefaultGeneralSettings()
  );
  const rtdbSensorsRef = useRef<{
    environment: EnvironmentReading;
    purifier: SmartHealthState['purifier'];
  } | null>(null);
  const rtdbDosesRef = useRef<MedicationDose[] | null>(null);
  const rtdbDeviceConfigRef = useRef<AdminHardwareConfig | null>(null);
  const prevHardwareAlertRef = useRef<boolean>(false);
  const prevOnlineStatusRef = useRef<boolean | null>(null);
  const lastEnvSampleKeyRef = useRef<string>('');

  const generalSettings =
    healthState?.generalSettings ?? createDefaultGeneralSettings();
  generalSettingsRef.current = generalSettings;

  // Apply volume & mute preferences from general settings
  useEffect(() => {
    setSpeechVolumePercent(generalSettings.volume);
    setSpeechAlertsEnabled(generalSettings.soundAlertsEnabled);
  }, [generalSettings.soundAlertsEnabled, generalSettings.volume]);

  const appendActivityLog = useCallback(
    (params: {
      type: ActivityEventType;
      summary: string;
      details: string;
      severity?: 'info' | 'warning' | 'critical';
      device_id?: string;
      source?: string;
      syncToRtdb?: boolean;
    }) => {
      const now = new Date();
      const entry: ActivityHistoryEntry = {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: params.type,
        typeLabel: ACTIVITY_TYPE_LABELS[params.type],
        summary: params.summary,
        details: params.details,
        severity: params.severity || 'info',
        timestamp: formatClockTime(now),
        dateKey: formatDateKey(now),
        mode: 'REAL',
        device_id: params.device_id || DEFAULT_DEVICE_ID,
        source: params.source || 'web-portal',
      };

      setActivityHistory((prev) => [entry, ...prev].slice(0, 60));
      if (params.syncToRtdb) {
        void writeHistoryLogToRtdb({
          type: entry.type,
          summary: entry.summary,
          details: entry.details,
          device_id: entry.device_id,
          source: entry.source,
          timestamp: entry.timestamp,
        }).catch(() => undefined);
      }
    },
    []
  );

  const pushCategorizedAlert = useCallback(
    (params: {
      category: AlertCategory;
      severity: 'info' | 'warning' | 'critical';
      title: string;
      message: string;
      device_id?: string;
      source?: string;
      dedupeUnresolvedSameTitle?: boolean;
    }) => {
      const now = new Date();
      const newItem: AlertCenterItem = {
        id: `al-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category: params.category,
        categoryLabel: ALERT_CATEGORY_LABELS[params.category],
        severity: params.severity,
        title: params.title,
        message: params.message,
        status: 'new',
        timestamp: formatClockTime(now),
        dateKey: formatDateKey(now),
        mode: 'REAL',
        device_id: params.device_id || DEFAULT_DEVICE_ID,
        source: params.source || 'system-monitor',
      };

      let added = false;
      setAlerts((prev) => {
        if (
          params.dedupeUnresolvedSameTitle &&
          prev.some(
            (a) =>
              a.category === params.category &&
              a.title === params.title &&
              a.status !== 'resolved'
          )
        ) {
          return prev;
        }
        added = true;
        return [newItem, ...prev].slice(0, 50);
      });

      appendActivityLog({
        type: 'alert',
        summary: `${ALERT_CATEGORY_LABELS[params.category]}: ${params.title}`,
        details: params.message,
        severity: params.severity,
        device_id: newItem.device_id,
        source: newItem.source,
      });

      if (added) {
        triggerBrowserWebNotification(
          newItem.title,
          newItem.message,
          generalSettingsRef.current.browserNotificationsEnabled
        );
      }
    },
    [appendActivityLog]
  );

  const recordDispenseEvent = useCallback(
    (
      dose: MedicationDose,
      nextState: MedicationDispenseState,
      detail: string
    ) => {
      const now = new Date();
      const entry: DispenseHistoryEntry = {
        id: `disp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        trayNumber: dose.trayNumber,
        period: dose.period,
        medicineName: dose.medicineName,
        quantity: dose.quantity || '1 viên',
        state: nextState,
        detail,
        timestamp: formatClockTime(now),
        dateKey: formatDateKey(now),
        mode: 'REAL',
        device_id: DEFAULT_DEVICE_ID,
        source: 'web-portal',
      };
      setDispenseHistory((prev) => [entry, ...prev].slice(0, 40));
      appendActivityLog({
        type: 'dispense',
        summary: `Khay ${dose.trayNumber} (${dose.period}) · ${dose.medicineName}`,
        details: detail,
        severity:
          nextState === 'DISPENSE_FAILED' || nextState === 'MISSED'
            ? 'critical'
            : 'info',
        device_id: entry.device_id,
        source: entry.source,
      });
    },
    [appendActivityLog]
  );

  const mergeWithLiveRtdb = useCallback(
    (base: SmartHealthState): SmartHealthState => {
      return {
        ...base,
        ...(rtdbSensorsRef.current
          ? {
              environment: rtdbSensorsRef.current.environment,
              purifier: rtdbSensorsRef.current.purifier,
            }
          : {}),
        ...(rtdbDosesRef.current ? { doses: rtdbDosesRef.current } : {}),
        ...(rtdbDeviceConfigRef.current
          ? { adminHardwareConfig: rtdbDeviceConfigRef.current }
          : {}),
      };
    },
    []
  );

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--app-font-size',
      `${fontSize}px`
    );
    window.localStorage.setItem(FONT_STORAGE_KEY, String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    window.localStorage.setItem(DARK_MODE_KEY, String(darkMode));
  }, [darkMode]);

  const handleSelectView = useCallback((view: AppView) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleSelectCaregiverTab = useCallback((tab: CaregiverSubTab) => {
    setCaregiverTab(tab);
    setActiveView('caregiver');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const fetchState = useCallback(async () => {
    try {
      const data = await fetchHealthState();
      setHealthState(mergeWithLiveRtdb(data));
      setLoadError(null);
    } catch {
      setLoadError('Đang kết nối lại với hệ thống...');
    }
  }, [mergeWithLiveRtdb]);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  // Subscribe to Firebase Realtime Database branches for SMART_HEALTHCARE_01
  useEffect(() => {
    const emptyDoseTemplate = createSeedSmartHealthState().doses;

    const handleRtdbErr = (branch: string) => (err: Error) => {
      console.warn(`Firebase RTDB ${branch} listener error:`, err);
      setRtdbError(
        `Chưa đọc được nhánh /${branch} trên Firebase (${err.message}). Vui lòng kiểm tra cấu hình hoặc Rules của Realtime Database.`
      );
      setSyncStatus({
        status: 'error',
        message: `Lỗi đồng bộ /${branch}`,
        updatedAt: formatClockTime(new Date()),
      });
    };

    const unsubSensors = subscribeRtdbSensors(
      ({ environment, purifier, hasLiveData, explicitOnline }) => {
        setRtdbError(null);
        setHasLiveSensorData(hasLiveData);
        setExplicitEsp32Online(explicitOnline);
        setSyncStatus({
          status: 'synced',
          message: 'Đã đồng bộ Firebase',
          updatedAt: formatClockTime(new Date()),
        });

        if (hasLiveData) {
          rtdbSensorsRef.current = { environment, purifier };
          if (environment.fanMode) {
            setFanMode(environment.fanMode);
          }
          setHealthState((prev) =>
            prev
              ? { ...prev, environment, purifier }
              : mergeWithLiveRtdb(createSeedSmartHealthState())
          );

          // Apply hardware IR tray pass detection -> DISPENSED (NEVER USER_CONFIRMED)
          if (environment.ir && dosesRef.current.length > 0) {
            const nowHHMM = formatClockTime(new Date());
            const updatedDoses = applyIrDetectionToDoses(
              dosesRef.current,
              environment.ir,
              nowHHMM
            );
            const changedDoses = updatedDoses.filter(
              (d, idx) =>
                d.dispenseState !== dosesRef.current[idx]?.dispenseState
            );
            if (changedDoses.length > 0) {
              dosesRef.current = updatedDoses;
              rtdbDosesRef.current = updatedDoses;
              setHealthState((prev) =>
                prev ? { ...prev, doses: updatedDoses } : prev
              );
              for (const cd of changedDoses) {
                recordDispenseEvent(
                  cd,
                  'DISPENSED',
                  `Cảm biến hồng ngoại (IR) ghi nhận thuốc rời Khay ${cd.trayNumber} lúc ${nowHHMM} — chờ bấm xác nhận đã uống.`
                );
                void clearTrayIr({ doseId: cd.id }).catch(() => undefined);
              }
              void writePillBoxToRtdb(updatedDoses).catch(() => undefined);
            }
          }

          const sampleKey = `${environment.timestamp || environment.updatedAt}|${environment.temperature}|${environment.humidity}|${environment.mq135Adc}`;
          if (sampleKey !== lastEnvSampleKeyRef.current) {
            lastEnvSampleKeyRef.current = sampleKey;
            const now = new Date();
            const pt: EnvironmentHistoryPoint = {
              id: `real-pt-${Date.now()}`,
              timestamp: environment.timestamp || now.toISOString(),
              timeLabel: environment.updatedAt || formatClockTime(now),
              temperature: environment.temperature,
              humidity: environment.humidity,
              mq135Adc: environment.mq135Adc ?? 0,
              aqi: environment.aqi,
              fanLevel: purifier.level,
              mode: 'REAL',
              device_id: environment.device_id || DEFAULT_DEVICE_ID,
              source: environment.source,
            };
            setSensorHistory((prev) => [...prev, pt].slice(-30));

            appendActivityLog({
              type: 'environment',
              summary: `DHT22 ${environment.temperature}°C / ${environment.humidity}% · MQ-135 ${environment.mq135Adc ?? 0} ADC`,
              details: `Quạt: ${purifier.levelLabel}`,
              device_id: pt.device_id,
              source: pt.source,
            });

            if (environment.sensorError) {
              pushCategorizedAlert({
                category: 'sensor_error',
                severity: 'critical',
                title: `Lỗi phần cứng ${DEFAULT_DEVICE_ID}`,
                message: environment.sensorError,
                device_id: pt.device_id,
                source: pt.source,
                dedupeUnresolvedSameTitle: true,
              });
            }

            const anomaly = isSensorAnomaly(environment);
            if (anomaly.abnormal && anomaly.reason && !environment.sensorError) {
              pushCategorizedAlert({
                category: 'env_abnormal',
                severity: 'warning',
                title: 'Dữ liệu cảm biến môi trường bất thường',
                message: anomaly.reason,
                device_id: pt.device_id,
                source: pt.source,
                dedupeUnresolvedSameTitle: true,
              });
            }
          }
        }
      },
      handleRtdbErr('sensors')
    );

    const unsubPillBox = subscribeRtdbPillBox(
      emptyDoseTemplate,
      ({ doses, hasLiveData }) => {
        setRtdbError(null);
        setSyncStatus({
          status: 'synced',
          message: 'Đã đồng bộ Firebase',
          updatedAt: formatClockTime(new Date()),
        });
        if (hasLiveData) {
          rtdbDosesRef.current = doses;
          setHealthState((prev) =>
            prev
              ? { ...prev, doses }
              : mergeWithLiveRtdb(createSeedSmartHealthState())
          );
        }
      },
      handleRtdbErr('pillBox')
    );

    const unsubAlerts = subscribeRtdbAlerts(
      (alert) => {
        setRtdbError(null);
        setHardwareAlert(alert);
        if (
          alert.isAlert &&
          !prevHardwareAlertRef.current &&
          alert.source !== 'web-sos'
        ) {
          playAlertChime();
          setSosOpen(true);
          pushCategorizedAlert({
            category: alert.category || 'manual_sos',
            severity: alert.severity || 'critical',
            title: 'Cảnh báo khẩn cấp từ thiết bị',
            message:
              alert.message ||
              `Phát hiện tín hiệu SOS từ phần cứng ${DEFAULT_DEVICE_ID}!`,
            device_id: alert.device_id,
            source: alert.source,
            dedupeUnresolvedSameTitle: true,
          });
          speakVietnamese(
            alert.message
              ? `Cảnh báo khẩn cấp từ thiết bị: ${alert.message}`
              : 'Phát hiện tín hiệu cảnh báo khẩn cấp SOS từ thiết bị!'
          );
        }
        prevHardwareAlertRef.current = alert.isAlert;
      },
      handleRtdbErr('alerts')
    );

    const unsubConfig = subscribeRtdbDeviceConfig(
      (cfg) => {
        rtdbDeviceConfigRef.current = cfg;
        setHealthState((prev) =>
          prev ? { ...prev, adminHardwareConfig: cfg } : prev
        );
      },
      () => {
        // Device config branch may be restricted or empty initially
      }
    );

    return () => {
      unsubSensors();
      unsubPillBox();
      unsubAlerts();
      unsubConfig();
    };
  }, [
    appendActivityLog,
    mergeWithLiveRtdb,
    pushCategorizedAlert,
    recordDispenseEvent,
  ]);

  const activeConnection = evaluateEsp32ConnectionStatus({
    hasLiveData: hasLiveSensorData,
    receivedAtMs: healthState?.environment.receivedAtMs,
    lastTimestamp:
      healthState?.environment.timestamp || healthState?.environment.updatedAt,
    explicitOnline: explicitEsp32Online,
    nowMs: clockTickMs,
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockTickMs(Date.now());
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  // Track ONLINE -> OFFLINE transitions only after live hardware data has been seen
  useEffect(() => {
    if (!hasLiveSensorData) {
      prevOnlineStatusRef.current = null;
      return;
    }
    if (prevOnlineStatusRef.current === true && !activeConnection.online) {
      pushCategorizedAlert({
        category: 'esp32_offline',
        severity: 'critical',
        title: `Mất kết nối thiết bị ${DEFAULT_DEVICE_ID}`,
        message: `Không nhận được dữ liệu mới từ ESP32. Cập nhật cuối: ${activeConnection.lastUpdatedDisplay}.`,
        dedupeUnresolvedSameTitle: true,
      });
    } else if (
      prevOnlineStatusRef.current === null &&
      hasLiveSensorData &&
      !activeConnection.online
    ) {
      pushCategorizedAlert({
        category: 'esp32_offline',
        severity: 'warning',
        title: `${DEFAULT_DEVICE_ID} hiện đang OFFLINE`,
        message: `Gói dữ liệu cuối ghi nhận lúc ${activeConnection.lastUpdatedDisplay}.`,
        dedupeUnresolvedSameTitle: true,
      });
    }
    prevOnlineStatusRef.current = activeConnection.online;
  }, [
    activeConnection.lastUpdatedDisplay,
    activeConnection.online,
    hasLiveSensorData,
    pushCategorizedAlert,
  ]);

  const activeEnvironment =
    healthState?.environment ?? createSeedSmartHealthState().environment;
  const activePurifier =
    healthState?.purifier ?? createSeedSmartHealthState().purifier;
  const activeDoses = healthState?.doses ?? [];
  dosesRef.current = activeDoses;

  // Trigger tray alarm & push Servo ("DISPENSING" -> "DISPENSED")
  const handleTriggerAlarm = useCallback(
    async (doseId: string) => {
      if (!canPerformAdminAction(user?.role)) return;
      const nowTime = formatClockTime(new Date());
      const target = dosesRef.current.find((d) => d.id === doseId);
      if (!target || target.taken) return;

      const nextLocal: MedicationDose[] = dosesRef.current.map((d) =>
        d.id === doseId
          ? {
              ...d,
              dispenseState: 'DISPENSED',
              dispensedAt: nowTime,
              alarmActive: true,
              failureReason: undefined,
            }
          : d
      );
      rtdbDosesRef.current = nextLocal;
      setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
      setSyncStatus({
        status: 'syncing',
        message: 'Đang đẩy lệnh xuống ESP32...',
        updatedAt: nowTime,
      });
      await writePillBoxToRtdb(nextLocal)
        .then(() =>
          setSyncStatus({
            status: 'synced',
            message: 'Đã đồng bộ Firebase',
            updatedAt: nowTime,
          })
        )
        .catch(() =>
          setSyncStatus({
            status: 'error',
            message: 'Lỗi ghi /pillBox',
            updatedAt: nowTime,
          })
        );
      const next = await triggerTrayAlarm(doseId);
      setHealthState({
        ...next,
        ...(rtdbSensorsRef.current ?? {}),
        doses: nextLocal,
      });
      recordDispenseEvent(
        target,
        'DISPENSED',
        `Đã đẩy Khay ${target.trayNumber} lúc ${nowTime} — bật đèn LED & loa nhắc chờ xác nhận uống.`
      );
      pushCategorizedAlert({
        category: 'med_due',
        severity: 'warning',
        title: `Đến giờ uống thuốc Khay ${target.trayNumber} (${target.period})`,
        message: `${target.medicineName} (${target.quantity || '1 viên'}) đã đẩy khay — chờ xác nhận đã uống.`,
      });
    },
    [pushCategorizedAlert, recordDispenseEvent, user?.role]
  );

  // Mark Dispense Failed ("DISPENSE_FAILED")
  const handleMarkDispenseFailed = useCallback(
    async (
      doseId: string,
      reason = 'Kẹt cơ cấu khay hoặc không phát hiện thuốc'
    ) => {
      if (!canPerformAdminAction(user?.role)) return;
      const target = dosesRef.current.find((d) => d.id === doseId);
      if (!target) return;

      const nextLocal: MedicationDose[] = dosesRef.current.map((d) =>
        d.id === doseId
          ? {
              ...d,
              dispenseState: 'DISPENSE_FAILED',
              alarmActive: false,
              failureReason: reason,
            }
          : d
      );
      rtdbDosesRef.current = nextLocal;
      setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
      await writePillBoxToRtdb(nextLocal).catch(() => undefined);
      recordDispenseEvent(target, 'DISPENSE_FAILED', reason);
      pushCategorizedAlert({
        category: 'med_failed',
        severity: 'critical',
        title: `Phát thuốc thất bại Khay ${target.trayNumber}`,
        message: `${target.medicineName}: ${reason}`,
      });
    },
    [pushCategorizedAlert, recordDispenseEvent, user?.role]
  );

  // Hardware IR pass confirmation -> strictly sets DISPENSED (NEVER USER_CONFIRMED)
  const handleIrCleared = useCallback(
    async (doseId: string) => {
      stopSpeaking();
      const nowTime = formatClockTime(new Date());
      const target = dosesRef.current.find((d) => d.id === doseId);
      if (!target || target.taken) return;

      const nextLocal: MedicationDose[] = dosesRef.current.map((d) =>
        d.id === doseId
          ? {
              ...d,
              dispenseState: 'DISPENSED',
              alarmActive: false,
              dispensedAt: d.dispensedAt || nowTime,
              irClearedAt: nowTime,
            }
          : d
      );
      rtdbDosesRef.current = nextLocal;
      setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
      await writePillBoxToRtdb(nextLocal).catch(() => undefined);
      const next = await clearTrayIr({ doseId });
      setHealthState({
        ...next,
        ...(rtdbSensorsRef.current ?? {}),
        doses: nextLocal,
      });
      recordDispenseEvent(
        target,
        'DISPENSED',
        `Cảm biến hồng ngoại (IR) ghi nhận thuốc rời khay lúc ${nowTime} — chờ người dùng bấm xác nhận đã uống.`
      );
    },
    [recordDispenseEvent]
  );

  // Explicit User / Caregiver Confirmation -> ONLY path to USER_CONFIRMED (taken = true)
  const handleTakeDose = async (doseId: string) => {
    stopSpeaking();
    const nowTime = formatClockTime(new Date());
    const target = dosesRef.current.find((d) => d.id === doseId);
    if (!target || target.taken) return;

    const nextLocal: MedicationDose[] = dosesRef.current.map((d) =>
      d.id === doseId
        ? {
            ...d,
            dispenseState: 'USER_CONFIRMED',
            taken: true,
            takenAt: nowTime,
            alarmActive: false,
          }
        : d
    );
    rtdbDosesRef.current = nextLocal;
    setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
    await writePillBoxToRtdb(nextLocal).catch(() => undefined);
    const data = await openTrayDose(doseId);
    setHealthState({
      ...data.state,
      ...(rtdbSensorsRef.current ?? {}),
      doses: nextLocal,
    });
    recordDispenseEvent(
      target,
      'USER_CONFIRMED',
      `Đã xác nhận uống thuốc thực tế lúc ${nowTime}.`
    );
    if (data.dose) {
      speakVietnamese(
        `Đã xác nhận uống khay số ${data.dose.trayNumber || ''}: ${data.dose.medicineName || 'thuốc'}.`
      );
    }
  };

  // Watchdog every 10s: due medication reminders + overdue -> MISSED transition
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = new Date();
      const nowHHMM = formatClockTime(now);
      const dueList = findDueTrayAlarms(dosesRef.current, nowHHMM);
      for (const due of dueList) {
        if (canPerformAdminAction(user?.role)) {
          void handleTriggerAlarm(due.id);
        } else {
          const updated = dosesRef.current.map((d) =>
            d.id === due.id &&
            resolveEffectiveDispenseState(d) === 'WAITING'
              ? { ...d, dispenseState: 'MEDICINE_DUE' as const }
              : d
          );
          dosesRef.current = updated;
          setHealthState((prev) =>
            prev ? { ...prev, doses: updated } : prev
          );
          pushCategorizedAlert({
            category: 'med_due',
            severity: 'warning',
            title: `Đến giờ uống thuốc Khay ${due.trayNumber} (${due.period})`,
            message: `${due.medicineName} (${due.quantity || '1 viên'}) — lịch ${due.time}.`,
            dedupeUnresolvedSameTitle: true,
          });
        }
      }

      // Transition overdue unconfirmed doses (>60m) to MISSED
      if (dosesRef.current.length > 0) {
        const afterOverdue = evaluateOverdueDoses(dosesRef.current, now, 60);
        const newlyMissed = afterOverdue.filter(
          (d, i) =>
            d.dispenseState === 'MISSED' &&
            dosesRef.current[i]?.dispenseState !== 'MISSED'
        );
        if (newlyMissed.length > 0) {
          dosesRef.current = afterOverdue;
          rtdbDosesRef.current = afterOverdue;
          setHealthState((prev) =>
            prev ? { ...prev, doses: afterOverdue } : prev
          );
          for (const missed of newlyMissed) {
            recordDispenseEvent(
              missed,
              'MISSED',
              `Đã quá khung giờ ${missed.time} hơn 60 phút nhưng chưa xác nhận uống.`
            );
            pushCategorizedAlert({
              category: 'med_due',
              severity: 'warning',
              title: `Quá giờ uống thuốc Khay ${missed.trayNumber} (${missed.period})`,
              message: `${missed.medicineName} (lịch ${missed.time}) đã chuyển trạng thái Bỏ lỡ do chưa có xác nhận uống.`,
              dedupeUnresolvedSameTitle: true,
            });
          }
        }
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, [
    handleTriggerAlarm,
    pushCategorizedAlert,
    recordDispenseEvent,
    user?.role,
  ]);

  // Continuous voice + chime reminder when an alarm tray is active
  const activeAlarms = activeDoses.filter((d) => d.alarmActive);
  const activeAlarmKey = activeAlarms.map((d) => d.id).join(',');

  useEffect(() => {
    if (!activeAlarmKey) return;
    const triggerVoice = () => {
      const currentActive = dosesRef.current.filter((d) => d.alarmActive);
      if (currentActive.length === 0) return;
      const first = currentActive[0];
      const noteText = first.preMealNote
        ? `. Lưu ý: ${first.preMealNote}`
        : '';
      playAlertChime();
      speakVietnamese(
        `Đã đến giờ uống thuốc khay số ${first.trayNumber}: ${first.medicineName}${noteText}`
      );
    };
    triggerVoice();
    const loopId = window.setInterval(triggerVoice, 6000);
    return () => {
      window.clearInterval(loopId);
      stopSpeaking();
    };
  }, [activeAlarmKey]);

  const handleAuthSuccess = (payload: {
    token: string;
    user: AuthUser;
    state: SmartHealthState;
  }) => {
    setAuthToken(payload.token);
    setUser(payload.user);
    setHealthState(mergeWithLiveRtdb(payload.state));
    setAuthModalOpen(false);
  };

  const handleLogout = async () => {
    stopSpeaking();
    await logoutSession(authToken).catch(() => undefined);
    setAuthToken(null);
    setUser(null);
  };

  const handleResetDoses = async () => {
    if (!canPerformCaregiverAction(user?.role)) return;
    stopSpeaking();
    const nextLocal: MedicationDose[] = dosesRef.current.map((d) => ({
      ...d,
      dispenseState: 'WAITING',
      taken: false,
      takenAt: undefined,
      dispensedAt: undefined,
      failureReason: undefined,
      alarmActive: false,
      irClearedAt: undefined,
    }));
    rtdbDosesRef.current = nextLocal;
    setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
    await writePillBoxToRtdb(nextLocal).catch(() => undefined);
    const next = await resetAllTrays();
    setHealthState({
      ...next,
      ...(rtdbSensorsRef.current ?? {}),
      doses: nextLocal,
    });
  };

  const handleSaveDoses = async (doses: MedicationDose[]) => {
    if (!canPerformCaregiverAction(user?.role)) return;
    rtdbDosesRef.current = doses;
    setHealthState((prev) => (prev ? { ...prev, doses } : prev));
    setSyncStatus({
      status: 'syncing',
      message: 'Đang đồng bộ /pillBox...',
      updatedAt: formatClockTime(new Date()),
    });
    await writePillBoxToRtdb(doses)
      .then(() =>
        setSyncStatus({
          status: 'synced',
          message: 'Đã đồng bộ Firebase',
          updatedAt: formatClockTime(new Date()),
        })
      )
      .catch((err) => {
        setRtdbError(
          `Không ghi được lịch 4 khay lên Firebase (/pillBox): ${err instanceof Error ? err.message : String(err)}`
        );
        setSyncStatus({
          status: 'error',
          message: 'Lỗi đồng bộ /pillBox',
          updatedAt: formatClockTime(new Date()),
        });
      });
    const next = await saveHealthSettings({ doses, authToken });
    setHealthState(mergeWithLiveRtdb(next));
    appendActivityLog({
      type: 'dispense',
      summary: `Đồng bộ lịch 4 khay thuốc xuống ${DEFAULT_DEVICE_ID}`,
      details: `Đã cập nhật ${doses.length} lịch uống thuốc qua Firebase (/pillBox).`,
      syncToRtdb: true,
    });
  };

  const handleChangeFanControl = async (
    nextMode: FanMode,
    nextLevel?: PurifierLevel
  ) => {
    if (!canPerformCaregiverAction(user?.role)) return;
    const computedAuto = computeAutoPurifierState(
      activeEnvironment.aqi,
      activeEnvironment.temperature,
      activeEnvironment.humidity
    );
    const resolvedLevel: PurifierLevel =
      nextMode === 'auto'
        ? computedAuto.level
        : nextLevel ??
          activePurifier.requestedLevel ??
          activePurifier.level;

    // Preserve hardware driverReady truth — requesting a level never fabricates driverReady=true
    const driverConfirmed = Boolean(
      activePurifier.driverReady ?? activeEnvironment.fanDriverReady
    );
    const nextPurifier: SmartHealthState['purifier'] = {
      ...activePurifier,
      autoMode: nextMode === 'auto',
      fanMode: nextMode,
      requestedLevel: resolvedLevel,
      driverReady: driverConfirmed,
      levelLabel: driverConfirmed
        ? `${FAN_LEVEL_NAMES[resolvedLevel]} (${nextMode === 'manual' ? 'Thủ công' : 'Tự động'})`
        : `Yêu cầu mức ${FAN_LEVEL_NAMES[resolvedLevel]} · Chờ driver động cơ`,
      reason: `Đã gửi lệnh quạt ${nextMode === 'manual' ? 'THỦ CÔNG' : 'TỰ ĐỘNG'} (Mức ${FAN_LEVEL_NAMES[resolvedLevel]}).`,
    };

    setFanMode(nextMode);
    setSyncStatus({
      status: 'syncing',
      message: 'Đang gửi lệnh quạt...',
      updatedAt: formatClockTime(new Date()),
    });
    await writeFanCommandToRtdb({
      device_id: activeEnvironment.device_id || DEFAULT_DEVICE_ID,
      fanMode: nextMode,
      fanLevel: resolvedLevel,
      updatedBy: user?.fullName || 'caregiver',
    })
      .then(() =>
        setSyncStatus({
          status: 'synced',
          message: 'Đã gửi lệnh quạt',
          updatedAt: formatClockTime(new Date()),
        })
      )
      .catch(() =>
        setSyncStatus({
          status: 'error',
          message: 'Lỗi gửi lệnh quạt',
          updatedAt: formatClockTime(new Date()),
        })
      );

    setHealthState((prev) =>
      prev
        ? {
            ...prev,
            purifier: nextPurifier,
            environment: {
              ...prev.environment,
              fanMode: nextMode,
              fanRequestedLevel: resolvedLevel,
            },
          }
        : prev
    );
    appendActivityLog({
      type: 'fan',
      summary: `Đổi quạt: ${nextMode === 'manual' ? 'Thủ công' : 'Tự động'} · Yêu cầu ${FAN_LEVEL_NAMES[resolvedLevel]}`,
      details: `Gửi xuống Firebase /commands/fan cho thiết bị ${DEFAULT_DEVICE_ID}.`,
      syncToRtdb: true,
    });
  };

  const handleUpdateAlertStatus = (id: string, status: AlertStatus) => {
    const resolvedAt =
      status === 'resolved' ? formatClockTime(new Date()) : undefined;
    const target = alerts.find((a) => a.id === id);
    setAlerts((prev) =>
      prev.map((a) =>
        a.id === id ? { ...a, status, ...(resolvedAt ? { resolvedAt } : {}) } : a
      )
    );
    if (target?.category === 'manual_sos') {
      void updateHardwareAlertStatusOnRtdb(status).catch(() => undefined);
    }
  };

  const handleSendFeeling = async (
    mood: FeelingMood | 'Ghi chú',
    note?: string
  ) => {
    const data = await submitFeeling(mood, note);
    setHealthState(mergeWithLiveRtdb(data.state));
    if (data.alert) {
      playAlertChime();
      triggerBrowserWebNotification(
        data.alert.title,
        data.alert.message,
        generalSettings.browserNotificationsEnabled
      );
      setActiveSmsModalAlert(data.alert);
    }
  };

  const handleTriggerPoorHealthAlert = async (
    reason: string,
    note?: string
  ) => {
    const data = await notifyPoorHealthAlert({ reason, note });
    setHealthState(mergeWithLiveRtdb(data.state));
    if (data.alert) {
      playAlertChime();
      triggerBrowserWebNotification(
        data.alert.title,
        data.alert.message,
        generalSettings.browserNotificationsEnabled
      );
      setActiveSmsModalAlert(data.alert);
    }
  };

  const handleAckAlert = async (alertId?: string) => {
    const next = await acknowledgeAlert(alertId);
    setHealthState(mergeWithLiveRtdb(next));
  };

  const handleAddCustomDoc = async (payload: NewCustomDocPayload) => {
    const next = await addCustomDocItem(payload);
    setHealthState(mergeWithLiveRtdb(next));
  };

  const handleDeleteCustomDoc = async (id: string) => {
    const next = await deleteCustomDocItem(id);
    setHealthState(mergeWithLiveRtdb(next));
  };

  const handleSaveSettings = async (payload: {
    sosContacts?: SosContact[];
    emergencyCard?: EmergencyMedicalCard;
    doses?: MedicationDose[];
    medicalRecord?: MedicalRecordProfile;
    generalSettings?: GeneralAppSettings;
    adminHardwareConfig?: AdminHardwareConfig;
  }) => {
    if (payload.doses) {
      await handleSaveDoses(payload.doses);
      const rest = { ...payload };
      delete rest.doses;
      if (Object.keys(rest).length === 0) return;
      const next = await saveHealthSettings({ ...rest, authToken });
      setHealthState(mergeWithLiveRtdb(next));
      return;
    }
    const next = await saveHealthSettings({ ...payload, authToken });
    setHealthState(mergeWithLiveRtdb(next));
  };

  const handleSaveGeneralSettings = async (nextGeneral: GeneralAppSettings) => {
    await handleSaveSettings({ generalSettings: nextGeneral });
  };

  const handleSaveAdminHardwareConfig = async (
    nextConfig: AdminHardwareConfig,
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
  ) => {
    if (!canPerformAdminAction(user?.role)) {
      throw new Error('Chỉ Quản trị viên (Admin) mới có quyền cấu hình thiết bị.');
    }
    rtdbDeviceConfigRef.current = nextConfig;
    await writeAdminHardwareConfigToRtdb(nextConfig, commandAction).catch(
      () => undefined
    );
    await handleSaveSettings({ adminHardwareConfig: nextConfig });
    appendActivityLog({
      type: 'environment',
      summary: `Admin đồng bộ cấu hình ${DEFAULT_DEVICE_ID}`,
      details: commandAction
        ? `Thao tác: ${commandAction.type}`
        : 'Cập nhật tham số thiết bị',
      syncToRtdb: true,
    });
  };

  const handleAddQuickContact = async (name: string, phone: string) => {
    const current = healthState?.sosContacts ?? [];
    const next: SosContact[] = [
      ...current,
      {
        id: `sos-sms-${Date.now()}`,
        name,
        relationship: 'Người thân nhận SMS',
        phone,
        priority: current.length + 1,
      },
    ];
    await handleSaveSettings({ sosContacts: next });
  };

  const handleSosCancel = async () => {
    setSosOpen(false);
    setHardwareAlert((prev) => ({ ...prev, isAlert: false }));
    prevHardwareAlertRef.current = false;
    void clearHardwareAlertOnRtdb().catch(() => undefined);
    const data = await postSosEvent({ status: 'cancelled' });
    setHealthState(mergeWithLiveRtdb(data.state));
  };

  const handleSosDispatch = useCallback(
    async (opts?: { contactName?: string; sentCount?: number }) => {
      const msg = opts?.contactName
        ? `Kích hoạt SOS khẩn cấp tới ${opts.contactName}`
        : 'Người cao tuổi kích hoạt SOS khẩn cấp trên ứng dụng web!';
      prevHardwareAlertRef.current = true;
      void writeHardwareAlertToRtdb({
        isAlert: true,
        message: msg,
        category: 'manual_sos',
        severity: 'critical',
        source: 'web-sos',
      }).catch(() => undefined);

      pushCategorizedAlert({
        category: 'manual_sos',
        severity: 'critical',
        title: 'SOS Thủ công đã kích hoạt',
        message: msg,
        dedupeUnresolvedSameTitle: true,
      });
      const data = await postSosEvent({
        status: 'dispatched',
        contactName: opts?.contactName,
        sentCount: opts?.sentCount,
      });
      setHealthState(mergeWithLiveRtdb(data.state));
      if (data.alert) {
        triggerBrowserWebNotification(
          data.alert.title,
          data.alert.message,
          generalSettingsRef.current.browserNotificationsEnabled
        );
      }
    },
    [mergeWithLiveRtdb, pushCategorizedAlert]
  );

  const primaryContact = healthState?.sosContacts[0];
  const pendingCount = activeDoses.filter((d) => !d.taken).length;
  const newAlertCount = alerts.filter((a) => a.status === 'new').length;
  const unackedAlert =
    healthState?.familyAlerts?.find((a) => !a.acknowledged) ?? null;
  const contactPhones =
    healthState?.sosContacts.map((c) => c.phone).filter(Boolean) ?? [];

  const composedState: SmartHealthState | null = healthState
    ? {
        ...healthState,
        environment: activeEnvironment,
        purifier: activePurifier,
        doses: activeDoses,
        generalSettings,
        adminHardwareConfig:
          healthState.adminHardwareConfig ?? createDefaultAdminHardwareConfig(),
      }
    : null;

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors ${
        darkMode ? 'bg-slate-950 text-white' : 'bg-[#F7F7F2] text-[#0F172A]'
      }`}
    >
      <WebHeader
        activeView={activeView}
        onSelectView={handleSelectView}
        onOpenCaregiverHub={() => {
          setActiveView('caregiver');
          window.scrollTo({ top: 0, behavior: 'auto' });
        }}
        user={user}
        primaryContact={primaryContact}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        deviceStatus={activeConnection.status}
        esp32LastUpdatedDisplay={activeConnection.lastUpdatedDisplay}
        syncStatus={syncStatus}
        newAlertCount={newAlertCount}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={() => void handleLogout()}
        onOpenSos={() => {
          stopSpeaking();
          setSosOpen(true);
        }}
      />

      {/* Real-time Hardware SOS Alert Banner */}
      {hardwareAlert.isAlert && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-[#991B1B] border-b-2 border-[#FCA5A5] text-white px-4 sm:px-6 py-3.5 print:hidden"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-[0.96rem]">
              <BellRing
                className="w-5 h-5 text-amber-300 shrink-0 mt-0.5 sm:mt-0"
                aria-hidden="true"
              />
              <div>
                <span className="font-extrabold uppercase">
                  CẢNH BÁO SOS TỪ THIẾT BỊ {DEFAULT_DEVICE_ID}:{' '}
                </span>
                <span className="font-semibold">
                  {hardwareAlert.message || 'Phát hiện tín hiệu khẩn cấp!'} (
                  {hardwareAlert.timestamp || '--:--'})
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSosOpen(true)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white text-[#991B1B] font-extrabold text-[0.86rem]"
              >
                Mở màn hình SOS
              </button>
              <button
                type="button"
                onClick={() => void handleSosCancel()}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-[0.86rem] flex items-center gap-1"
              >
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Đã xử lý / Tắt SOS</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Web Notification Banner When Elderly Health Is Poor or SOS Triggered */}
      {unackedAlert && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-[#FEF2F2] border-b-2 border-[#DC2626] text-[#991B1B] px-4 sm:px-6 py-3 print:hidden"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-[0.94rem]">
              <BellRing
                className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5 sm:mt-0"
                aria-hidden="true"
              />
              <div>
                <span className="font-extrabold">{unackedAlert.title}: </span>
                <span className="font-semibold">
                  {unackedAlert.message} ({unackedAlert.timestamp})
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={buildSmsHref(contactPhones, unackedAlert.smsBody)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-extrabold text-[0.86rem] flex items-center gap-1.5"
              >
                <MessageSquareText
                  className="w-4 h-4 shrink-0"
                  aria-hidden="true"
                />
                <span>Gửi SMS người thân ngay</span>
              </a>
              <button
                type="button"
                onClick={() => setActiveSmsModalAlert(unackedAlert)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-red-300 text-[#991B1B] font-bold text-[0.86rem]"
              >
                Xem chi tiết &amp; Thêm số SMS
              </button>
              <button
                type="button"
                onClick={() => void handleAckAlert(unackedAlert.id)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-[0.86rem] flex items-center gap-1"
              >
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Đã xem</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Active Tray Alarm Banner */}
      {activeAlarms.length > 0 && (
        <div
          role="alert"
          className="bg-[#FEF3C7] border-b-2 border-[#D97706] text-[#92400E] px-4 sm:px-6 py-3 print:hidden"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 font-extrabold text-[0.95rem]">
              <Lightbulb
                className="w-5 h-5 text-[#DC2626] shrink-0"
                aria-hidden="true"
              />
              <Volume2
                className="w-5 h-5 text-[#D97706] shrink-0"
                aria-hidden="true"
              />
              <span>
                Khay {activeAlarms[0].trayNumber} đã đẩy ra (
                {activeAlarms[0].medicineName}) — chờ cảm biến hồng ngoại &amp;
                xác nhận đã uống thuốc
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeView !== 'medications' && (
                <button
                  type="button"
                  onClick={() => handleSelectView('medications')}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-[#92400E] font-bold text-[0.86rem]"
                >
                  Xem Quản lý thuốc
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleTakeDose(activeAlarms[0].id)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-[0.86rem] flex items-center gap-1.5"
              >
                <Pill className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Xác nhận đã uống thuốc</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {!composedState ? (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-16">
          <div
            className={`rounded-[24px] p-10 text-center border shadow-sm ${
              darkMode
                ? 'bg-slate-900 border-slate-700 text-teal-300'
                : 'bg-white border-slate-200 text-[#0D9488]'
            }`}
          >
            <p className="text-[1.15rem] font-bold">
              {loadError || 'Đang khởi tạo hệ thống SMART HEALTHCARE...'}
            </p>
          </div>
        </main>
      ) : (
        <main className="flex-1">
          {activeView === 'overview' && (
            <WebHeroSection
              darkMode={darkMode}
              pendingCount={pendingCount}
              deviceStatus={activeConnection.status}
              esp32LastUpdatedDisplay={activeConnection.lastUpdatedDisplay}
              esp32Reason={activeConnection.reason}
              environment={composedState.environment}
              purifier={composedState.purifier}
              doses={composedState.doses}
              alerts={alerts}
              adminHardwareConfig={composedState.adminHardwareConfig}
              onSelectView={handleSelectView}
              onOpenSos={() => {
                stopSpeaking();
                setSosOpen(true);
              }}
            />
          )}

          {activeView === 'medications' && (
            <WebMedicationFourTraysSection
              state={composedState}
              darkMode={darkMode}
              userRole={user?.role}
              irSensors={composedState.environment.ir}
              dispenseHistory={dispenseHistory}
              onTakeDose={handleTakeDose}
              onTriggerAlarm={handleTriggerAlarm}
              onMarkDispenseFailed={handleMarkDispenseFailed}
              onIrCleared={handleIrCleared}
              onSaveDoses={handleSaveDoses}
              onResetDoses={handleResetDoses}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          )}

          {activeView === 'air' && (
            <WebSensorsAndAutoPurifierSection
              state={composedState}
              darkMode={darkMode}
              deviceStatus={activeConnection.status}
              esp32LastUpdatedDisplay={activeConnection.lastUpdatedDisplay}
              esp32Reason={activeConnection.reason}
              sensorHistory={sensorHistory}
              fanMode={fanMode}
              userRole={user?.role}
              rtdbError={rtdbError}
              onChangeFanControl={handleChangeFanControl}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          )}

          {activeView === 'alerts' && (
            <WebAlertCenterSection
              darkMode={darkMode}
              alerts={alerts}
              userRole={user?.role}
              onUpdateAlertStatus={handleUpdateAlertStatus}
            />
          )}

          {activeView === 'caregiver' && (
            <WebCaregiverHub
              activeSubTab={caregiverTab}
              onSelectSubTab={setCaregiverTab}
              state={composedState}
              darkMode={darkMode}
              userRole={user?.role}
              fontSize={fontSize}
              deviceStatus={activeConnection.status}
              syncStatus={syncStatus}
              activityHistory={activityHistory}
              onToggleDarkMode={() => setDarkMode((prev) => !prev)}
              onChangeFontSize={setFontSize}
              onSaveMedicalRecord={(medicalRecord) =>
                handleSaveSettings({ medicalRecord })
              }
              onSendFeeling={handleSendFeeling}
              onTriggerPoorHealthAlert={handleTriggerPoorHealthAlert}
              onAddCustomDoc={handleAddCustomDoc}
              onDeleteCustomDoc={handleDeleteCustomDoc}
              onSaveGeneralSettings={handleSaveGeneralSettings}
              onSaveSosContacts={(sosContacts) =>
                handleSaveSettings({ sosContacts })
              }
              onSaveAdminHardwareConfig={handleSaveAdminHardwareConfig}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          )}

          {activeView === 'sos' && (
            <WebSosEmergencySection
              state={composedState}
              darkMode={darkMode}
              onSaveSettings={handleSaveSettings}
              onTriggerSosDispatch={handleSosDispatch}
            />
          )}
        </main>
      )}

      <WebFooter
        primaryContact={primaryContact}
        onSelectView={handleSelectView}
        onSelectCaregiverTab={handleSelectCaregiverTab}
      />

      {authModalOpen && (
        <WebAuthModal
          darkMode={darkMode}
          authToken={authToken}
          onClose={() => setAuthModalOpen(false)}
          onAuthSuccess={handleAuthSuccess}
        />
      )}

      {sosOpen && composedState && (
        <SosOverlay
          contacts={composedState.sosContacts}
          hardwareAlertMessage={
            hardwareAlert.isAlert ? hardwareAlert.message : null
          }
          onCancel={() => void handleSosCancel()}
          onDispatch={() => void handleSosDispatch()}
        />
      )}

      {activeSmsModalAlert && composedState && (
        <WebFamilySmsAlertModal
          alert={activeSmsModalAlert}
          contacts={composedState.sosContacts}
          darkMode={darkMode}
          onClose={() => setActiveSmsModalAlert(null)}
          onAddContact={handleAddQuickContact}
        />
      )}
    </div>
  );
}
