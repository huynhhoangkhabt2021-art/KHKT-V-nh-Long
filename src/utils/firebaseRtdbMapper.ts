import type {
  AlertCategory,
  AlertStatus,
  AutoPurifierStatus,
  DayPeriod,
  EnvironmentReading,
  ExtraSensorReading,
  FanMode,
  HardwareAlertState,
  MedicationDispenseState,
  MedicationDose,
  PurifierLevel,
} from '../types/health';
import {
  computeAutoPurifierState,
  formatClockTime,
  getTrayNumberForPeriod,
} from './healthLogic';
import {
  parseTimestampToEpochMs,
  resolveEffectiveDispenseState,
} from './telemetryModeLogic';

const PERIOD_KEY_MAP: Record<string, DayPeriod> = {
  sang: 'Sáng',
  'sáng': 'Sáng',
  tray1: 'Sáng',
  khay1: 'Sáng',
  'tray-1': 'Sáng',
  trua: 'Trưa',
  'trưa': 'Trưa',
  tray2: 'Trưa',
  khay2: 'Trưa',
  'tray-2': 'Trưa',
  chieu: 'Chiều',
  'chiều': 'Chiều',
  tray3: 'Chiều',
  khay3: 'Chiều',
  'tray-3': 'Chiều',
  toi: 'Tối',
  'tối': 'Tối',
  tray4: 'Tối',
  khay4: 'Tối',
  'tray-4': 'Tối',
};

const PERIOD_TO_RTDB_KEY: Record<DayPeriod, 'sang' | 'trua' | 'chieu' | 'toi'> = {
  Sáng: 'sang',
  Trưa: 'trua',
  Chiều: 'chieu',
  Tối: 'toi',
};

function toFiniteNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function formatFanSpeedDisplay(
  fanSpeed: number | string | undefined
): string {
  if (fanSpeed === undefined || fanSpeed === null || fanSpeed === '') {
    return '0%';
  }
  if (typeof fanSpeed === 'number') {
    if (fanSpeed <= 3 && fanSpeed >= 0 && Number.isInteger(fanSpeed)) {
      if (fanSpeed === 0) return 'Tắt (0)';
      if (fanSpeed === 1) return 'Mức 1 (35%)';
      if (fanSpeed === 2) return 'Mức 2 (65%)';
      return 'Mức 3 (100%)';
    }
    return `${Math.max(0, Math.min(100, Math.round(fanSpeed)))}%`;
  }
  return String(fanSpeed).trim();
}

function derivePurifierFromFanSpeed(
  fanSpeed: unknown,
  aqi: number,
  temperature: number,
  humidity: number,
  fanMode: FanMode = 'auto',
  explicitLevel?: PurifierLevel
): AutoPurifierStatus {
  if (
    explicitLevel === undefined &&
    (fanSpeed === undefined || fanSpeed === null || fanSpeed === '')
  ) {
    return computeAutoPurifierState(aqi, temperature, humidity);
  }

  let level: PurifierLevel = explicitLevel ?? 0;
  if (explicitLevel === undefined) {
    if (typeof fanSpeed === 'number') {
      if (fanSpeed <= 0) level = 0;
      else if (fanSpeed === 1 || (fanSpeed > 3 && fanSpeed <= 40)) level = 1;
      else if (fanSpeed === 2 || (fanSpeed > 40 && fanSpeed <= 75)) level = 2;
      else level = 3;
    } else {
      const clean = String(fanSpeed).toLowerCase().trim();
      const numericMatch = clean.match(/\d+/);
      if (
        clean === 'off' ||
        clean === 'nghỉ' ||
        clean === '0' ||
        clean === 'tắt'
      ) {
        level = 0;
      } else if (clean.includes('nhẹ') || clean === 'low' || clean === 'mức 1') {
        level = 1;
      } else if (
        clean.includes('vừa') ||
        clean.includes('trung') ||
        clean === 'medium' ||
        clean === 'mức 2'
      ) {
        level = 2;
      } else if (
        clean.includes('mạnh') ||
        clean.includes('tối đa') ||
        clean === 'high' ||
        clean === 'max' ||
        clean === 'mức 3'
      ) {
        level = 3;
      } else if (numericMatch) {
        const n = Number(numericMatch[0]);
        if (n <= 0) level = 0;
        else if (n === 1 || (n > 3 && n <= 40)) level = 1;
        else if (n === 2 || (n > 40 && n <= 75)) level = 2;
        else level = 3;
      }
    }
  }

  const modeTag = fanMode === 'manual' ? 'Thủ công' : 'Tự động';
  const labelByLevel: Record<PurifierLevel, string> = {
    0: `Đang tắt · Chế độ ${fanMode === 'manual' ? 'Thủ công' : 'Tiết kiệm điện'}`,
    1: `Mức 1 · Công suất nhẹ (${modeTag})`,
    2: `Mức 2 · Công suất trung bình (${modeTag})`,
    3: `Mức 3 · Công suất tối đa (${modeTag})`,
  };

  return {
    on: level > 0,
    autoMode: fanMode === 'auto',
    fanMode,
    level,
    levelLabel: labelByLevel[level],
    reason:
      level > 0
        ? `Quạt lọc nhánh /sensors đang chạy ${labelByLevel[level]} (${formatFanSpeedDisplay(
            typeof fanSpeed === 'number' || typeof fanSpeed === 'string'
              ? fanSpeed
              : level
          )}).`
        : `Không khí ổn định (${aqi} AQI, ${temperature.toFixed(1)}°C) — quạt đang ở trạng thái nghỉ.`,
    powerSavingNote:
      level === 0
        ? 'Quạt đang tắt để tiết kiệm điện.'
        : `Mức quạt hiện tại: Mức ${level} (${modeTag}).`,
  };
}

