import type {
  ActivityEventType,
  ActivityHistoryEntry,
  AlertCategory,
  DeviceConnectionStatus,
  EnvironmentReading,
  FanMode,
  HealthTone,
  IrTraySensors,
  MedicationDispenseState,
  MedicationDose,
  PurifierLevel,
  UserRole,
} from '../types/health';
import { formatClockTime, parseTimeToMinutes } from './healthLogic';

export const DEFAULT_DEVICE_ID = 'SMART_HEALTHCARE_01';
export const ESP32_OFFLINE_THRESHOLD_MS = 45_000;

export const ALERT_CATEGORY_LABELS: Record<AlertCategory, string> = {
  med_due: 'Đến giờ uống thuốc',
  med_failed: 'Phát thuốc thất bại',
  esp32_offline: 'Mất kết nối ESP32',
  env_abnormal: 'Dữ liệu cảm biến bất thường',
  sensor_error: 'Lỗi phần cứng',
  manual_sos: 'SOS thủ công',
};

export const DISPENSE_STATE_LABELS: Record<MedicationDispenseState, string> = {
  WAITING: 'Chờ đến giờ',
  MEDICINE_DUE: 'Đến giờ uống',
  DISPENSING: 'Đang đẩy khay',
  DISPENSED: 'Đã phát (Chờ xác nhận)',
  DISPENSE_FAILED: 'Phát thuốc thất bại',
  USER_CONFIRMED: 'Đã xác nhận uống',
  MISSED: 'Đã quá giờ (Bỏ lỡ)',
};

export const FAN_LEVEL_NAMES: Record<PurifierLevel, string> = {
  0: 'Tắt / Nghỉ',
  1: 'Thấp',
  2: 'Trung bình',
  3: 'Cao',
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
    const ms = ts < 1e12 ? ts * 1000 : ts;
    return new Date(ms).toLocaleString('vi-VN');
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
  hasLiveData: boolean;
  receivedAtMs?: number | null;
  lastTimestamp?: string | null;
  explicitOnline?: boolean | null;
  nowMs?: number;
  thresholdMs?: number;
}): {
  online: boolean;
  status: DeviceConnectionStatus;
  statusLabel: 'ONLINE' | 'OFFLINE' | 'Đang chờ dữ liệu';
  lastUpdatedDisplay: string;
  reason: string;
} {
  const now = params.nowMs ?? Date.now();
  const threshold = params.thresholdMs ?? ESP32_OFFLINE_THRESHOLD_MS;

  if (!params.hasLiveData) {
    return {
      online: false,
      status: 'WAITING',
      statusLabel: 'Đang chờ dữ liệu',
      lastUpdatedDisplay: 'Chưa nhận gói tin đầu tiên',
      reason: `Đang chờ dữ liệu từ thiết bị ${DEFAULT_DEVICE_ID} qua Firebase Realtime Database.`,
    };
  }

  const lastDisplay = params.lastTimestamp
    ? formatIsoOrClock(params.lastTimestamp)
    : params.receivedAtMs
      ? new Date(params.receivedAtMs).toLocaleString('vi-VN')
      : 'Chưa nhận dữ liệu';

  if (params.explicitOnline === false) {
    return {
      online: false,
      status: 'OFFLINE',
      statusLabel: 'OFFLINE',
      lastUpdatedDisplay: lastDisplay,
      reason: `Thiết bị ${DEFAULT_DEVICE_ID} đã ngắt kết nối hoặc vừa báo OFFLINE.`,
    };
  }

  if (!params.receivedAtMs || now - params.receivedAtMs > threshold) {
    return {
      online: false,
      status: 'OFFLINE',
      statusLabel: 'OFFLINE',
      lastUpdatedDisplay: lastDisplay,
      reason: `Mất kết nối quá ${Math.round(threshold / 1000)} giây — ẩn chỉ số cũ để tránh hiển thị nhầm dữ liệu trực tiếp.`,
    };
  }

  return {
    online: true,
    status: 'ONLINE',
    statusLabel: 'ONLINE',
    lastUpdatedDisplay: lastDisplay,
    reason: `Đang nhận dữ liệu thời gian thực từ ${DEFAULT_DEVICE_ID}.`,
  };
}

export function resolveEffectiveDispenseState(
  dose: MedicationDose
): MedicationDispenseState {
  if (dose.taken || dose.dispenseState === 'USER_CONFIRMED') {
    return 'USER_CONFIRMED';
  }
  if (dose.dispenseState) {
    return dose.dispenseState;
  }
  if (dose.alarmActive || dose.irClearedAt || dose.dispensedAt) {
    return 'DISPENSED';
  }
  return 'WAITING';
}

