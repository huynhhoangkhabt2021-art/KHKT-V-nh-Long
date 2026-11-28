import {
  BellRing,
  Check,
  Lightbulb,
  MessageSquareText,
  Radio,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SosOverlay } from './components/SosOverlay';
import { WebActivityHistorySection } from './components/web/WebActivityHistorySection';
import { WebAlertCenterSection } from './components/web/WebAlertCenterSection';
import { WebAuthModal } from './components/web/WebAuthModal';
import { WebDoctorAiSection } from './components/web/WebDoctorAiSection';
import { WebFamilySmsAlertModal } from './components/web/WebFamilySmsAlertModal';
import { WebFooter } from './components/web/WebFooter';
import { WebHeader } from './components/web/WebHeader';
import { WebHealthRecordSection } from './components/web/WebHealthRecordSection';
import { WebHeroSection } from './components/web/WebHeroSection';
import {
  type NewCustomDocPayload,
  WebMedicalDocsSection,
} from './components/web/WebMedicalDocsSection';
import { WebMedicationFourTraysSection } from './components/web/WebMedicationFourTraysSection';
import { WebSensorsAndAutoPurifierSection } from './components/web/WebSensorsAndAutoPurifierSection';
import { WebSettingsSection } from './components/web/WebSettingsSection';
import { WebSosEmergencySection } from './components/web/WebSosEmergencySection';
import type {
  ActivityEventType,
  ActivityHistoryEntry,
  AlertCategory,
  AlertCenterItem,
  AlertStatus,
  AppView,
  AuthUser,
  DataMode,
  DispenseHistoryEntry,
  EmergencyMedicalCard,
  EnvironmentHistoryPoint,
  EnvironmentReading,
  FamilyHealthAlert,
  FanMode,
  FeelingMood,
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
  clearHardwareAlertOnRtdb,
  subscribeRtdbAlerts,
  subscribeRtdbPillBox,
  subscribeRtdbSensors,
  updateHardwareAlertStatusOnRtdb,
  writeFanCommandToRtdb,
  writeHardwareAlertToRtdb,
  writeHistoryLogToRtdb,
  writePillBoxToRtdb,
  writeSensorsToRtdb,
} from './services/firebaseRtdbService';
import {
  ackEsp32Commands,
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
  sendEsp32Telemetry,
  submitFeeling,
  triggerTrayAlarm,
} from './services/smartHealthClient';
import {
  buildSmsHref,
  computeAutoPurifierState,
  createSeedSmartHealthState,
  findDueTrayAlarms,
  formatClockTime,
} from './utils/healthLogic';
import { speakVietnamese, stopSpeaking } from './utils/speech';
import {
  ALERT_CATEGORY_LABELS,
  canPerformAdminAction,
  createInitialSimulationData,
  evaluateEsp32ConnectionStatus,
  formatDateKey,
} from './utils/telemetryModeLogic';

const FONT_STORAGE_KEY = 'smart_healthcare_web_font_size';
const DARK_MODE_KEY = 'smart_healthcare_dark_mode';
const DATA_MODE_KEY = 'smart_healthcare_data_mode';