function parseExtraSensors(raw: unknown): ExtraSensorReading[] {
  if (!raw || typeof raw !== 'object') return [];
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: String(item.id || `extra-${idx}`),
        label: String(item.label || item.name || `Cảm biến #${idx + 1}`),
        value:
          typeof item.value === 'number' || typeof item.value === 'string'
            ? item.value
            : '--',
        unit: String(item.unit || ''),
      }));
  }
  return Object.entries(raw as Record<string, unknown>)
    .filter(([, val]) => val && typeof val === 'object')
    .map(([key, val]) => {
      const obj = val as Record<string, unknown>;
      return {
        id: key,
        label: String(obj.label || obj.name || key),
        value:
          typeof obj.value === 'number' || typeof obj.value === 'string'
            ? obj.value
            : '--',
        unit: String(obj.unit || ''),
      };
    });
}

export function parseSensorsFromRtdb(
  raw: unknown,
  receivedNowMs: number = Date.now()
): {
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  hasLiveData: boolean;
  explicitOnline: boolean | null;
} {
  if (!raw || typeof raw !== 'object') {
    const emptyEnv: EnvironmentReading = {
      aqi: 0,
      mq135Adc: 0,
      mq135Ppm: 0,
      hasDustSensor: false,
      pm25: 0,
      temperature: 0,
      humidity: 0,
      fanLevel: 0,
      fanMode: 'auto',
      fanSpeed: 0,
      source: 'firebase-rtdb',
      updatedAt: '--:--',
    };
    return {
      environment: emptyEnv,
      purifier: computeAutoPurifierState(0, 26, 55),
      hasLiveData: false,
      explicitOnline: false,
    };
  }

  const obj = raw as Record<string, unknown>;

  // Only expose PM2.5 when an explicit dust sensor is reported or dedicated dust field is present with hasDustSensor !== false
  const rawPm25 = obj.pm25 ?? obj.pm2_5 ?? obj.dust;
  const hasDustSensor =
    obj.hasDustSensor === true ||
    (obj.hasDustSensor !== false &&
      rawPm25 !== undefined &&
      rawPm25 !== null &&
      Number.isFinite(Number(rawPm25)));
  const pm25 = hasDustSensor
    ? Number(toFiniteNumber(rawPm25, 0).toFixed(1))
    : 0;

  const aqi = Math.max(
    0,
    Math.round(toFiniteNumber(obj.aqi ?? obj.mq135Aqi ?? 0, 0))
  );

  const mq135Adc = Math.max(
    0,
    Math.min(
      4095,
      Math.round(
        toFiniteNumber(
          obj.mq135Adc ?? obj.mq135_adc ?? obj.adc ?? obj.mq135Raw,
          aqi > 0 ? Math.min(4095, Math.round((aqi / 220) * 3200 + 300)) : 0
        )
      )
    )
  );

  const mq135Ppm = Math.max(
    0,
    Math.round(
      toFiniteNumber(obj.mq135Ppm ?? obj.ppm ?? (aqi > 0 ? 110 + aqi * 2.1 : 0), 0)
    )
  );
  const temperature = Number(
    toFiniteNumber(obj.temperature ?? obj.temp ?? 0, 0).toFixed(1)
  );
  const humidity = Math.max(
    0,
    Math.min(100, Math.round(toFiniteNumber(obj.humidity ?? obj.hum ?? 0, 0)))
  );

  const rawFanLevel = obj.fanLevel ?? obj.fan_level;
  const parsedFanLevel: PurifierLevel | undefined =
    rawFanLevel !== undefined && [0, 1, 2, 3].includes(Number(rawFanLevel))
      ? (Number(rawFanLevel) as PurifierLevel)
      : undefined;
  const fanMode: FanMode = obj.fanMode === 'manual' ? 'manual' : 'auto';

  const rawFan = obj.fanSpeed ?? obj.fan_speed ?? obj.purifierSpeed;
  const derivedAuto = computeAutoPurifierState(aqi, temperature, humidity);
  const fanSpeed: number | string =
    typeof rawFan === 'number' || typeof rawFan === 'string'
      ? rawFan
      : (parsedFanLevel ?? derivedAuto.level) * 33;

  const purifier = derivePurifierFromFanSpeed(
    rawFan,
    aqi,
    temperature,
    humidity,
    fanMode,
    parsedFanLevel
  );

  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? obj.updatedAt.trim()
      : formatClockTime(new Date(receivedNowMs));

  const rawTimestamp = obj.timestamp ?? obj.ts ?? obj.updatedAtIso;
  const parsedEpoch = parseTimestampToEpochMs(rawTimestamp);
  const receivedAtMs = parsedEpoch ?? undefined;
  const timestamp =
    typeof rawTimestamp === 'string' || typeof rawTimestamp === 'number'
      ? String(rawTimestamp)
      : typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : undefined;

  const device_id =
    typeof (obj.device_id ?? obj.deviceId) === 'string' &&
    String(obj.device_id ?? obj.deviceId).trim()
      ? String(obj.device_id ?? obj.deviceId).trim()
      : 'esp32-smart-health-01';

  const sourceRaw = String(obj.source || 'firebase-rtdb').trim();
  const source: EnvironmentReading['source'] =
    sourceRaw === 'esp32-http' ||
    sourceRaw === 'esp32-serial' ||
    sourceRaw === 'esp32-rtdb' ||
    sourceRaw === 'firebase-rtdb' ||
    sourceRaw === 'simulation'
      ? sourceRaw
      : 'firebase-rtdb';

  const sensorError =
    typeof obj.sensorError === 'string' && obj.sensorError.trim()
      ? obj.sensorError.trim()
      : null;

  const explicitOnline =
    typeof obj.online === 'boolean'
      ? obj.online
      : typeof obj.status === 'string'
        ? obj.status.toLowerCase() !== 'offline'
        : null;

  const environment: EnvironmentReading = {
    device_id,
    timestamp,
    receivedAtMs,
    aqi,
    mq135Adc,
    mq135Ppm,
    hasDustSensor,
    pm25,
    temperature,
    humidity,
    fanLevel: purifier.level,
    fanMode,
    fanSpeed,
    sensorError,
    extraSensors: parseExtraSensors(obj.extraSensors),
    source,
    updatedAt,
  };

  return { environment, purifier, hasLiveData: true, explicitOnline };
}