export function getDispenseStateMeta(dose: MedicationDose): {
  state: MedicationDispenseState;
  label: string;
  tone: 'neutral' | 'amber' | 'blue' | 'teal' | 'red' | 'green' | 'orange';
  description: string;
} {
  const state = resolveEffectiveDispenseState(dose);
  switch (state) {
    case 'USER_CONFIRMED':
      return {
        state,
        label: DISPENSE_STATE_LABELS.USER_CONFIRMED,
        tone: 'green',
        description: dose.takenAt
          ? `Đã xác nhận uống thực tế lúc ${dose.takenAt}`
          : 'Người cao tuổi hoặc người chăm sóc đã xác nhận uống thuốc.',
      };
    case 'DISPENSED':
      return {
        state,
        label: DISPENSE_STATE_LABELS.DISPENSED,
        tone: 'teal',
        description: dose.irClearedAt
          ? `Cảm biến hồng ngoại ghi nhận thuốc đã rời khay lúc ${dose.irClearedAt} — Chờ bấm xác nhận đã uống`
          : dose.dispensedAt
            ? `Khay đã đẩy ra lúc ${dose.dispensedAt} — Chờ người bệnh lấy & xác nhận đã uống`
            : 'Thiết bị đã đẩy khay thuốc — Chưa xác nhận đã uống.',
      };
    case 'DISPENSING':
      return {
        state,
        label: DISPENSE_STATE_LABELS.DISPENSING,
        tone: 'blue',
        description: 'Servo đang đẩy khay thuốc và bật đèn/loa nhắc.',
      };
    case 'MEDICINE_DUE':
      return {
        state,
        label: DISPENSE_STATE_LABELS.MEDICINE_DUE,
        tone: 'amber',
        description: 'Đã đến khung giờ uống thuốc theo lịch.',
      };
    case 'DISPENSE_FAILED':
      return {
        state,
        label: DISPENSE_STATE_LABELS.DISPENSE_FAILED,
        tone: 'red',
        description:
          dose.failureReason ||
          'Phát thuốc thất bại — cần người chăm sóc kiểm tra khay hoặc Servo.',
      };
    case 'MISSED':
      return {
        state,
        label: DISPENSE_STATE_LABELS.MISSED,
        tone: 'orange',
        description:
          'Đã quá khung giờ uống mà chưa có xác nhận đã uống thuốc — cần người chăm sóc kiểm tra.',
      };
    case 'WAITING':
    default:
      return {
        state: 'WAITING',
        label: DISPENSE_STATE_LABELS.WAITING,
        tone: 'neutral',
        description: `Chờ đến khung giờ ${dose.time}.`,
      };
  }
}

/**
 * Hardware IR detection confirms physical removal/dispense from the tray (`DISPENSED`).
 * IMPORTANT: It MUST NEVER automatically mark `USER_CONFIRMED` or `taken = true`.
 */
export function applyIrDetectionToDoses(
  doses: MedicationDose[],
  ir?: IrTraySensors | null,
  nowHHMM: string = formatClockTime(new Date())
): MedicationDose[] {
  if (!ir) return doses;
  return doses.map((dose) => {
    const irFlag =
      dose.trayNumber === 1
        ? ir.tray1_detected
        : dose.trayNumber === 2
          ? ir.tray2_detected
          : dose.trayNumber === 3
            ? ir.tray3_detected
            : ir.tray4_detected;

    if (!irFlag || dose.taken) {
      return dose;
    }

    const current = resolveEffectiveDispenseState(dose);
    if (
      current === 'WAITING' ||
      current === 'MEDICINE_DUE' ||
      current === 'DISPENSING'
    ) {
      return {
        ...dose,
        dispenseState: 'DISPENSED',
        alarmActive: false,
        dispensedAt: dose.dispensedAt || nowHHMM,
        irClearedAt: dose.irClearedAt || nowHHMM,
      };
    }
    return dose;
  });
}

export function evaluateOverdueDoses(
  doses: MedicationDose[],
  now: Date = new Date(),
  graceMinutes = 60
): MedicationDose[] {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return doses.map((dose) => {
    if (dose.taken) return dose;
    const current = resolveEffectiveDispenseState(dose);
    if (current === 'USER_CONFIRMED' || current === 'DISPENSE_FAILED' || current === 'MISSED') {
      return dose;
    }
    const scheduledMinutes = parseTimeToMinutes(dose.time);
    if (nowMinutes - scheduledMinutes > graceMinutes) {
      return {
        ...dose,
        dispenseState: 'MISSED',
        alarmActive: false,
      };
    }
    return dose;
  });
}

