import type {
  ActivityEventType,
  ActivityHistoryEntry,
  AlertCategory,
  AlertCenterItem,
  AutoPurifierStatus,
  DataMode,
  DispenseHistoryEntry,
  EnvironmentHistoryPoint,
  EnvironmentReading,
  FanMode,
  HealthTone,
  MedicationDispenseState,
  MedicationDose,
  PurifierLevel,
  UserRole,
} from '../types/health';
import { formatClockTime } from './healthLogic';

export const ESP32_OFFLINE_THRESHOLD_MS = 45_000;

export const ALERT_CATEGORY_LABELS: Record<AlertCategory, string> = {
  med_due: 'Đến giờ uống thuốc',
  med_failed: 'Cấp phát thuốc thất bại',
  env_abnormal: 'Môi trường bất thường',
  esp32_offline: 'ESP32 mất kết nối',
  sensor_error: 'Lỗi cảm biến',
  manual_sos: 'SOS thủ công',
};

export const DISPENSE_STATE_LABELS: Record<MedicationDispenseState, string> = {
  waiting: 'Chờ',
  due: 'Đến giờ',
  dispensing: 'Đang phát',
  dispensed: 'Đã phát (Chờ uống)',
  failed: 'Phát thất bại',
  confirmed_taken: 'Đã xác nhận uống',
};

export function formatDateKey(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatIsoOrClock(ts?: string | number | null): string {
  if (ts === undefined || ts === null || ts === '') return 'Chưa ghi nhận';
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return new Date(ts).toLocaleString('vi-VN');
  }
  const str = String(ts).trim();
  if (/^\d{10,13}$/.test(str)) {
    const num = str.length === 10 ? Number(str) * 1000 : Number(str);
    return new Date(num).toLocaleString('vi-VN');
  }
  const parsed = Date.parse(str);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toLocaleString('vi-VN');
  }
  return str;
}

