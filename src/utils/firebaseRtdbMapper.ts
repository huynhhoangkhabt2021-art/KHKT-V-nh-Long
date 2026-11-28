import type {
  AdminHardwareConfig,
  AlertCategory,
  AlertStatus,
  AutoPurifierStatus,
  DayPeriod,
  EnvironmentReading,
  ExtraSensorReading,
  FanMode,
  HardwareAlertState,
  HardwareErrorLogEntry,
  IrTraySensors,
  MedicationDispenseState,
  MedicationDose,
  PurifierLevel,
} from '../types/health';
import {
  computeAutoPurifierState,
  createDefaultAdminHardwareConfig,
  formatClockTime,
  getTrayNumberForPeriod,
} from './healthLogic';
import {
  DEFAULT_DEVICE_ID,
  FAN_LEVEL_NAMES,
  parseTimestampToEpochMs,
  resolveEffectiveDispenseState,
  resolveFanDriverStatus,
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

function toPurifierLevel(val: unknown, fallback: PurifierLevel = 0): PurifierLevel {
  const n = Number(val);
  if (n === 0 || n === 1 || n === 2 || n === 3) return n as PurifierLevel;
  return fallback;
}

export function formatFanSpeedDisplay(
  fanSpeed: number | string | undefined
): string {
  if (fanSpeed === undefined || fanSpeed === null || fanSpeed === '') {
    return 'Chưa xác nhận';
  }
  if (typeof fanSpeed === 'number') {
    if (fanSpeed <= 3 && fanSpeed >= 0 && Number.isInteger(fanSpeed)) {
      return FAN_LEVEL_NAMES[fanSpeed as PurifierLevel];
    }
    return `${Math.max(0, Math.min(100, Math.round(fanSpeed)))}%`;
  }
  return String(fanSpeed).trim();
}

export function parseIrFromRtdb(raw: unknown): IrTraySensors | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const hasAny =
    obj.tray1_detected !== undefined ||
    obj.tray2_detected !== undefined ||
    obj.tray3_detected !== undefined ||
    obj.tray4_detected !== undefined ||
    obj.tray1 !== undefined ||
    obj.tray2 !== undefined ||
    obj.tray3 !== undefined ||
    obj.tray4 !== undefined;

  if (!hasAny) return undefined;

  return {
    tray1_detected: Boolean(obj.tray1_detected ?? obj.tray1 ?? false),
    tray2_detected: Boolean(obj.tray2_detected ?? obj.tray2 ?? false),
    tray3_detected: Boolean(obj.tray3_detected ?? obj.tray3 ?? false),
    tray4_detected: Boolean(obj.tray4_detected ?? obj.tray4 ?? false),
    ...(typeof obj.updatedAt === 'string' ? { updatedAt: obj.updatedAt } : {}),
  };
}

