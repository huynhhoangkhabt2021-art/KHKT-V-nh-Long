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
  AppView,
  AuthUser,
  EmergencyMedicalCard,
  EnvironmentReading,
  FamilyHealthAlert,
  FeelingMood,
  HardwareAlertState,
  MedicalRecordProfile,
  MedicationDose,
  SmartHealthState,
  SosContact,
} from './types/health';
import {
  clearHardwareAlertOnRtdb,
  subscribeRtdbAlerts,
  subscribeRtdbPillBox,
  subscribeRtdbSensors,
  writeHardwareAlertToRtdb,
  writePillBoxToRtdb,
  writeSensorsToRtdb,
} from './services/firebaseRtdbService';
import {
  ackEsp32Commands,
  acknowledgeAlert,
  addCustomDocItem,
  clearTrayIr,
  deleteCustomDocItem,
  fetchCurrentUser,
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
  createSeedSmartHealthState,
  findDueTrayAlarms,
  formatClockTime,
} from './utils/healthLogic';
import { speakVietnamese, stopSpeaking } from './utils/speech';

const FONT_STORAGE_KEY = 'smart_healthcare_web_font_size';
const AUTH_TOKEN_KEY = 'smart_healthcare_auth_token';
const DARK_MODE_KEY = 'smart_healthcare_dark_mode';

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
    // Ignore autoplay restriction errors in headless browsers
  }
}