export function resolveFanDriverStatus(params: {
  mode: FanMode;
  requestedLevel: PurifierLevel;
  driverReady?: boolean;
  actualLevel?: PurifierLevel | null;
}): {
  confirmed: boolean;
  requestedLevel: PurifierLevel;
  requestedLabel: string;
  activeLevel: PurifierLevel | null;
  activeLabel: string;
  modeLabel: string;
  statusMessage: string;
} {
  const modeLabel = params.mode === 'manual' ? 'THỦ CÔNG' : 'TỰ ĐỘNG';
  const requestedLabel = FAN_LEVEL_NAMES[params.requestedLevel];
  const driverReady = Boolean(params.driverReady);

  if (!driverReady) {
    return {
      confirmed: false,
      requestedLevel: params.requestedLevel,
      requestedLabel,
      activeLevel: null,
      activeLabel: 'Chưa xác nhận',
      modeLabel,
      statusMessage:
        params.requestedLevel > 0
          ? `Yêu cầu mức ${requestedLabel} — chờ xác nhận driver động cơ từ ESP32`
          : 'Chưa có xác nhận trạng thái từ driver động cơ',
    };
  }

  const resolvedActual: PurifierLevel =
    params.actualLevel !== undefined && params.actualLevel !== null
      ? params.actualLevel
      : params.requestedLevel;

  return {
    confirmed: true,
    requestedLevel: params.requestedLevel,
    requestedLabel,
    activeLevel: resolvedActual,
    activeLabel: FAN_LEVEL_NAMES[resolvedActual],
    modeLabel,
    statusMessage:
      resolvedActual === 0
        ? `Driver sẵn sàng · Quạt đang nghỉ (${modeLabel})`
        : `Driver sẵn sàng · Quạt đang chạy mức ${FAN_LEVEL_NAMES[resolvedActual]} (${modeLabel})`,
  };
}

export function evaluateMq135AirQuality(
  mq135Adc: number,
  aqi?: number,
  thresholdOverrides?: { baselineAdc?: number; alertThresholdAdc?: number }
): {
  label: string;
  tone: HealthTone;
  advice: string;
  recommendedLevel: PurifierLevel;
} {
  const baseline = thresholdOverrides?.baselineAdc ?? 1050;
  const alertAdc = thresholdOverrides?.alertThresholdAdc ?? 1750;
  const highAdc = Math.max(alertAdc + 700, 2450);

  const effectiveAqi =
    typeof aqi === 'number' && aqi > 0
      ? aqi
      : Math.max(10, Math.round((mq135Adc / 4095) * 260));

  if (mq135Adc <= baseline && effectiveAqi <= 50) {
    return {
      label: 'Tốt (Trong lành)',
      tone: 'safe',
      advice: 'Tín hiệu MQ-135 ổn định. Quạt lọc ở mức nghỉ để tiết kiệm điện.',
      recommendedLevel: 0,
    };
  }
  if (mq135Adc <= alertAdc && effectiveAqi <= 100) {
    return {
      label: 'Trung bình (Ô nhiễm nhẹ)',
      tone: 'warning',
      advice: 'MQ-135 ghi nhận khí/mùi tăng nhẹ — đề xuất quạt mức Thấp.',
      recommendedLevel: 1,
    };
  }
  if (mq135Adc <= highAdc && effectiveAqi <= 150) {
    return {
      label: 'Kém (Ô nhiễm vừa)',
      tone: 'warning',
      advice: 'Chất lượng không khí giảm — đề xuất quạt mức Trung bình.',
      recommendedLevel: 2,
    };
  }
  return {
    label: 'Ô nhiễm cao (Cảnh báo)',
    tone: 'danger',
    advice: 'MQ-135 vượt ngưỡng cao! Đề xuất quạt mức Cao và mở thông gió phòng.',
    recommendedLevel: 3,
  };
}

export function canPerformAdminAction(role?: UserRole | null): boolean {
  return role === 'admin';
}

export function canPerformCaregiverAction(role?: UserRole | null): boolean {
  return role === 'admin' || role === 'caregiver' || role === 'doctor' || role === 'relative';
}

export function getRoleDisplayLabel(role?: UserRole | null): string {
  switch (role) {
    case 'admin':
      return 'Quản trị viên (Admin)';
    case 'caregiver':
      return 'Người chăm sóc';
    case 'doctor':
      return 'Bác sĩ theo dõi';
    case 'elderly':
      return 'Người cao tuổi';
    case 'relative':
      return 'Người thân';
    default:
      return 'Chế độ xem';
  }
}

export function filterActivityHistory(
  entries: ActivityHistoryEntry[],
  filters: {
    dateKey?: string;
    type?: ActivityEventType | 'all';
  }
): ActivityHistoryEntry[] {
  return entries.filter((entry) => {
    if (filters.dateKey && filters.dateKey !== 'all' && entry.dateKey !== filters.dateKey) {
      return false;
    }
    if (filters.type && filters.type !== 'all' && entry.type !== filters.type) {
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

export function isSensorAnomaly(env: EnvironmentReading): {
  abnormal: boolean;
  reason?: string;
} {
  if (env.sensorError) {
    return { abnormal: true, reason: env.sensorError };
  }
  if (env.temperature > 45 || env.temperature < 5) {
    return {
      abnormal: true,
      reason: `Nhiệt độ DHT22 bất thường (${env.temperature.toFixed(1)}°C)`,
    };
  }
  if (env.humidity > 95 || env.humidity < 15) {
    return {
      abnormal: true,
      reason: `Độ ẩm DHT22 bất thường (${env.humidity}%)`,
    };
  }
  if ((env.mq135Adc ?? 0) >= 2450) {
    return {
      abnormal: true,
      reason: `Chỉ số khí/mùi MQ-135 tăng cao (${env.mq135Adc} ADC)`,
    };
  }
  return { abnormal: false };
}