function normalizeDispenseState(
  rawState: unknown,
  taken: boolean,
  alarmActive: boolean
): MedicationDispenseState {
  const s = String(rawState || '').toLowerCase().trim();
  if (taken || s === 'confirmed_taken' || s === 'da_uong') return 'confirmed_taken';
  if (s === 'failed' || s === 'phat_that_bai') return 'failed';
  if (s === 'dispensed' || s === 'da_phat') return 'dispensed';
  if (s === 'dispensing' || s === 'dang_phat') return 'dispensing';
  if (s === 'due' || s === 'den_gio') return 'due';
  if (alarmActive) return 'dispensed';
  return 'waiting';
}

function normalizeDoseEntry(
  raw: unknown,
  fallbackPeriod: DayPeriod,
  fallbackId: string
): MedicationDose | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const periodStr = String(obj.period ?? obj.buoi ?? '').toLowerCase().trim();
  const mappedPeriod = PERIOD_KEY_MAP[periodStr] || fallbackPeriod;
  const trayNumber = getTrayNumberForPeriod(mappedPeriod);

  const daUongRaw =
    obj.daUong !== undefined
      ? obj.daUong
      : obj.taken !== undefined
        ? obj.taken
        : false;
  const taken = Boolean(daUongRaw);

  const timeVal = String(obj.time ?? obj.gio ?? '07:00').trim() || '07:00';
  const medName =
    String(obj.medicineName ?? obj.tenThuoc ?? '').trim() ||
    `Thuốc buổi ${mappedPeriod}`;
  const quantity =
    String(obj.quantity ?? obj.soLuong ?? '1 viên').trim() || '1 viên';
  const dosageNote =
    String(obj.dosageNote ?? obj.lieuLuong ?? `${quantity} theo đơn`).trim() ||
    `${quantity} theo đơn`;
  const preMealNote = String(obj.preMealNote ?? obj.luuY ?? '').trim();
  const servoAngle = Math.max(
    0,
    Math.min(
      180,
      toFiniteNumber(obj.servoAngle ?? obj.gocServo, (trayNumber - 1) * 45)
    )
  );
  const takenAt =
    typeof (obj.takenAt ?? obj.thoiGianDaUong) === 'string' &&
    String(obj.takenAt ?? obj.thoiGianDaUong).trim()
      ? String(obj.takenAt ?? obj.thoiGianDaUong).trim()
      : undefined;
  const dispensedAt =
    typeof (obj.dispensedAt ?? obj.thoiGianPhat) === 'string' &&
    String(obj.dispensedAt ?? obj.thoiGianPhat).trim()
      ? String(obj.dispensedAt ?? obj.thoiGianPhat).trim()
      : undefined;
  const failureReason =
    typeof obj.failureReason === 'string' && obj.failureReason.trim()
      ? obj.failureReason.trim()
      : undefined;

  const alarmActive = taken ? false : Boolean(obj.alarmActive ?? obj.canhBao);
  const dispenseState = normalizeDispenseState(
    obj.dispenseState ?? obj.trangThaiPhat,
    taken,
    alarmActive
  );

  return {
    id: String(obj.id || fallbackId),
    trayNumber,
    period: mappedPeriod,
    time: timeVal,
    medicineName: medName,
    quantity,
    dosageNote,
    preMealNote,
    servoAngle,
    dispenseState,
    taken,
    ...(takenAt ? { takenAt } : {}),
    ...(dispensedAt ? { dispensedAt } : {}),
    ...(failureReason ? { failureReason } : {}),
    alarmActive,
    ...(typeof obj.irClearedAt === 'string' && obj.irClearedAt
      ? { irClearedAt: obj.irClearedAt }
      : {}),
    ...(typeof obj.device_id === 'string' ? { device_id: obj.device_id } : {}),
    ...(typeof obj.timestamp === 'string' ? { timestamp: obj.timestamp } : {}),
    ...(typeof obj.source === 'string' ? { source: obj.source } : {}),
  };
}