function triggerBrowserWebNotification(alert: FamilyHealthAlert) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  try {
    if (window.Notification.permission === 'granted') {
      new window.Notification(alert.title, { body: alert.message });
    }
  } catch {
    // Ignore browser notification restrictions
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('home');
  const [authToken, setAuthToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  });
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

  const [healthState, setHealthState] = useState<SmartHealthState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLiveSensorData, setHasLiveSensorData] = useState(false);
  const [rtdbError, setRtdbError] = useState<string | null>(null);
  const [hardwareAlert, setHardwareAlert] = useState<HardwareAlertState>({
    isAlert: false,
    message: '',
  });
  const dosesRef = useRef<MedicationDose[]>([]);
  dosesRef.current = healthState?.doses ?? [];

  const rtdbSensorsRef = useRef<{
    environment: EnvironmentReading;
    purifier: SmartHealthState['purifier'];
  } | null>(null);
  const rtdbDosesRef = useRef<MedicationDose[] | null>(null);
  const prevHardwareAlertRef = useRef<boolean>(false);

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
    window.localStorage.setItem(DARK_MODE_KEY, String(darkMode));
  }, [darkMode]);

  const handleSelectView = useCallback((view: AppView) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  // Load base profile/docs state & silently restore session if token exists
  useEffect(() => {
    let active = true;
    const initApp = async () => {
      await fetchState();
      if (!authToken) return;
      try {
        const result = await fetchCurrentUser(authToken);
        if (!result) {
          window.localStorage.removeItem(AUTH_TOKEN_KEY);
          if (active) {
            setAuthToken(null);
            setUser(null);
          }
          return;
        }
        if (active) {
          setUser(result.user);
          if (result.state) setHealthState(mergeWithLiveRtdb(result.state));
        }
      } catch {
        // Keep public portal usable even if auth check fails
      }
    };
    void initApp();
    return () => {
      active = false;
    };
  }, [authToken, fetchState, mergeWithLiveRtdb]);

  // Subscribe to all 3 Firebase Realtime Database branches: sensors, pillBox, alerts
  useEffect(() => {
    const emptyDoseTemplate = createSeedSmartHealthState().doses;

    const handleRtdbErr = (branch: string) => (err: Error) => {
      console.warn(`Firebase RTDB ${branch} listener error:`, err);
      setRtdbError(
        `Chưa đọc được nhánh /${branch} trên Firebase (${err.message}). Vui lòng kiểm tra Rules của Realtime Database.`
      );
    };

    const unsubSensors = subscribeRtdbSensors(
      ({ environment, purifier, hasLiveData }) => {
        setRtdbError(null);
        setHasLiveSensorData(hasLiveData);
        if (hasLiveData) {
          rtdbSensorsRef.current = { environment, purifier };
          setHealthState((prev) =>
            prev
              ? { ...prev, environment, purifier }
              : mergeWithLiveRtdb(createSeedSmartHealthState())
          );
        }
      },
      handleRtdbErr('sensors')
    );

    const unsubPillBox = subscribeRtdbPillBox(
      emptyDoseTemplate,
      ({ doses, hasLiveData }) => {
        setRtdbError(null);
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
          speakVietnamese(
            alert.message
              ? `Cảnh báo khẩn cấp từ thiết bị: ${alert.message}`
              : 'Phát hiện tín hiệu cảnh báo khẩn cấp SOS từ thiết bị!'
          );
          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            window.Notification.permission === 'granted'
          ) {
            try {
              new window.Notification('KHẨN CẤP SOS TỪ THIẾT BỊ', {
                body: alert.message || 'Phát hiện tín hiệu SOS từ phần cứng!',
              });
            } catch {
              // Ignore notification restrictions
            }
          }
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
  }, [mergeWithLiveRtdb]);

  const handleTriggerAlarm = useCallback(async (doseId: string) => {
    const nextLocal = dosesRef.current.map((d) =>
      d.id === doseId ? { ...d, alarmActive: true } : d
    );
    rtdbDosesRef.current = nextLocal;
    setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
    void writePillBoxToRtdb(nextLocal).catch(() => undefined);
    const next = await triggerTrayAlarm(doseId);
    setHealthState((prev) => ({
      ...next,
      ...(rtdbSensorsRef.current ?? {}),
      doses: nextLocal,
      ...(prev ? {} : {}),
    }));
  }, []);

  const handleIrCleared = useCallback(async (doseId: string) => {
    stopSpeaking();
    const nowTime = formatClockTime(new Date());
    const nextLocal = dosesRef.current.map((d) =>
      d.id === doseId
        ? { ...d, alarmActive: false, taken: true, takenAt: nowTime, irClearedAt: nowTime }
        : d
    );
    rtdbDosesRef.current = nextLocal;
    setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
    void writePillBoxToRtdb(nextLocal).catch(() => undefined);
    const next = await clearTrayIr({ doseId });
    setHealthState({
      ...next,
      ...(rtdbSensorsRef.current ?? {}),
      doses: nextLocal,
    });
  }, []);

  const handleIrClearedByTrayNumber = useCallback(
    async (trayNumber: 1 | 2 | 3 | 4) => {
      stopSpeaking();
      const nowTime = formatClockTime(new Date());
      let cleared = false;
      const nextLocal = dosesRef.current.map((d) => {
        if (!cleared && d.trayNumber === trayNumber && (d.alarmActive || !d.taken)) {
          cleared = true;
          return {
            ...d,
            alarmActive: false,
            taken: true,
            takenAt: nowTime,
            irClearedAt: nowTime,
          };
        }
        return d;
      });
      rtdbDosesRef.current = nextLocal;
      setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
      void writePillBoxToRtdb(nextLocal).catch(() => undefined);
      const next = await clearTrayIr({ trayNumber });
      setHealthState({
        ...next,
        ...(rtdbSensorsRef.current ?? {}),
        doses: nextLocal,
      });
    },
    []
  );

  // Check real-time clock every 5s to auto-push due medication trays
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nowHHMM = formatClockTime(new Date());
      const dueList = findDueTrayAlarms(dosesRef.current, nowHHMM);
      for (const due of dueList) {
        void handleTriggerAlarm(due.id);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [handleTriggerAlarm]);

  // Continuous LED + Audio loop ("Đã đến giờ uống thuốc") until IR obstacle sensor clears alarm
  const activeAlarms = healthState?.doses.filter((d) => d.alarmActive) ?? [];
  const activeAlarmKey = activeAlarms.map((d) => d.id).join(',');

  useEffect(() => {
    if (!activeAlarmKey) {
      return;
    }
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
    window.localStorage.setItem(AUTH_TOKEN_KEY, payload.token);
    setAuthToken(payload.token);
    setUser(payload.user);
    setHealthState(payload.state);
    setAuthModalOpen(false);
  };

  const handleLogout = async () => {
    stopSpeaking();
    await logoutSession(authToken).catch(() => undefined);
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    setAuthToken(null);
    setUser(null);
  };

  const handleTakeDose = async (doseId: string) => {
    const nowTime = formatClockTime(new Date());
    const nextLocal = dosesRef.current.map((d) =>
      d.id === doseId
        ? { ...d, taken: true, takenAt: nowTime, alarmActive: false }
        : d
    );
    rtdbDosesRef.current = nextLocal;
    setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
    void writePillBoxToRtdb(nextLocal).catch(() => undefined);

    const data = await openTrayDose(doseId);
    setHealthState({
      ...data.state,
      ...(rtdbSensorsRef.current ?? {}),
      doses: nextLocal,
    });
    if (data.dose) {
      speakVietnamese(
        `Đã mở khay số ${data.dose.trayNumber || ''} và ghi nhận uống ${data.dose.medicineName || 'thuốc'}.`
      );
    }
  };

  const handleResetDoses = async () => {
    stopSpeaking();
    const nextLocal = dosesRef.current.map((d) => ({
      ...d,
      taken: false,
      takenAt: undefined,
      alarmActive: false,
      irClearedAt: undefined,
    }));
    rtdbDosesRef.current = nextLocal;
    setHealthState((prev) => (prev ? { ...prev, doses: nextLocal } : prev));
    void writePillBoxToRtdb(nextLocal).catch(() => undefined);

    const next = await resetAllTrays();
    setHealthState({
      ...next,
      ...(rtdbSensorsRef.current ?? {}),
      doses: nextLocal,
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
      rtdbDosesRef.current = payload.doses;
      setHealthState((prev) =>
        prev ? { ...prev, doses: payload.doses! } : prev
      );
      await writePillBoxToRtdb(payload.doses).catch((err) => {
        setRtdbError(
          `Không ghi được lịch 4 khay lên Firebase (/pillBox): ${err instanceof Error ? err.message : String(err)}`
        );
      });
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
    pm25?: number;
    mq135Aqi: number;
    mq135Ppm: number;
    temperature: number;
    humidity: number;
    fanSpeed?: number;
    source?: 'esp32-http' | 'esp32-serial' | 'firebase-rtdb';
  }) => {
    const pm25 = packet.pm25 ?? Number((packet.mq135Aqi * 0.42).toFixed(1));
    await writeSensorsToRtdb({
      pm25,
      aqi: packet.mq135Aqi,
      temperature: packet.temperature,
      humidity: packet.humidity,
      fanSpeed: packet.fanSpeed,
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
    void clearHardwareAlertOnRtdb().catch(() => undefined);
    const data = await postSosEvent({ status: 'cancelled' });
    setHealthState(mergeWithLiveRtdb(data.state));
  };

  const handleSosDispatch = useCallback(
    async (opts?: { contactName?: string; sentCount?: number }) => {
      void writeHardwareAlertToRtdb({
        isAlert: true,
        message: opts?.contactName
          ? `Kích hoạt SOS khẩn cấp tới ${opts.contactName}`
          : 'Người cao tuổi kích hoạt SOS khẩn cấp trên ứng dụng web!',
        source: 'web-sos',
      }).catch(() => undefined);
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
    [mergeWithLiveRtdb]
  );

  const primaryContact = healthState?.sosContacts[0];
  const pendingCount = healthState
    ? healthState.doses.filter((d) => !d.taken).length
    : 0;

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
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={() => void handleLogout()}
        onOpenSos={() => {
          stopSpeaking();
          setSosOpen(true);
        }}
      />

      {/* Real-time Hardware SOS Alert Banner from Firebase RTDB /alerts */}
      {hardwareAlert.isAlert && (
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
                Đèn LED sáng &amp; Đang phát &ldquo;Đã đến giờ uống thuốc&rdquo; (Khay{' '}
                {activeAlarms[0].trayNumber}: {activeAlarms[0].medicineName})
                {activeAlarms[0].preMealNote
                  ? ` · Lưu ý: ${activeAlarms[0].preMealNote}`
                  : ''}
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
                <span>Cảm biến hồng ngoại: Đã lấy thuốc</span>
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
              onSelectView={handleSelectView}
            />
          )}

          {activeView === 'sensors' && (
            <WebSensorsAndAutoPurifierSection
              state={healthState}
              darkMode={darkMode}
              hasLiveSensorData={hasLiveSensorData}
              rtdbError={rtdbError}
              onSimulateAir={(packet) =>
                handleSendEsp32Packet({
                  ...packet,
                  mq135Aqi: packet.aqi,
                  source: 'firebase-rtdb',
                })
              }
            />
          )}

          {activeView === 'trays' && (
            <WebMedicationFourTraysSection
              state={healthState}
              darkMode={darkMode}
              onTakeDose={handleTakeDose}
              onTriggerAlarm={handleTriggerAlarm}
              onIrCleared={handleIrCleared}
              onSaveDoses={(doses) => handleSaveSettings({ doses })}
              onResetDoses={handleResetDoses}
              onOpenSettings={() => handleSelectView('settings')}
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

          {activeView === 'doctor-ai' && <WebDoctorAiSection darkMode={darkMode} />}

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
          onClose={() => setAuthModalOpen(false)}
          onAuthSuccess={handleAuthSuccess}
        />
      )}

      {sosOpen && healthState && (
        <SosOverlay
          contacts={healthState.sosContacts}
          hardwareAlertMessage={hardwareAlert.isAlert ? hardwareAlert.message : null}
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