function derivePurifierStatus(params: {
  fanMode: FanMode;
  requestedLevel: PurifierLevel;
  driverReady: boolean;
  actualLevel: PurifierLevel | null;
  aqi: number;
  temperature: number;
  humidity: number;
}): AutoPurifierStatus {
  const driver = resolveFanDriverStatus({
    mode: params.fanMode,
    requestedLevel: params.requestedLevel,
    driverReady: params.driverReady,
    actualLevel: params.actualLevel,
  });

  if (!driver.confirmed) {
    return {
      on: false,
      autoMode: params.fanMode === 'auto',
      fanMode: params.fanMode,
      level: 0,
      requestedLevel: driver.requestedLevel,
      driverReady: false,
      actualLevel: null,
      levelLabel:
        driver.requestedLevel > 0
          ? `Yêu cầu mức ${driver.requestedLabel} · Chờ driver động cơ`
          : 'Đang chờ xác nhận driver động cơ',
      reason: driver.statusMessage,
      powerSavingNote:
        'Chỉ hiển thị quạt đang chạy khi driver động cơ trên ESP32 xác nhận sẵn sàng.',
    };
  }

  const activeLevel = driver.activeLevel ?? 0;
  const modeTag = params.fanMode === 'manual' ? 'Thủ công' : 'Tự động';
  const labelByLevel: Record<PurifierLevel, string> = {
    0: `Tắt / Nghỉ (${modeTag})`,
    1: `Thấp · Mức 1 (${modeTag})`,
    2: `Trung bình · Mức 2 (${modeTag})`,
    3: `Cao · Mức 3 (${modeTag})`,
  };

  return {
    on: activeLevel > 0,
    autoMode: params.fanMode === 'auto',
    fanMode: params.fanMode,
    level: activeLevel,
    requestedLevel: driver.requestedLevel,
    driverReady: true,
    actualLevel: activeLevel,
    levelLabel: labelByLevel[activeLevel],
    reason:
      activeLevel > 0
        ? `Driver đã xác nhận quạt hoạt động ở mức ${FAN_LEVEL_NAMES[activeLevel]} (${modeTag}).`
        : `Không khí ổn định (${params.temperature.toFixed(1)}°C, ${params.humidity}%) — quạt đang ở trạng thái nghỉ.`,
    powerSavingNote:
      activeLevel === 0
        ? 'Quạt đang tắt để tiết kiệm điện năng.'
        : `Driver đang cấp điện mức ${FAN_LEVEL_NAMES[activeLevel]}.`,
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
  receivedNowMs: number = Date.now(),
  siblingBranches?: {
    irRaw?: unknown;
    fanRaw?: unknown;
  }
): {
  environment: EnvironmentReading;
  purifier: AutoPurifierStatus;
  hasLiveData: boolean;
  explicitOnline: boolean | null;
} {
  if (!raw || typeof raw !== 'object') {
    const emptyEnv: EnvironmentReading = {
      device_id: DEFAULT_DEVICE_ID,
      aqi: 0,
      mq135Adc: 0,
      mq135Ppm: 0,
      hasDustSensor: false,
      pm25: 0,
      temperature: 0,
      humidity: 0,
      fanLevel: 0,
      fanMode: 'auto',
      fanRequestedLevel: 0,
      fanDriverReady: false,
      fanActualLevel: null,
      fanSpeed: 0,
      source: 'firebase-rtdb',
      updatedAt: '--:--',
    };
    return {
      environment: emptyEnv,
      purifier: derivePurifierStatus({
        fanMode: 'auto',
        requestedLevel: 0,
        driverReady: false,
        actualLevel: null,
        aqi: 0,
        temperature: 0,
        humidity: 0,
      }),
      hasLiveData: false,
      explicitOnline: null,
    };
  }

  const obj = raw as Record<string, unknown>;

  // Dust sensor is ONLY displayed if hardware explicitly declares a physical dust sensor
  const rawPm25 = obj.pm25 ?? obj.pm2_5 ?? obj.dust;
  const hasDustSensor =
    (obj.hasDustSensor === true ||
      obj.dustSensorConnected === true ||
      obj.pm25_sensor_ready === true) &&
    rawPm25 !== undefined &&
    rawPm25 !== null &&
    Number.isFinite(Number(rawPm25));
  const pm25 = hasDustSensor
    ? Number(toFiniteNumber(rawPm25, 0).toFixed(1))
    : 0;

  const mq135RawValue =
    obj.mq135_adc_raw ?? obj.mq135Adc ?? obj.mq135_adc ?? obj.adc ?? obj.mq135Raw;
  const aqiRawValue = obj.aqi ?? obj.mq135Aqi;

  const mq135Adc = Math.max(
    0,
    Math.min(
      4095,
      Math.round(
        toFiniteNumber(
          mq135RawValue,
          aqiRawValue !== undefined
            ? Math.min(4095, Math.round((toFiniteNumber(aqiRawValue, 0) / 220) * 3200 + 300))
            : 0
        )
      )
    )
  );

  const aqi = Math.max(
    0,
    Math.round(
      toFiniteNumber(
        aqiRawValue,
        mq135Adc > 0 ? Math.round((mq135Adc / 4095) * 260) : 0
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
    toFiniteNumber(obj.temperature_c ?? obj.temperature ?? obj.temp ?? 0, 0).toFixed(1)
  );
  const humidity = Math.max(
    0,
    Math.min(
      100,
      Math.round(toFiniteNumber(obj.humidity_percent ?? obj.humidity ?? obj.hum ?? 0, 0))
    )
  );

  // Merge fan state from nested `sensors.fan` or sibling `/fan` branch or root fields
  const fanObj = (
    siblingBranches?.fanRaw && typeof siblingBranches.fanRaw === 'object'
      ? siblingBranches.fanRaw
      : obj.fan && typeof obj.fan === 'object'
        ? obj.fan
        : null
  ) as Record<string, unknown> | null;

  const fanMode: FanMode =
    (fanObj?.mode ?? obj.fanMode) === 'manual' ? 'manual' : 'auto';

  const derivedAuto = computeAutoPurifierState(aqi, temperature, humidity);
  const rawRequestedLevel =
    fanObj?.requested_level ??
    fanObj?.requestedLevel ??
    obj.fanRequestedLevel ??
    obj.fanLevel ??
    obj.fan_level;
  const requestedLevel = toPurifierLevel(
    rawRequestedLevel,
    derivedAuto.level
  );

  const driverReady = Boolean(
    fanObj?.driver_ready ??
      fanObj?.driverReady ??
      obj.fanDriverReady ??
      obj.driver_ready ??
      false
  );

  const rawActualLevel =
    fanObj?.actual_level ?? fanObj?.actualLevel ?? obj.fanActualLevel;
  const actualLevel: PurifierLevel | null = driverReady
    ? toPurifierLevel(
        rawActualLevel !== undefined ? rawActualLevel : requestedLevel,
        requestedLevel
      )
    : null;

  const purifier = derivePurifierStatus({
    fanMode,
    requestedLevel,
    driverReady,
    actualLevel,
    aqi,
    temperature,
    humidity,
  });

  const rawFan = obj.fanSpeed ?? obj.fan_speed ?? obj.purifierSpeed;
  const fanSpeed: number | string =
    typeof rawFan === 'number' || typeof rawFan === 'string'
      ? rawFan
      : (driverReady && actualLevel !== null ? actualLevel : 0) * 33;

  const ir =
    parseIrFromRtdb(siblingBranches?.irRaw) ??
    parseIrFromRtdb(obj.ir);

  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? obj.updatedAt.trim()
      : formatClockTime(new Date(receivedNowMs));

  const rawTimestamp = obj.timestamp ?? obj.ts ?? obj.updatedAtIso;
  const parsedEpoch = parseTimestampToEpochMs(rawTimestamp);
  const receivedAtMs = parsedEpoch ?? receivedNowMs;
  const timestamp =
    typeof rawTimestamp === 'string' || typeof rawTimestamp === 'number'
      ? String(rawTimestamp)
      : typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : new Date(receivedAtMs).toISOString();

  const device_id =
    typeof (obj.device_id ?? obj.deviceId) === 'string' &&
    String(obj.device_id ?? obj.deviceId).trim()
      ? String(obj.device_id ?? obj.deviceId).trim()
      : DEFAULT_DEVICE_ID;

  const sourceRaw = String(obj.source || 'firebase-rtdb').trim();
  const source: EnvironmentReading['source'] =
    sourceRaw === 'esp32-http' ||
    sourceRaw === 'esp32-serial' ||
    sourceRaw === 'esp32-rtdb' ||
    sourceRaw === 'firebase-rtdb'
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
    fanLevel: driverReady && actualLevel !== null ? actualLevel : 0,
    fanMode,
    fanRequestedLevel: requestedLevel,
    fanDriverReady: driverReady,
    fanActualLevel: actualLevel,
    fanSpeed,
    ...(ir ? { ir } : {}),
    sensorError,
    extraSensors: parseExtraSensors(obj.extraSensors),
    source,
    updatedAt,
  };

  return { environment, purifier, hasLiveData: true, explicitOnline };
}

export function normalizeDispenseState(
  rawState: unknown,
  taken: boolean,
  alarmActive: boolean
): MedicationDispenseState {
  const s = String(rawState || '').toUpperCase().trim();
  if (taken || s === 'USER_CONFIRMED' || s === 'CONFIRMED_TAKEN' || s === 'DA_UONG') {
    return 'USER_CONFIRMED';
  }
  if (s === 'DISPENSE_FAILED' || s === 'FAILED' || s === 'PHAT_THAT_BAI') {
    return 'DISPENSE_FAILED';
  }
  if (s === 'MISSED' || s === 'QUA_GIO' || s === 'BO_LO') {
    return 'MISSED';
  }
  if (s === 'DISPENSED' || s === 'DA_PHAT') {
    return 'DISPENSED';
  }
  if (s === 'DISPENSING' || s === 'DANG_PHAT') {
    return 'DISPENSING';
  }
  if (s === 'MEDICINE_DUE' || s === 'DUE' || s === 'DEN_GIO') {
    return 'MEDICINE_DUE';
  }
  if (alarmActive) return 'DISPENSED';
  return 'WAITING';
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
  deviceId = DEFAULT_DEVICE_ID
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
      : DEFAULT_DEVICE_ID;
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

export function parseAdminHardwareConfigFromRtdb(
  raw: unknown
): AdminHardwareConfig {
  const defaults = createDefaultAdminHardwareConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const rawAngles = Array.isArray(obj.servoAngles) ? obj.servoAngles : [];
  const servoAngles: [number, number, number, number] = [
    toFiniteNumber(rawAngles[0], defaults.servoAngles[0]),
    toFiniteNumber(rawAngles[1], defaults.servoAngles[1]),
    toFiniteNumber(rawAngles[2], defaults.servoAngles[2]),
    toFiniteNumber(rawAngles[3], defaults.servoAngles[3]),
  ];

  const errorLogs: HardwareErrorLogEntry[] = Array.isArray(obj.errorLogs)
    ? obj.errorLogs
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e, idx) => ({
          id: String(e.id || `err-${idx}`),
          timestamp: String(e.timestamp || '--:--'),
          code: String(e.code || 'HW_WARN'),
          message: String(e.message || ''),
        }))
    : [];

  return {
    deviceId:
      typeof obj.deviceId === 'string' && obj.deviceId.trim()
        ? obj.deviceId.trim()
        : DEFAULT_DEVICE_ID,
    wifiSsid: typeof obj.wifiSsid === 'string' ? obj.wifiSsid : '',
    wifiGatewayNote:
      typeof obj.wifiGatewayNote === 'string'
        ? obj.wifiGatewayNote
        : defaults.wifiGatewayNote,
    servoAngles,
    mq135BaselineAdc: toFiniteNumber(obj.mq135BaselineAdc, defaults.mq135BaselineAdc),
    mq135AlertThresholdAdc: toFiniteNumber(
      obj.mq135AlertThresholdAdc,
      defaults.mq135AlertThresholdAdc
    ),
    dhtTempOffset: toFiniteNumber(obj.dhtTempOffset, 0),
    dhtHumidityOffset: toFiniteNumber(obj.dhtHumidityOffset, 0),
    firmwareVersion:
      typeof obj.firmwareVersion === 'string' && obj.firmwareVersion.trim()
        ? obj.firmwareVersion.trim()
        : defaults.firmwareVersion,
    lastSensorCheckAt:
      typeof obj.lastSensorCheckAt === 'string' ? obj.lastSensorCheckAt : undefined,
    lastSensorCheckResult:
      typeof obj.lastSensorCheckResult === 'string'
        ? obj.lastSensorCheckResult
        : undefined,
    lastMotorTestLevel:
      obj.lastMotorTestLevel !== undefined
        ? toPurifierLevel(obj.lastMotorTestLevel, 0)
        : undefined,
    lastMotorTestAt:
      typeof obj.lastMotorTestAt === 'string' ? obj.lastMotorTestAt : undefined,
    errorLogs,
  };
}