export function parsePillBoxFromRtdb(
  raw: unknown,
  emptyTemplate: MedicationDose[]
): { doses: MedicationDose[]; hasLiveData: boolean } {
  if (!raw) {
    return { doses: emptyTemplate, hasLiveData: false };
  }

  const parsed: MedicationDose[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (dose: MedicationDose | null) => {
    if (!dose) return;
    if (seenIds.has(dose.id)) return;
    seenIds.add(dose.id);
    parsed.push(dose);
  };

  if (Array.isArray(raw)) {
    raw.forEach((item, idx) => {
      const periods: DayPeriod[] = ['Sáng', 'Trưa', 'Chiều', 'Tối'];
      const dose = normalizeDoseEntry(
        item,
        periods[idx % 4],
        `tray-${(idx % 4) + 1}-${idx}`
      );
      pushUnique(dose);
    });
  } else if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const orderedKeys: Array<{ key: string; period: DayPeriod; id: string }> = [
      { key: 'sang', period: 'Sáng', id: 'tray-1' },
      { key: 'trua', period: 'Trưa', id: 'tray-2' },
      { key: 'chieu', period: 'Chiều', id: 'tray-3' },
      { key: 'toi', period: 'Tối', id: 'tray-4' },
    ];

    for (const entry of orderedKeys) {
      if (obj[entry.key] && typeof obj[entry.key] === 'object') {
        pushUnique(normalizeDoseEntry(obj[entry.key], entry.period, entry.id));
      }
    }

    for (const [k, val] of Object.entries(obj)) {
      if (
        k === 'sang' ||
        k === 'trua' ||
        k === 'chieu' ||
        k === 'toi' ||
        k === 'extraSchedules' ||
        k === 'schedules' ||
        k === 'updatedAt' ||
        k === 'device_id' ||
        k === 'timestamp' ||
        k === 'source'
      ) {
        continue;
      }
      const lower = k.toLowerCase();
      const mappedPeriod = PERIOD_KEY_MAP[lower] || 'Sáng';
      if (val && typeof val === 'object') {
        pushUnique(normalizeDoseEntry(val, mappedPeriod, k));
      }
    }

    const extras = obj.extraSchedules ?? obj.schedules;
    if (Array.isArray(extras)) {
      extras.forEach((item, idx) => {
        pushUnique(normalizeDoseEntry(item, 'Sáng', `extra-${idx}`));
      });
    } else if (extras && typeof extras === 'object') {
      for (const [k, val] of Object.entries(extras as Record<string, unknown>)) {
        pushUnique(normalizeDoseEntry(val, 'Sáng', k));
      }
    }
  }

  if (parsed.length === 0) {
    return { doses: emptyTemplate, hasLiveData: false };
  }

  return { doses: parsed, hasLiveData: true };
}