export function parseTimestampToEpochMs(ts: unknown): number | null {
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts < 1e12 ? ts * 1000 : ts;
  }
  if (typeof ts === 'string') {
    const trimmed = ts.trim();
    if (!trimmed) return null;
    if (/^\d{10,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      return trimmed.length === 10 ? n * 1000 : n;
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return null;
}

export function evaluateEsp32ConnectionStatus(params: {
  mode: DataMode;
  hasLiveData: boolean;
  receivedAtMs?: number | null;
  lastTimestamp?: string | null;
  explicitOnline?: boolean | null;
  nowMs?: number;
  thresholdMs?: number;
}): {
  online: boolean;
  statusLabel: 'ONLINE' | 'OFFLINE';
  lastUpdatedDisplay: string;
  reason: string;
} {
  if (params.mode === 'SIMULATION') {
    return {
      online: true,
      statusLabel: 'ONLINE',
      lastUpdatedDisplay: params.lastTimestamp || formatClockTime(new Date()),
      reason: 'Đang chạy dữ liệu mô phỏng (SIMULATION) — không kết nối phần cứng thật.',
    };
  }

  const now = params.nowMs ?? Date.now();
  const threshold = params.thresholdMs ?? ESP32_OFFLINE_THRESHOLD_MS;
  const lastDisplay = params.lastTimestamp
    ? formatIsoOrClock(params.lastTimestamp)
    : params.receivedAtMs
      ? new Date(params.receivedAtMs).toLocaleString('vi-VN')
      : 'Chưa nhận dữ liệu';

  if (!params.hasLiveData) {
    return {
      online: false,
      statusLabel: 'OFFLINE',
      lastUpdatedDisplay: 'Chưa nhận gói tin từ ESP32',
      reason: 'Chưa nhận được gói dữ liệu thực tế có device_id từ ESP32 qua Firebase.',
    };
  }

  if (params.explicitOnline === false) {
    return {
      online: false,
      statusLabel: 'OFFLINE',
      lastUpdatedDisplay: lastDisplay,
      reason: 'ESP32 đã ngắt kết nối hoặc vừa báo trạng thái OFFLINE.',
    };
  }

  if (!params.receivedAtMs || now - params.receivedAtMs > threshold) {
    return {
      online: false,
      statusLabel: 'OFFLINE',
      lastUpdatedDisplay: lastDisplay,
      reason: `Mất kết nối quá ${Math.round(threshold / 1000)} giây — ẩn chỉ số cũ để tránh nhầm dữ liệu trực tiếp.`,
    };
  }

  return {
    online: true,
    statusLabel: 'ONLINE',
    lastUpdatedDisplay: lastDisplay,
    reason: 'Đang nhận tín hiệu thời gian thực từ ESP32 qua Firebase.',
  };
}

export function resolveEffectiveDispenseState(
  dose: MedicationDose
): MedicationDispenseState {
  if (dose.taken || dose.dispenseState === 'confirmed_taken') {
    return 'confirmed_taken';
  }
  if (dose.dispenseState) {
    return dose.dispenseState;
  }
  if (dose.alarmActive) {
    return 'dispensed';
  }
  return 'waiting';
}

export function getDispenseStateMeta(dose: MedicationDose): {
  state: MedicationDispenseState;
  label: string;
  tone: 'neutral' | 'amber' | 'blue' | 'teal' | 'red' | 'green';
  description: string;
} {
  const state = resolveEffectiveDispenseState(dose);
  switch (state) {
    case 'confirmed_taken':
      return {
        state,
        label: DISPENSE_STATE_LABELS.confirmed_taken,
        tone: 'green',
        description: dose.takenAt
          ? `Đã xác nhận uống thực tế lúc ${dose.takenAt}`
          : 'Đã xác nhận uống thực tế (daUong: true)',
      };
    case 'dispensed':
      return {
        state,
        label: DISPENSE_STATE_LABELS.dispensed,
        tone: 'teal',
        description: dose.dispensedAt
          ? `Khay đã đẩy ra lúc ${dose.dispensedAt} — Chờ người bệnh lấy & xác nhận đã uống`
          : 'Khay đã đẩy ra — Chưa xác nhận đã uống thuốc',
      };
    case 'dispensing':
      return {
        state,
        label: DISPENSE_STATE_LABELS.dispensing,
        tone: 'blue',
        description: 'Servo đang quay đẩy khay thuốc và bật đèn/loa nhắc.',
      };
    case 'due':
      return {
        state,
        label: DISPENSE_STATE_LABELS.due,
        tone: 'amber',
        description: 'Đã tới giờ uống thuốc theo lịch đã cài.',
      };
    case 'failed':
      return {
        state,
        label: DISPENSE_STATE_LABELS.failed,
        tone: 'red',
        description:
          dose.failureReason ||
          'Cấp phát khay thuốc thất bại — cần người chăm sóc kiểm tra.',
      };
    case 'waiting':
    default:
      return {
        state: 'waiting',
        label: DISPENSE_STATE_LABELS.waiting,
        tone: 'neutral',
        description: `Chờ đến khung giờ ${dose.time}.`,
      };
  }
}

export function evaluateMq135AirQuality(
  mq135Adc: number,
  aqi?: number
): {
  label: string;
  tone: HealthTone;
  advice: string;
  recommendedLevel: PurifierLevel;
} {
  const effectiveAqi =
    typeof aqi === 'number' && aqi > 0
      ? aqi
      : Math.max(10, Math.round((mq135Adc / 4095) * 260));

  if (effectiveAqi <= 50 && mq135Adc <= 1050) {
    return {
      label: 'Tốt (Trong lành)',
      tone: 'safe',
      advice: 'Tín hiệu MQ-135 ổn định. Quạt lọc ở mức nghỉ để tiết kiệm điện.',
      recommendedLevel: 0,
    };
  }
  if (effectiveAqi <= 100 && mq135Adc <= 1750) {
    return {
      label: 'Trung bình (Ô nhiễm nhẹ)',
      tone: 'warning',
      advice: 'MQ-135 ghi nhận khí/mùi tăng nhẹ — đề xuất quạt Mức 1.',
      recommendedLevel: 1,
    };
  }
  if (effectiveAqi <= 150 && mq135Adc <= 2450) {
    return {
      label: 'Kém (Ô nhiễm vừa)',
      tone: 'warning',
      advice: 'Chất lượng không khí giảm — quạt lọc hoạt động ở Mức 2.',
      recommendedLevel: 2,
    };
  }
  return {
    label: 'Ô nhiễm cao (Cảnh báo)',
    tone: 'danger',
    advice:
      'MQ-135 vượt ngưỡng cao! Quạt lọc chạy Mức 3 tối đa và nên mở thông gió.',
    recommendedLevel: 3,
  };
}

export function canPerformAdminAction(role?: UserRole | null): boolean {
  return role === 'admin';
}

export function getRoleDisplayLabel(role?: UserRole | null): string {
  switch (role) {
    case 'admin':
      return 'Quản trị viên (Admin)';
    case 'caregiver':
      return 'Người chăm sóc (Caregiver)';
    case 'doctor':
      return 'Bác sĩ theo dõi';
    case 'elderly':
      return 'Người cao tuổi';
    case 'relative':
      return 'Người thân';
    default:
      return 'Khách (Chỉ xem)';
  }
}

export function filterActivityHistory(
  entries: ActivityHistoryEntry[],
  filters: {
    dateKey?: string;
    type?: ActivityEventType | 'all';
    mode?: DataMode | 'all';
  }
): ActivityHistoryEntry[] {
  return entries.filter((entry) => {
    if (filters.dateKey && filters.dateKey !== 'all' && entry.dateKey !== filters.dateKey) {
      return false;
    }
    if (filters.type && filters.type !== 'all' && entry.type !== filters.type) {
      return false;
    }
    if (filters.mode && filters.mode !== 'all' && entry.mode !== filters.mode) {
      return false;
    }
    return true;
  });
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

export function buildActivityCsvReport(entries: ActivityHistoryEntry[]): string {
  const headers = [
    'Thoi_gian',
    'Ngay',
    'Che_do',
    'Loai_su_kien',
    'Tom_tat',
    'Chi_tiet',
    'Muc_do',
    'Device_ID',
    'Nguon',
  ];
  const rows = entries.map((e) =>
    [
      e.timestamp,
      e.dateKey,
      e.mode,
      e.typeLabel,
      e.summary,
      e.details,
      e.severity || 'info',
      e.device_id,
      e.source,
    ]
      .map((cell) => escapeCsvCell(String(cell ?? '')))
      .join(',')
  );
  return `\uFEFF${[headers.join(','), ...rows].join('\n')}`;
}

export function createInitialSimulationData(now: Date = new Date()): {
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  doses: MedicationDose[];
  sensorHistory: EnvironmentHistoryPoint[];
  alerts: AlertCenterItem[];
  dispenseHistory: DispenseHistoryEntry[];
  activityHistory: ActivityHistoryEntry[];
  fanMode: FanMode;
  fanLevel: PurifierLevel;
} {
  const dateKey = formatDateKey(now);
  const nowClock = formatClockTime(now);
  const nowIso = now.toISOString();

  const sensorHistory: EnvironmentHistoryPoint[] = [
    { tOff: -25, temp: 26.8, hum: 58, adc: 690, aqi: 38, lv: 0 },
    { tOff: -20, temp: 27.1, hum: 60, adc: 820, aqi: 46, lv: 0 },
    { tOff: -15, temp: 27.5, hum: 62, adc: 1180, aqi: 72, lv: 1 },
    { tOff: -10, temp: 28.0, hum: 64, adc: 1520, aqi: 96, lv: 1 },
    { tOff: -5, temp: 27.6, hum: 61, adc: 1120, aqi: 68, lv: 1 },
    { tOff: 0, temp: 27.2, hum: 59, adc: 920, aqi: 54, lv: 1 },
  ].map((pt, idx) => {
    const dt = new Date(now.getTime() + pt.tOff * 60_000);
    return {
      id: `sim-pt-${idx}`,
      timestamp: dt.toISOString(),
      timeLabel: formatClockTime(dt),
      temperature: pt.temp,
      humidity: pt.hum,
      mq135Adc: pt.adc,
      aqi: pt.aqi,
      fanLevel: pt.lv as PurifierLevel,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    };
  });

  const latest = sensorHistory[sensorHistory.length - 1];
  const environment: EnvironmentReading = {
    device_id: 'sim-esp32-demo',
    timestamp: nowIso,
    receivedAtMs: now.getTime(),
    aqi: latest.aqi,
    mq135Adc: latest.mq135Adc,
    mq135Ppm: Math.round(110 + latest.aqi * 2.1),
    hasDustSensor: false,
    temperature: latest.temperature,
    humidity: latest.humidity,
    fanLevel: 1,
    fanMode: 'auto',
    fanSpeed: 'Mức 1 (35%)',
    sensorError: null,
    extraSensors: [],
    source: 'simulation',
    updatedAt: nowClock,
  };

  const purifier: AutoPurifierStatus = {
    on: true,
    autoMode: true,
    fanMode: 'auto',
    level: 1,
    levelLabel: 'Mức 1 · Công suất nhẹ (Mô phỏng Tự động)',
    reason: `Chế độ SIMULATION: MQ-135 đo ${latest.mq135Adc} ADC (${latest.aqi} AQI) — quạt lọc chạy Mức 1.`,
    powerSavingNote: 'Chế độ trình diễn SIMULATION (không ghi đè dữ liệu phần cứng thật).',
  };

  const doses: MedicationDose[] = [
    {
      id: 'sim-tray-1',
      trayNumber: 1,
      period: 'Sáng',
      time: '07:00',
      medicineName: 'Thuốc Huyết Áp Sáng',
      quantity: '1 viên',
      dosageNote: '1 viên sau ăn sáng 15 phút',
      preMealNote: 'Ăn sáng nhẹ trước khi uống',
      servoAngle: 0,
      dispenseState: 'confirmed_taken',
      taken: true,
      dispensedAt: '07:00',
      takenAt: '07:03',
      alarmActive: false,
      device_id: 'sim-esp32-demo',
      timestamp: nowIso,
      source: 'simulation',
    },
    {
      id: 'sim-tray-2',
      trayNumber: 2,
      period: 'Trưa',
      time: '12:00',
      medicineName: 'Vitamin B & Bảo vệ tim mạch',
      quantity: '2 viên',
      dosageNote: '2 viên với nước ấm',
      preMealNote: 'Ăn no trước khi uống thuốc',
      servoAngle: 45,
      dispenseState: 'dispensed',
      taken: false,
      dispensedAt: '12:00',
      alarmActive: false,
      device_id: 'sim-esp32-demo',
      timestamp: nowIso,
      source: 'simulation',
    },
    {
      id: 'sim-tray-3',
      trayNumber: 3,
      period: 'Chiều',
      time: '17:30',
      medicineName: 'Thuốc Ổn Định Đường Huyết',
      quantity: '1 viên',
      dosageNote: '1 viên trước ăn tối 30 phút',
      preMealNote: 'Đo đường huyết trước khi uống',
      servoAngle: 90,
      dispenseState: 'waiting',
      taken: false,
      alarmActive: false,
      device_id: 'sim-esp32-demo',
      timestamp: nowIso,
      source: 'simulation',
    },
    {
      id: 'sim-tray-4',
      trayNumber: 4,
      period: 'Tối',
      time: '20:30',
      medicineName: 'Thuốc Hoạt Huyết Buổi Tối',
      quantity: '1 viên',
      dosageNote: '1 viên trước khi ngủ',
      preMealNote: 'Uống với nhiều nước ấm',
      servoAngle: 135,
      dispenseState: 'waiting',
      taken: false,
      alarmActive: false,
      device_id: 'sim-esp32-demo',
      timestamp: nowIso,
      source: 'simulation',
    },
  ];

  const alerts: AlertCenterItem[] = [
    {
      id: 'sim-alert-1',
      category: 'med_due',
      categoryLabel: ALERT_CATEGORY_LABELS.med_due,
      severity: 'warning',
      title: 'Đến giờ uống thuốc Khay 2 (Trưa)',
      message: '[MÔ PHỎNG] Khay 2 đã đẩy ra lúc 12:00 — chờ xác nhận đã uống thuốc.',
      status: 'new',
      timestamp: nowClock,
      dateKey,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    },
    {
      id: 'sim-alert-2',
      category: 'env_abnormal',
      categoryLabel: ALERT_CATEGORY_LABELS.env_abnormal,
      severity: 'info',
      title: 'MQ-135 tăng nhẹ trong phòng',
      message: '[MÔ PHỎNG] Tín hiệu MQ-135 đạt 1520 ADC trước đó 10 phút, quạt tự chuyển Mức 1.',
      status: 'acknowledged',
      timestamp: sensorHistory[3].timeLabel,
      dateKey,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    },
  ];

  const dispenseHistory: DispenseHistoryEntry[] = [
    {
      id: 'sim-disp-1',
      trayNumber: 1,
      period: 'Sáng',
      medicineName: 'Thuốc Huyết Áp Sáng',
      quantity: '1 viên',
      state: 'confirmed_taken',
      detail: 'Đã phát lúc 07:00 và xác nhận uống thực tế lúc 07:03.',
      timestamp: '07:03',
      dateKey,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    },
    {
      id: 'sim-disp-2',
      trayNumber: 2,
      period: 'Trưa',
      medicineName: 'Vitamin B & Bảo vệ tim mạch',
      quantity: '2 viên',
      state: 'dispensed',
      detail: 'Servo đã đẩy khay 2 ra lúc 12:00 — chưa xác nhận uống.',
      timestamp: '12:00',
      dateKey,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    },
  ];

  const activityHistory: ActivityHistoryEntry[] = [
    {
      id: 'sim-act-1',
      type: 'environment',
      typeLabel: 'Môi trường',
      summary: `DHT22 ${latest.temperature}°C / ${latest.humidity}% · MQ-135 ${latest.mq135Adc} ADC`,
      details: 'Gói đo mô phỏng định kỳ (SIMULATION).',
      severity: 'info',
      timestamp: nowClock,
      dateKey,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    },
    {
      id: 'sim-act-2',
      type: 'fan',
      typeLabel: 'Tốc độ quạt',
      summary: 'Quạt lọc tự động chuyển Mức 1',
      details: 'Điều chỉnh tự động theo tín hiệu MQ-135 (SIMULATION).',
      severity: 'info',
      timestamp: sensorHistory[2].timeLabel,
      dateKey,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    },
    {
      id: 'sim-act-3',
      type: 'dispense',
      typeLabel: 'Phát thuốc',
      summary: 'Khay 2 · Đã phát (Chờ uống)',
      details: 'Vitamin B & Bảo vệ tim mạch (2 viên) — đẩy khay thành công.',
      severity: 'warning',
      timestamp: '12:00',
      dateKey,
      mode: 'SIMULATION',
      device_id: 'sim-esp32-demo',
      source: 'simulation',
    },
  ];

  return {
    environment,
    purifier,
    doses,
    sensorHistory,
    alerts,
    dispenseHistory,
    activityHistory,
    fanMode: 'auto',
    fanLevel: 1,
  };
}