function playAlertChime() {
  if (typeof window === 'undefined') return;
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
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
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

function triggerBrowserWebNotification(alert: FamilyHealthAlert) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  try {
    if (window.Notification.permission === 'granted') {
      new window.Notification(alert.title, { body: alert.message });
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
  const [activeView, setActiveView] = useState<AppView>('home');
  // Session token kept strictly in React memory (never persisted to localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(DARK_MODE_KEY) === 'true';
  });

  const [dataMode, setDataMode] = useState<DataMode>(() => {
    if (typeof window === 'undefined') return 'REAL';
    return window.localStorage.getItem(DATA_MODE_KEY) === 'SIMULATION'
      ? 'SIMULATION'
      : 'REAL';
  });

  const [sosOpen, setSosOpen] = useState(false);
  const [activeSmsModalAlert, setActiveSmsModalAlert] =
    useState<FamilyHealthAlert | null>(null);

  const [fontSize, setFontSize] = useState<number>(() => {
    if (typeof window === 'undefined') return 16;
    const saved = Number(window.localStorage.getItem(FONT_STORAGE_KEY));
    return saved >= 15 && saved <= 22 ? saved : 16;
  });

  // Base persisted portal state (contacts, docs, medical record, REAL doses)
  const [healthState, setHealthState] = useState<SmartHealthState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Strict REAL mode telemetry/history/alerts
  const [hasLiveSensorData, setHasLiveSensorData] = useState(false);
  const [explicitEsp32Online, setExplicitEsp32Online] = useState<boolean | null>(null);
  const [realFanMode, setRealFanMode] = useState<FanMode>('auto');
  const [realSensorHistory, setRealSensorHistory] = useState<EnvironmentHistoryPoint[]>([]);
  const [realAlerts, setRealAlerts] = useState<AlertCenterItem[]>([]);
  const [realDispenseHistory, setRealDispenseHistory] = useState<DispenseHistoryEntry[]>([]);
  const [realActivityHistory, setRealActivityHistory] = useState<ActivityHistoryEntry[]>([]);
  const [clockTickMs, setClockTickMs] = useState(() => Date.now());

  // Isolated SIMULATION mode workspace
  const [simData, setSimData] = useState(() => createInitialSimulationData());

  const [rtdbError, setRtdbError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>({
    status: 'idle',
    message: 'Chờ đồng bộ Firebase',
    updatedAt: '--:--',
  });
  const [hardwareAlert, setHardwareAlert] = useState<HardwareAlertState>({
    isAlert: false,
    message: '',
  });

  const dosesRef = useRef<MedicationDose[]>([]);
  const rtdbSensorsRef = useRef<{
    environment: EnvironmentReading;
    purifier: SmartHealthState['purifier'];
  } | null>(null);
  const rtdbDosesRef = useRef<MedicationDose[] | null>(null);
  const prevHardwareAlertRef = useRef<boolean>(false);
  const prevOnlineStatusRef = useRef<boolean | null>(null);
  const lastEnvSampleKeyRef = useRef<string>('');

  const appendActivityLog = useCallback(
    (
      targetMode: DataMode,
      params: {
        type: ActivityEventType;
        summary: string;
        details: string;
        severity?: 'info' | 'warning' | 'critical';
        device_id?: string;
        source?: string;
        syncToRtdb?: boolean;
      }
    ) => {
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
        mode: targetMode,
        device_id:
          params.device_id ||
          (targetMode === 'SIMULATION' ? 'sim-esp32-demo' : 'esp32-smart-health-01'),
        source:
          params.source || (targetMode === 'SIMULATION' ? 'simulation' : 'web-portal'),
      };

      if (targetMode === 'SIMULATION') {
        setSimData((prev) => ({
          ...prev,
          activityHistory: [entry, ...prev.activityHistory].slice(0, 60),
        }));
      } else {
        setRealActivityHistory((prev) => [entry, ...prev].slice(0, 60));
        if (params.syncToRtdb) {
          void writeHistoryLogToRtdb({
            type: entry.type,
            summary: entry.summary,
            details: entry.details,
            mode: entry.mode,
            device_id: entry.device_id,
            source: entry.source,
            timestamp: entry.timestamp,
          }).catch(() => undefined);
        }
      }
    },
    []
  );

  const pushCategorizedAlert = useCallback(
    (
      targetMode: DataMode,
      params: {
        category: AlertCategory;
        severity: 'info' | 'warning' | 'critical';
        title: string;
        message: string;
        device_id?: string;
        source?: string;
        dedupeUnresolvedSameTitle?: boolean;
      }
    ) => {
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
        mode: targetMode,
        device_id:
          params.device_id ||
          (targetMode === 'SIMULATION' ? 'sim-esp32-demo' : 'esp32-smart-health-01'),
        source:
          params.source || (targetMode === 'SIMULATION' ? 'simulation' : 'system-monitor'),
      };

      const updater = (prev: AlertCenterItem[]) => {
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
        return [newItem, ...prev].slice(0, 40);
      };

      if (targetMode === 'SIMULATION') {
        setSimData((prev) => ({ ...prev, alerts: updater(prev.alerts) }));
      } else {
        setRealAlerts(updater);
      }

      appendActivityLog(targetMode, {
        type: 'alert',
        summary: `${ALERT_CATEGORY_LABELS[params.category]}: ${params.title}`,
        details: params.message,
        severity: params.severity,
        device_id: newItem.device_id,
        source: newItem.source,
      });
    },
    [appendActivityLog]
  );

  const mergeWithLiveRtdb = useCallback((base: SmartHealthState): SmartHealthState => {
    return {
      ...base,
      ...(rtdbSensorsRef.current
        ? {
            environment: rtdbSensorsRef.current.environment,
            purifier: rtdbSensorsRef.current.purifier,
          }
        : {}),
      ...(rtdbDosesRef.current ? { doses: rtdbDosesRef.current } : {}),
    };
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty('--app-font-size', `${fontSize}px`);
    window.localStorage.setItem(FONT_STORAGE_KEY, String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    window.localStorage.setItem(DARK_MODE_KEY, String(darkMode));
  }, [darkMode]);

  useEffect(() => {
    window.localStorage.setItem(DATA_MODE_KEY, dataMode);
  }, [dataMode]);

  const handleSelectView = useCallback((view: AppView) => {
    setActiveView(view);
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

  // Subscribe to all 3 Firebase Realtime Database branches: sensors, pillBox, alerts
  useEffect(() => {
    const emptyDoseTemplate = createSeedSmartHealthState().doses;

    const handleRtdbErr = (branch: string) => (err: Error) => {
      console.warn(`Firebase RTDB ${branch} listener error:`, err);
      setRtdbError(
        `Chưa đọc được nhánh /${branch} trên Firebase (${err.message}). Vui lòng kiểm tra Rules của Realtime Database.`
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
            setRealFanMode(environment.fanMode);
          }
          setHealthState((prev) =>
            prev
              ? { ...prev, environment, purifier }
              : mergeWithLiveRtdb(createSeedSmartHealthState())
          );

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
              device_id: environment.device_id || 'esp32-smart-health-01',
              source: environment.source,
            };
            setRealSensorHistory((prev) => [...prev, pt].slice(-30));

            appendActivityLog('REAL', {
              type: 'environment',
              summary: `DHT22 ${environment.temperature}°C / ${environment.humidity}% · MQ-135 ${environment.mq135Adc ?? 0} ADC`,
              details: `Quạt: ${purifier.levelLabel}`,
              device_id: pt.device_id,
              source: pt.source,
            });

            if (environment.sensorError) {
              pushCategorizedAlert('REAL', {
                category: 'sensor_error',
                severity: 'critical',
                title: 'Lỗi cảm biến phần cứng ESP32',
                message: environment.sensorError,
                device_id: pt.device_id,
                source: pt.source,
                dedupeUnresolvedSameTitle: true,
              });
            }

            if (
              environment.aqi > 150 ||
              (environment.mq135Adc ?? 0) > 2450 ||
              environment.temperature > 34 ||
              environment.humidity > 85
            ) {
              pushCategorizedAlert('REAL', {
                category: 'env_abnormal',
                severity: 'warning',
                title: 'Môi trường phòng vượt ngưỡng an toàn',
                message: `MQ-135 đạt ${environment.mq135Adc ?? 0} ADC (${environment.aqi} AQI), DHT22: ${environment.temperature}°C / ${environment.humidity}%.`,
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
        if (alert.isAlert && !prevHardwareAlertRef.current) {
          playAlertChime();
          setSosOpen(true);
          pushCategorizedAlert('REAL', {
            category: alert.category || 'manual_sos',
            severity: alert.severity || 'critical',
            title: 'Cảnh báo khẩn cấp từ nhánh /alerts',
            message: alert.message || 'Phát hiện tín hiệu SOS từ phần cứng!',
            device_id: alert.device_id,
            source: alert.source,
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

    return () => {
      unsubSensors();
      unsubPillBox();
      unsubAlerts();
    };
  }, [appendActivityLog, mergeWithLiveRtdb, pushCategorizedAlert]);

  // Evaluate ESP32 Online/Offline & Medication Due Watchdog every 5s
  const realConnection = evaluateEsp32ConnectionStatus({
    mode: 'REAL',
    hasLiveData: hasLiveSensorData,
    receivedAtMs: healthState?.environment.receivedAtMs,
    lastTimestamp:
      healthState?.environment.timestamp || healthState?.environment.updatedAt,
    explicitOnline: explicitEsp32Online,
    nowMs: clockTickMs,
  });

  const activeConnection =
    dataMode === 'SIMULATION'
      ? evaluateEsp32ConnectionStatus({
          mode: 'SIMULATION',
          hasLiveData: true,
          lastTimestamp: simData.environment.updatedAt,
        })
      : realConnection;

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockTickMs(Date.now());
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  // Track ESP32 Online -> Offline transition alert strictly in REAL mode
  useEffect(() => {
    if (dataMode !== 'REAL') return;
    if (prevOnlineStatusRef.current === true && !realConnection.online) {
      pushCategorizedAlert('REAL', {
        category: 'esp32_offline',
        severity: 'critical',
        title: 'Mất kết nối mạch ESP32',
        message: `Không nhận được dữ liệu mới từ ESP32. Cập nhật cuối: ${realConnection.lastUpdatedDisplay}.`,
        dedupeUnresolvedSameTitle: true,
      });
    } else if (prevOnlineStatusRef.current === null && hasLiveSensorData && !realConnection.online) {
      pushCategorizedAlert('REAL', {
        category: 'esp32_offline',
        severity: 'warning',
        title: 'ESP32 hiện đang OFFLINE',
        message: `Dữ liệu cuối trên Firebase ghi nhận lúc ${realConnection.lastUpdatedDisplay}.`,
        dedupeUnresolvedSameTitle: true,
      });
    }
    prevOnlineStatusRef.current = realConnection.online;
  }, [
    dataMode,
    hasLiveSensorData,
    pushCategorizedAlert,
    realConnection.lastUpdatedDisplay,
    realConnection.online,
  ]);

  // Active mode views of environment, purifier, doses, alerts, histories
  const activeEnvironment =
    dataMode === 'SIMULATION'
      ? simData.environment
      : healthState?.environment ?? createSeedSmartHealthState().environment;

  const activePurifier =
    dataMode === 'SIMULATION'
      ? simData.purifier
      : healthState?.purifier ?? createSeedSmartHealthState().purifier;

  const activeDoses =
    dataMode === 'SIMULATION' ? simData.doses : healthState?.doses ?? [];

  dosesRef.current = activeDoses;

  const activeAlerts = dataMode === 'SIMULATION' ? simData.alerts : realAlerts;
  const activeDispenseHistory =
    dataMode === 'SIMULATION' ? simData.dispenseHistory : realDispenseHistory;
  const activeActivityHistory =
    dataMode === 'SIMULATION' ? simData.activityHistory : realActivityHistory;
  const activeSensorHistory =
    dataMode === 'SIMULATION' ? simData.sensorHistory : realSensorHistory;
  const activeFanMode =
    dataMode === 'SIMULATION' ? simData.fanMode : realFanMode;

  const recordDispenseEvent = useCallback(
    (
      targetMode: DataMode,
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
        mode: targetMode,
        device_id:
          targetMode === 'SIMULATION' ? 'sim-esp32-demo' : 'esp32-smart-health-01',
        source: targetMode === 'SIMULATION' ? 'simulation' : 'web-portal',
      };
      if (targetMode === 'SIMULATION') {
        setSimData((prev) => ({
          ...prev,
          dispenseHistory: [entry, ...prev.dispenseHistory].slice(0, 40),
        }));
      } else {
        setRealDispenseHistory((prev) => [entry, ...prev].slice(0, 40));
      }
      appendActivityLog(targetMode, {
        type: 'dispense',
        summary: `Khay ${dose.trayNumber} (${dose.period}) · ${dose.medicineName}`,
        details: detail,
        severity: nextState === 'failed' ? 'critical' : 'info',
        device_id: entry.device_id,
        source: entry.source,
      });
    },
    [appendActivityLog]
  );

  // Trigger tray alarm & push ("Đang phát" -> "Đã phát")
  const handleTriggerAlarm = useCallback(
    async (doseId: string) => {
      if (!canPerformAdminAction(user?.role)) return;
      const nowTime = formatClockTime(new Date());
      const target = dosesRef.current.find((d) => d.id === doseId);
      if (!target || target.taken) return;

      if (dataMode === 'SIMULATION') {
        setSimData((prev) => ({
          ...prev,
          doses: prev.doses.map((d) =>
            d.id === doseId
              ? {
                  ...d,
                  dispenseState: 'dispensed',
                  dispensedAt: nowTime,
                  alarmActive: true,
                  failureReason: undefined,
                }
              : d
          ),
        }));
        recordDispenseEvent(
          'SIMULATION',
          target,
          'dispensed',
          `Đã đẩy khay ${target.trayNumber} lúc ${nowTime} — bật đèn LED & loa chờ xác nhận uống.`
        );
        pushCategorizedAlert('SIMULATION', {
          category: 'med_due',
          severity: 'warning',
          title: `Đến giờ uống thuốc Khay ${target.trayNumber} (${target.period})`,
          message: `${target.medicineName} (${target.quantity || '1 viên'}) đã đẩy khay — chờ xác nhận đã uống.`,
        });
        return;
      }

      const nextLocal: MedicationDose[] = dosesRef.current.map((d) =>
        d.id === doseId
          ? {
              ...d,
              dispenseState: 'dispensed',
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
        'REAL',
        target,
        'dispensed',
        `Đã đẩy khay ${target.trayNumber} lúc ${nowTime} — bật đèn LED & loa chờ xác nhận uống.`
      );
      pushCategorizedAlert('REAL', {
        category: 'med_due',
        severity: 'warning',
        title: `Đến giờ uống thuốc Khay ${target.trayNumber} (${target.period})`,
        message: `${target.medicineName} (${target.quantity || '1 viên'}) đã đẩy khay — chờ xác nhận đã uống.`,
      });
    },
    [dataMode, pushCategorizedAlert, recordDispenseEvent, user?.role]
  );

  // Mark Dispense Failed ("Phát thất bại")
  const handleMarkDispenseFailed = useCallback(
    async (doseId: string, reason = 'Kẹt cơ cấu khay hoặc không phát hiện thuốc') => {
      if (!canPerformAdminAction(user?.role)) return;
      const nowTime = formatClockTime(new Date());
      const target = dosesRef.current.find((d) => d.id === doseId);
      if (!target) return;

      if (dataMode === 'SIMULATION') {
        setSimData((prev) => ({
          ...prev,
          doses: prev.doses.map((d) =>
            d.id === doseId
              ? {
                  ...d,
                  dispenseState: 'failed',
                  alarmActive: false,
                  failureReason: reason,
                }
              : d
          ),
        }));
        recordDispenseEvent('SIMULATION', target, 'failed', reason);
        pushCategorizedAlert('SIMULATION', {
          category: 'med_failed',
          severity: 'critical',
          title: `Cấp phát thuốc thất bại Khay ${target.trayNumber}`,
          message: `${target.medicineName}: ${reason}`,
        });
        return;
      }

      const nextLocal: MedicationDose[] = dosesRef.current.map((d) =>
        d.id === doseId
          ? {
              ...d,
              dispenseState: 'failed',
              alarmActive: false,
              failureReason: reason,
            }
          : d
      );
      rtdbDosesRef.current = nextLocal;
      setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
      await writePillBoxToRtdb(nextLocal).catch(() => undefined);
      recordDispenseEvent('REAL', target, 'failed', reason);
      pushCategorizedAlert('REAL', {
        category: 'med_failed',
        severity: 'critical',
        title: `Cấp phát thuốc thất bại Khay ${target.trayNumber}`,
        message: `${target.medicineName}: ${reason}`,
      });
    },
    [dataMode, pushCategorizedAlert, recordDispenseEvent, user?.role]
  );

  // Confirm Taken ("Đã xác nhận uống" via IR sensor or Caregiver confirmation)
  const handleIrCleared = useCallback(
    async (doseId: string) => {
      stopSpeaking();
      const nowTime = formatClockTime(new Date());
      const target = dosesRef.current.find((d) => d.id === doseId);
      if (!target) return;

      if (dataMode === 'SIMULATION') {
        setSimData((prev) => ({
          ...prev,
          doses: prev.doses.map((d) =>
            d.id === doseId
              ? {
                  ...d,
                  dispenseState: 'confirmed_taken',
                  alarmActive: false,
                  taken: true,
                  takenAt: nowTime,
                  irClearedAt: nowTime,
                }
              : d
          ),
        }));
        recordDispenseEvent(
          'SIMULATION',
          target,
          'confirmed_taken',
          `Đã xác nhận uống thực tế lúc ${nowTime}.`
        );
        return;
      }

      const nextLocal: MedicationDose[] = dosesRef.current.map((d) =>
        d.id === doseId
          ? {
              ...d,
              dispenseState: 'confirmed_taken',
              alarmActive: false,
              taken: true,
              takenAt: nowTime,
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
        'REAL',
        target,
        'confirmed_taken',
        `Đã xác nhận uống thực tế (IR/Chăm sóc) lúc ${nowTime}.`
      );
    },
    [dataMode, recordDispenseEvent]
  );

  const handleIrClearedByTrayNumber = useCallback(
    async (trayNumber: 1 | 2 | 3 | 4) => {
      stopSpeaking();
      const nowTime = formatClockTime(new Date());
      const target = dosesRef.current.find(
        (d) => d.trayNumber === trayNumber && (d.alarmActive || !d.taken)
      );
      if (!target) return;
      await handleIrCleared(target.id);
      if (dataMode === 'REAL') {
        await clearTrayIr({ trayNumber }).catch(() => undefined);
      }
      void nowTime;
    },
    [dataMode, handleIrCleared]
  );

  // Check real-time clock every 5s to auto-push due medication trays (when Admin or Simulation)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nowHHMM = formatClockTime(new Date());
      const dueList = findDueTrayAlarms(dosesRef.current, nowHHMM);
      for (const due of dueList) {
        if (canPerformAdminAction(user?.role)) {
          void handleTriggerAlarm(due.id);
        } else {
          pushCategorizedAlert(dataMode, {
            category: 'med_due',
            severity: 'warning',
            title: `Đến giờ uống thuốc Khay ${due.trayNumber} (${due.period})`,
            message: `${due.medicineName} (${due.quantity || '1 viên'}) — lịch ${due.time}.`,
            dedupeUnresolvedSameTitle: true,
          });
        }
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [dataMode, handleTriggerAlarm, pushCategorizedAlert, user?.role]);

  // Continuous LED + Audio loop until IR obstacle sensor clears alarm
  const activeAlarms = activeDoses.filter((d) => d.alarmActive);
  const activeAlarmKey = activeAlarms.map((d) => d.id).join(',');

  useEffect(() => {
    if (!activeAlarmKey) return;
    const triggerVoice = () => {
      const currentActive = dosesRef.current.filter((d) => d.alarmActive);
      if (currentActive.length === 0) return;
      const first = currentActive[0];
      const noteText = first.preMealNote ? `. Lưu ý: ${first.preMealNote}` : '';
      playAlertChime();
      speakVietnamese(
        `Đã đến giờ uống thuốc khay số ${first.trayNumber}: ${first.medicineName}${noteText}`
      );
    };
    triggerVoice();
    const loopId = window.setInterval(triggerVoice, 5500);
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

  const handleTakeDose = async (doseId: string) => {
    const nowTime = formatClockTime(new Date());
    const target = dosesRef.current.find((d) => d.id === doseId);
    if (!target) return;

    if (dataMode === 'SIMULATION') {
      setSimData((prev) => ({
        ...prev,
        doses: prev.doses.map((d) =>
          d.id === doseId
            ? {
                ...d,
                dispenseState: 'confirmed_taken',
                taken: true,
                takenAt: nowTime,
                alarmActive: false,
              }
            : d
        ),
      }));
      recordDispenseEvent(
        'SIMULATION',
        target,
        'confirmed_taken',
        `Người chăm sóc xác nhận đã uống thuốc lúc ${nowTime}.`
      );
      return;
    }

    const nextLocal: MedicationDose[] = dosesRef.current.map((d) =>
      d.id === doseId
        ? {
            ...d,
            dispenseState: 'confirmed_taken',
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
      'REAL',
      target,
      'confirmed_taken',
      `Đã xác nhận uống thực tế lúc ${nowTime}.`
    );
    if (data.dose) {
      speakVietnamese(
        `Đã xác nhận uống khay số ${data.dose.trayNumber || ''}: ${data.dose.medicineName || 'thuốc'}.`
      );
    }
  };

  const handleResetDoses = async () => {
    if (!canPerformAdminAction(user?.role)) return;
    stopSpeaking();
    if (dataMode === 'SIMULATION') {
      setSimData((prev) => ({
        ...prev,
        doses: prev.doses.map((d) => ({
          ...d,
          dispenseState: 'waiting',
          taken: false,
          takenAt: undefined,
          dispensedAt: undefined,
          failureReason: undefined,
          alarmActive: false,
          irClearedAt: undefined,
        })),
      }));
      return;
    }

    const nextLocal: MedicationDose[] = dosesRef.current.map((d) => ({
      ...d,
      dispenseState: 'waiting',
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
    if (!canPerformAdminAction(user?.role)) return;
    if (dataMode === 'SIMULATION') {
      setSimData((prev) => ({ ...prev, doses }));
      appendActivityLog('SIMULATION', {
        type: 'dispense',
        summary: 'Cập nhật lịch 4 khay thuốc (SIMULATION)',
        details: `Đã lưu ${doses.length} lịch uống thuốc mô phỏng.`,
      });
      return;
    }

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
    const next = await saveHealthSettings({ doses });
    setHealthState(mergeWithLiveRtdb(next));
    appendActivityLog('REAL', {
      type: 'dispense',
      summary: 'Đồng bộ lịch 4 khay thuốc xuống ESP32',
      details: `Admin đã cập nhật ${doses.length} lịch qua Firebase (/pillBox).`,
      syncToRtdb: true,
    });
  };

  const handleChangeFanControl = async (
    nextMode: FanMode,
    nextLevel?: PurifierLevel
  ) => {
    if (!canPerformAdminAction(user?.role)) return;

    const currentEnv = activeEnvironment;
    const computedAuto = computeAutoPurifierState(
      currentEnv.aqi,
      currentEnv.temperature,
      currentEnv.humidity
    );
    const resolvedLevel: PurifierLevel =
      nextMode === 'auto' ? computedAuto.level : nextLevel ?? activePurifier.level;
    const labelMap: Record<PurifierLevel, string> = {
      0: `Đang tắt · Chế độ ${nextMode === 'manual' ? 'Thủ công' : 'Tiết kiệm điện'}`,
      1: `Mức 1 · Công suất nhẹ (${nextMode === 'manual' ? 'Thủ công' : 'Tự động'})`,
      2: `Mức 2 · Công suất trung bình (${nextMode === 'manual' ? 'Thủ công' : 'Tự động'})`,
      3: `Mức 3 · Công suất tối đa (${nextMode === 'manual' ? 'Thủ công' : 'Tự động'})`,
    };
    const nextPurifier: SmartHealthState['purifier'] = {
      on: resolvedLevel > 0,
      autoMode: nextMode === 'auto',
      fanMode: nextMode,
      level: resolvedLevel,
      levelLabel: labelMap[resolvedLevel],
      reason: `Admin chuyển chế độ quạt sang ${nextMode === 'manual' ? 'Thủ công' : 'Tự động'} (Mức ${resolvedLevel}).`,
      powerSavingNote:
        resolvedLevel === 0 ? 'Quạt đang tắt.' : `Đang chạy Mức ${resolvedLevel}/3.`,
    };

    if (dataMode === 'SIMULATION') {
      setSimData((prev) => ({
        ...prev,
        fanMode: nextMode,
        fanLevel: resolvedLevel,
        purifier: nextPurifier,
        environment: {
          ...prev.environment,
          fanMode: nextMode,
          fanLevel: resolvedLevel,
          fanSpeed:
            resolvedLevel === 0
              ? 0
              : resolvedLevel === 1
                ? 35
                : resolvedLevel === 2
                  ? 65
                  : 100,
        },
      }));
      appendActivityLog('SIMULATION', {
        type: 'fan',
        summary: `Đổi quạt sang ${nextMode === 'manual' ? 'Thủ công' : 'Tự động'} · Mức ${resolvedLevel}`,
        details: 'Thực hiện bởi Quản trị viên trong chế độ SIMULATION.',
      });
      return;
    }

    setRealFanMode(nextMode);
    setSyncStatus({
      status: 'syncing',
      message: 'Đang gửi lệnh quạt...',
      updatedAt: formatClockTime(new Date()),
    });
    await writeFanCommandToRtdb({
      device_id: currentEnv.device_id,
      fanMode: nextMode,
      fanLevel: resolvedLevel,
      updatedBy: user?.fullName || 'admin',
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
              fanLevel: resolvedLevel,
            },
          }
        : prev
    );
    appendActivityLog('REAL', {
      type: 'fan',
      summary: `Admin đổi quạt: ${nextMode === 'manual' ? 'Thủ công' : 'Tự động'} · Mức ${resolvedLevel}`,
      details: `Gửi xuống Firebase /commands/fan cho thiết bị ${currentEnv.device_id || 'esp32-smart-health-01'}.`,
      syncToRtdb: true,
    });
  };

  // Isolated SIMULATION air update (never overwrites REAL Firebase unless explicitly calling USB/real API in REAL mode)
  const handleSimulateAirOnly = async (packet: {
    aqi: number;
    mq135Adc: number;
    mq135Ppm: number;
    temperature: number;
    humidity: number;
    fanLevel: PurifierLevel;
    sensorError?: string | null;
  }) => {
    if (dataMode !== 'SIMULATION') return;
    const now = new Date();
    const clock = formatClockTime(now);
    const purifier =
      simData.fanMode === 'manual'
        ? simData.purifier
        : {
            ...computeAutoPurifierState(
              packet.aqi,
              packet.temperature,
              packet.humidity
            ),
            fanMode: 'auto' as FanMode,
          };
    const nextEnv: EnvironmentReading = {
      device_id: 'sim-esp32-demo',
      timestamp: now.toISOString(),
      receivedAtMs: now.getTime(),
      aqi: packet.aqi,
      mq135Adc: packet.mq135Adc,
      mq135Ppm: packet.mq135Ppm,
      hasDustSensor: false,
      temperature: packet.temperature,
      humidity: packet.humidity,
      fanLevel: purifier.level,
      fanMode: simData.fanMode,
      fanSpeed:
        purifier.level === 0
          ? 0
          : purifier.level === 1
            ? 35
            : purifier.level === 2
              ? 65
              : 100,
      sensorError: packet.sensorError ?? null,
      extraSensors: [],
      source: 'simulation',
      updatedAt: clock,
    };
    const nextPt: EnvironmentHistoryPoint = {
      id: `sim-pt-${Date.now()}`,
      timestamp: now.toISOString(),
      timeLabel: clock,
      temperature: packet.temperature,
      humidity: packet.humidity,
      mq135Adc: packet.mq135Adc,
      aqi: packet.aqi,
      fanLevel: purifier.level,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    };

    setSimData((prev) => ({
      ...prev,
      environment: nextEnv,
      purifier,
      sensorHistory: [...prev.sensorHistory, nextPt].slice(-24),
    }));

    appendActivityLog('SIMULATION', {
      type: 'environment',
      summary: `Mô phỏng DHT22 ${packet.temperature}°C / ${packet.humidity}% · MQ-135 ${packet.mq135Adc} ADC`,
      details: `Quạt: ${purifier.levelLabel}`,
    });

    if (packet.sensorError) {
      pushCategorizedAlert('SIMULATION', {
        category: 'sensor_error',
        severity: 'critical',
        title: 'Lỗi cảm biến (Mô phỏng)',
        message: packet.sensorError,
      });
    } else if (packet.aqi > 150 || packet.mq135Adc > 2450) {
      pushCategorizedAlert('SIMULATION', {
        category: 'env_abnormal',
        severity: 'warning',
        title: 'Môi trường ô nhiễm cao (Mô phỏng)',
        message: `MQ-135 mô phỏng đạt ${packet.mq135Adc} ADC (${packet.aqi} AQI) — quạt chuyển Mức ${purifier.level}.`,
      });
    }
  };

  const handleUpdateAlertStatus = (id: string, status: AlertStatus) => {
    const resolvedAt = status === 'resolved' ? formatClockTime(new Date()) : undefined;
    if (dataMode === 'SIMULATION') {
      setSimData((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) =>
          a.id === id ? { ...a, status, ...(resolvedAt ? { resolvedAt } : {}) } : a
        ),
      }));
      return;
    }

    const target = realAlerts.find((a) => a.id === id);
    setRealAlerts((prev) =>
      prev.map((a) =>
        a.id === id ? { ...a, status, ...(resolvedAt ? { resolvedAt } : {}) } : a
      )
    );
    if (target?.category === 'manual_sos') {
      void updateHardwareAlertStatusOnRtdb(status).catch(() => undefined);
    }
  };

  const handleTriggerTestAlert = (category: AlertCategory) => {
    if (dataMode !== 'SIMULATION') return;
    const samples: Record<
      AlertCategory,
      { severity: 'info' | 'warning' | 'critical'; title: string; message: string }
    > = {
      med_due: {
        severity: 'warning',
        title: 'Đến giờ uống thuốc Khay 3 (Chiều)',
        message: '[MÔ PHỎNG] Đến giờ 17:30 — chờ đẩy khay & xác nhận uống.',
      },
      med_failed: {
        severity: 'critical',
        title: 'Cấp phát thuốc thất bại Khay 2',
        message: '[MÔ PHỎNG] Servo kẹt hoặc cảm biến không thấy thuốc rơi.',
      },
      env_abnormal: {
        severity: 'warning',
        title: 'Nhiệt độ / MQ-135 bất thường',
        message: '[MÔ PHỎNG] Nhiệt độ 34.5°C, MQ-135 đạt 2680 ADC.',
      },
      esp32_offline: {
        severity: 'critical',
        title: 'ESP32 mất kết nối quá 45 giây',
        message: '[MÔ PHỎNG] Mô phỏng cảnh báo mất kết nối phần cứng.',
      },
      sensor_error: {
        severity: 'critical',
        title: 'Lỗi đọc cảm biến DHT22',
        message: '[MÔ PHỎNG] DHT22 trả về NaN — kiểm tra dây tín hiệu GPIO 4.',
      },
      manual_sos: {
        severity: 'critical',
        title: 'Kích hoạt SOS thủ công',
        message: '[MÔ PHỎNG] Người cao tuổi bấm nút SOS khẩn cấp.',
      },
    };
    const s = samples[category];
    pushCategorizedAlert('SIMULATION', {
      category,
      severity: s.severity,
      title: s.title,
      message: s.message,
    });
  };

  const handleSendFeeling = async (
    mood: FeelingMood | 'Ghi chú',
    note?: string
  ) => {
    const data = await submitFeeling(mood, note);
    setHealthState(mergeWithLiveRtdb(data.state));
    if (data.alert) {
      playAlertChime();
      triggerBrowserWebNotification(data.alert);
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
      triggerBrowserWebNotification(data.alert);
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
  }) => {
    if (payload.doses) {
      await handleSaveDoses(payload.doses);
      const rest = { ...payload };
      delete rest.doses;
      if (Object.keys(rest).length === 0) return;
      const next = await saveHealthSettings(rest);
      setHealthState(mergeWithLiveRtdb(next));
      return;
    }
    const next = await saveHealthSettings(payload);
    setHealthState(mergeWithLiveRtdb(next));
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

  const handleSendEsp32Packet = async (packet: {
    mq135Aqi: number;
    mq135Adc?: number;
    mq135Ppm: number;
    temperature: number;
    humidity: number;
    fanSpeed?: number;
    source?: 'esp32-http' | 'esp32-serial' | 'firebase-rtdb';
  }) => {
    if (dataMode === 'SIMULATION') {
      const adc =
        packet.mq135Adc ??
        Math.min(4095, Math.round((packet.mq135Aqi / 220) * 3200 + 300));
      const lv: PurifierLevel =
        packet.mq135Aqi > 150
          ? 3
          : packet.mq135Aqi > 100
            ? 2
            : packet.mq135Aqi > 50
              ? 1
              : 0;
      await handleSimulateAirOnly({
        aqi: packet.mq135Aqi,
        mq135Adc: adc,
        mq135Ppm: packet.mq135Ppm,
        temperature: packet.temperature,
        humidity: packet.humidity,
        fanLevel: lv,
      });
      return;
    }

    await writeSensorsToRtdb({
      aqi: packet.mq135Aqi,
      mq135Adc: packet.mq135Adc,
      mq135Ppm: packet.mq135Ppm,
      temperature: packet.temperature,
      humidity: packet.humidity,
      fanSpeed: packet.fanSpeed,
      hasDustSensor: false,
      source: packet.source || 'esp32-http',
    }).catch((err) => {
      setRtdbError(
        `Không ghi được cảm biến lên Firebase (/sensors): ${err instanceof Error ? err.message : String(err)}`
      );
    });
    const next = await sendEsp32Telemetry({
      mq135Aqi: packet.mq135Aqi,
      mq135Ppm: packet.mq135Ppm,
      temperature: packet.temperature,
      humidity: packet.humidity,
      source: packet.source === 'esp32-serial' ? 'esp32-serial' : 'esp32-http',
    });
    setHealthState(mergeWithLiveRtdb(next));
  };

  const handleAckCommands = async () => {
    const next = await ackEsp32Commands();
    setHealthState(mergeWithLiveRtdb(next));
  };

  const handleSosCancel = async () => {
    setSosOpen(false);
    setHardwareAlert((prev) => ({ ...prev, isAlert: false }));
    prevHardwareAlertRef.current = false;
    if (dataMode === 'REAL') {
      void clearHardwareAlertOnRtdb().catch(() => undefined);
    }
    const data = await postSosEvent({ status: 'cancelled' });
    setHealthState(mergeWithLiveRtdb(data.state));
  };

  const handleSosDispatch = useCallback(
    async (opts?: { contactName?: string; sentCount?: number }) => {
      const msg = opts?.contactName
        ? `Kích hoạt SOS khẩn cấp tới ${opts.contactName}`
        : 'Người cao tuổi kích hoạt SOS khẩn cấp trên ứng dụng web!';
      if (dataMode === 'REAL') {
        void writeHardwareAlertToRtdb({
          isAlert: true,
          message: msg,
          category: 'manual_sos',
          severity: 'critical',
          source: 'web-sos',
        }).catch(() => undefined);
      }
      pushCategorizedAlert(dataMode, {
        category: 'manual_sos',
        severity: 'critical',
        title: 'SOS Thủ công đã kích hoạt',
        message: msg,
      });
      const data = await postSosEvent({
        status: 'dispatched',
        contactName: opts?.contactName,
        sentCount: opts?.sentCount,
      });
      setHealthState(mergeWithLiveRtdb(data.state));
      if (data.alert) {
        triggerBrowserWebNotification(data.alert);
      }
    },
    [dataMode, mergeWithLiveRtdb, pushCategorizedAlert]
  );

  const primaryContact = healthState?.sosContacts[0];
  const pendingCount = activeDoses.filter((d) => !d.taken).length;
  const newAlertCount = activeAlerts.filter((a) => a.status === 'new').length;

  const unackedAlert =
    healthState?.familyAlerts?.find((a) => !a.acknowledged) ?? null;
  const contactPhones =
    healthState?.sosContacts.map((c) => c.phone).filter(Boolean) ?? [];

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors ${
        darkMode ? 'bg-slate-950 text-white' : 'bg-[#F7F7F2] text-[#0F172A]'
      }`}
    >
      <WebHeader
        activeView={activeView}
        onSelectView={handleSelectView}
        user={user}
        primaryContact={primaryContact}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        dataMode={dataMode}
        onChangeDataMode={(mode) => {
          stopSpeaking();
          setDataMode(mode);
        }}
        esp32StatusLabel={activeConnection.statusLabel}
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

      {/* Real-time Hardware SOS Alert Banner from Firebase RTDB /alerts */}
      {dataMode === 'REAL' && hardwareAlert.isAlert && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-[#991B1B] border-b-2 border-[#FCA5A5] text-white px-4 sm:px-6 py-3.5 print:hidden"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-[0.96rem]">
              <BellRing
                className="w-5 h-5 text-amber-300 animate-pulse shrink-0 mt-0.5 sm:mt-0"
                aria-hidden="true"
              />
              <div>
                <span className="font-extrabold uppercase">
                  CẢNH BÁO SOS TỪ PHẦN CỨNG (/alerts):{' '}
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
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white text-[#991B1B] font-extrabold text-[0.86rem]"
              >
                Mở màn hình SOS
              </button>
              <button
                type="button"
                onClick={() => void handleSosCancel()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-[0.86rem] flex items-center gap-1"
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
                className="w-5 h-5 text-[#DC2626] animate-pulse shrink-0 mt-0.5 sm:mt-0"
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
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-extrabold text-[0.86rem] flex items-center gap-1.5"
              >
                <MessageSquareText className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Gửi SMS người thân ngay</span>
              </a>
              <button
                type="button"
                onClick={() => setActiveSmsModalAlert(unackedAlert)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-red-300 text-[#991B1B] font-bold text-[0.86rem]"
              >
                Xem chi tiết &amp; Thêm số SMS
              </button>
              <button
                type="button"
                onClick={() => void handleAckAlert(unackedAlert.id)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-[0.86rem] flex items-center gap-1"
              >
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Đã xem</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Active Tray Alarm Banner (LED + Continuous Audio until IR cleared) */}
      {activeAlarms.length > 0 && (
        <div
          role="alert"
          className="bg-[#FEF3C7] border-b-2 border-[#D97706] text-[#92400E] px-4 sm:px-6 py-3 print:hidden"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 font-extrabold text-[0.95rem]">
              <Lightbulb
                className="w-5 h-5 text-[#DC2626] animate-pulse shrink-0"
                aria-hidden="true"
              />
              <Volume2 className="w-5 h-5 text-[#D97706] shrink-0" aria-hidden="true" />
              <span>
                [{dataMode}] Khay {activeAlarms[0].trayNumber} đã đẩy ra ({activeAlarms[0].medicineName}) — chờ cảm biến hồng ngoại / người chăm sóc xác nhận đã uống
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeView !== 'trays' && (
                <button
                  type="button"
                  onClick={() => handleSelectView('trays')}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-[#92400E] font-bold text-[0.86rem]"
                >
                  Xem 4 Khay Thuốc
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleIrCleared(activeAlarms[0].id)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-extrabold text-[0.86rem] flex items-center gap-1.5"
              >
                <Radio className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Xác nhận đã uống thuốc</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {!healthState ? (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-16">
          <div
            className={`rounded-[24px] p-10 text-center border shadow-sm ${
              darkMode
                ? 'bg-slate-900 border-slate-700 text-teal-300'
                : 'bg-white border-slate-200 text-[#0D9488]'
            }`}
          >
            <p className="text-[1.15rem] font-bold">
              {loadError || 'Đang khởi tạo hệ thống Smart Healthcare...'}
            </p>
          </div>
        </main>
      ) : (
        <main className="flex-1">
          {activeView === 'home' && (
            <WebHeroSection
              darkMode={darkMode}
              pendingCount={pendingCount}
              dataMode={dataMode}
              isEsp32Online={activeConnection.online}
              esp32StatusLabel={activeConnection.statusLabel}
              esp32LastUpdatedDisplay={activeConnection.lastUpdatedDisplay}
              esp32Reason={activeConnection.reason}
              environment={activeEnvironment}
              purifier={activePurifier}
              doses={activeDoses}
              alerts={activeAlerts}
              onSelectView={handleSelectView}
            />
          )}

          {activeView === 'sensors' && (
            <WebSensorsAndAutoPurifierSection
              state={{
                ...healthState,
                environment: activeEnvironment,
                purifier: activePurifier,
              }}
              darkMode={darkMode}
              dataMode={dataMode}
              isEsp32Online={activeConnection.online}
              esp32StatusLabel={activeConnection.statusLabel}
              esp32LastUpdatedDisplay={activeConnection.lastUpdatedDisplay}
              esp32Reason={activeConnection.reason}
              sensorHistory={activeSensorHistory}
              fanMode={activeFanMode}
              userRole={user?.role}
              rtdbError={dataMode === 'REAL' ? rtdbError : null}
              onChangeFanControl={handleChangeFanControl}
              onSimulateAir={handleSimulateAirOnly}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          )}

          {activeView === 'trays' && (
            <WebMedicationFourTraysSection
              state={{
                ...healthState,
                doses: activeDoses,
              }}
              darkMode={darkMode}
              dataMode={dataMode}
              userRole={user?.role}
              dispenseHistory={activeDispenseHistory}
              onTakeDose={handleTakeDose}
              onTriggerAlarm={handleTriggerAlarm}
              onMarkDispenseFailed={handleMarkDispenseFailed}
              onIrCleared={handleIrCleared}
              onSaveDoses={handleSaveDoses}
              onResetDoses={handleResetDoses}
              onOpenSettings={() => handleSelectView('settings')}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          )}

          {activeView === 'alerts' && (
            <WebAlertCenterSection
              darkMode={darkMode}
              dataMode={dataMode}
              alerts={activeAlerts}
              userRole={user?.role}
              onUpdateAlertStatus={handleUpdateAlertStatus}
              onTriggerTestAlert={handleTriggerTestAlert}
            />
          )}

          {activeView === 'history' && (
            <WebActivityHistorySection
              darkMode={darkMode}
              dataMode={dataMode}
              entries={activeActivityHistory}
            />
          )}

          {activeView === 'health-record' && (
            <WebHealthRecordSection
              state={healthState}
              darkMode={darkMode}
              onSaveMedicalRecord={(medicalRecord) =>
                handleSaveSettings({ medicalRecord })
              }
              onSendFeeling={handleSendFeeling}
              onTriggerPoorHealthAlert={handleTriggerPoorHealthAlert}
            />
          )}

          {activeView === 'sos' && (
            <WebSosEmergencySection
              state={healthState}
              darkMode={darkMode}
              onSaveSettings={handleSaveSettings}
              onTriggerSosDispatch={handleSosDispatch}
            />
          )}

          {activeView === 'doctor-ai' && (
            <WebDoctorAiSection
              darkMode={darkMode}
              dataMode={dataMode}
              isEsp32Online={activeConnection.online}
              environment={activeEnvironment}
              purifier={activePurifier}
              doses={activeDoses}
            />
          )}

          {activeView === 'docs' && (
            <WebMedicalDocsSection
              darkMode={darkMode}
              customDocs={healthState.customDocs ?? []}
              onAddCustomDoc={handleAddCustomDoc}
              onDeleteCustomDoc={handleDeleteCustomDoc}
            />
          )}

          {activeView === 'settings' && (
            <WebSettingsSection
              state={healthState}
              darkMode={darkMode}
              dataMode={dataMode}
              userRole={user?.role}
              onToggleDarkMode={() => setDarkMode((prev) => !prev)}
              fontSize={fontSize}
              onChangeFontSize={setFontSize}
              onSendEsp32Packet={handleSendEsp32Packet}
              onIrClearedByTrayNumber={handleIrClearedByTrayNumber}
              onAckCommands={handleAckCommands}
            />
          )}
        </main>
      )}

      <WebFooter primaryContact={primaryContact} onSelectView={handleSelectView} />

      {authModalOpen && (
        <WebAuthModal
          darkMode={darkMode}
          authToken={authToken}
          onClose={() => setAuthModalOpen(false)}
          onAuthSuccess={handleAuthSuccess}
        />
      )}

      {sosOpen && healthState && (
        <SosOverlay
          contacts={healthState.sosContacts}
          hardwareAlertMessage={
            dataMode === 'REAL' && hardwareAlert.isAlert ? hardwareAlert.message : null
          }
          onCancel={() => void handleSosCancel()}
          onDispatch={() => void handleSosDispatch()}
        />
      )}

      {activeSmsModalAlert && healthState && (
        <WebFamilySmsAlertModal
          alert={activeSmsModalAlert}
          contacts={healthState.sosContacts}
          darkMode={darkMode}
          onClose={() => setActiveSmsModalAlert(null)}
          onAddContact={handleAddQuickContact}
        />
      )}
    </div>
  );
}