export function serializePillBoxToRtdb(
  doses: MedicationDose[],
  deviceId = 'web-portal'
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = {
    device_id: deviceId,
    timestamp: nowIso,
    source: 'web-firebase-sync',
    updatedAt: nowIso,
  };
  const extraSchedules: Record<string, unknown>[] = [];
  const usedPeriods = new Set<DayPeriod>();

  const toRtdbEntry = (d: MedicationDose) => {
    const effectiveState = resolveEffectiveDispenseState(d);
    return {
      id: d.id,
      trayNumber: d.trayNumber,
      period: d.period,
      time: d.time,
      gio: d.time,
      medicineName: d.medicineName,
      tenThuoc: d.medicineName,
      quantity: d.quantity || '1 viên',
      soLuong: d.quantity || '1 viên',
      dosageNote: d.dosageNote,
      lieuLuong: d.dosageNote,
      preMealNote: d.preMealNote,
      luuY: d.preMealNote,
      servoAngle: d.servoAngle,
      gocServo: d.servoAngle,
      dispenseState: effectiveState,
      trangThaiPhat: effectiveState,
      daUong: Boolean(d.taken),
      taken: Boolean(d.taken),
      takenAt: d.takenAt ?? '',
      thoiGianDaUong: d.takenAt ?? '',
      dispensedAt: d.dispensedAt ?? '',
      thoiGianPhat: d.dispensedAt ?? '',
      failureReason: d.failureReason ?? '',
      alarmActive: Boolean(d.alarmActive),
      canhBao: Boolean(d.alarmActive),
      irClearedAt: d.irClearedAt ?? '',
      device_id: d.device_id || deviceId,
      timestamp: d.timestamp || nowIso,
      source: d.source || 'web-firebase-sync',
    };
  };

  for (const dose of doses) {
    const period = dose.period;
    const rtdbKey = PERIOD_TO_RTDB_KEY[period];
    if (!usedPeriods.has(period)) {
      usedPeriods.add(period);
      payload[rtdbKey] = toRtdbEntry(dose);
    } else {
      extraSchedules.push(toRtdbEntry(dose));
    }
  }

  if (extraSchedules.length > 0) {
    payload.extraSchedules = extraSchedules;
  }

  return payload;
}

const VALID_CATEGORIES: AlertCategory[] = [
  'med_due',
  'med_failed',
  'env_abnormal',
  'esp32_offline',
  'sensor_error',
  'manual_sos',
];

export function parseHardwareAlertFromRtdb(raw: unknown): HardwareAlertState {
  if (!raw || typeof raw !== 'object') {
    return { isAlert: false, message: '' };
  }
  const obj = raw as Record<string, unknown>;
  const isAlert = Boolean(obj.isAlert);
  const message = String(obj.message ?? '').trim();
  const timestamp =
    typeof obj.timestamp === 'string' && obj.timestamp.trim()
      ? obj.timestamp.trim()
      : formatClockTime(new Date());
  const source =
    typeof obj.source === 'string' && obj.source.trim()
      ? obj.source.trim()
      : 'esp32-rtdb';
  const device_id =
    typeof (obj.device_id ?? obj.deviceId) === 'string' &&
    String(obj.device_id ?? obj.deviceId).trim()
      ? String(obj.device_id ?? obj.deviceId).trim()
      : 'esp32-smart-health-01';
  const category = VALID_CATEGORIES.includes(obj.category as AlertCategory)
    ? (obj.category as AlertCategory)
    : 'manual_sos';
  const severity: HardwareAlertState['severity'] =
    obj.severity === 'warning' || obj.severity === 'info'
      ? obj.severity
      : 'critical';
  const status: AlertStatus =
    obj.status === 'acknowledged' || obj.status === 'resolved'
      ? obj.status
      : isAlert
        ? 'new'
        : 'resolved';

  return {
    isAlert,
    message,
    category,
    severity,
    status,
    device_id,
    timestamp,
    source,
  };
}
